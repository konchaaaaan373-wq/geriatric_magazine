/**
 * 基本概念の受け渡し（work-reference/1、PR #8）を正本DBへ取り込む（ADR-0012）。
 *
 *   npm run import:reference -- <非公開の reference.json>
 *
 * - 受け渡しファイルはリポジトリの外（非公開の場所）に置く。未監修の医学本文を公開リポジトリへ入れない。
 * - 原典は reference_sources に登録する。人の利用判断（rights_decision）は取込で変えない（同一性が変わればDBが pending に戻す）。
 * - 各ページを asset_kind='concept' の編集資産とし、AI の版（created_by_kind='ai'、ai_runs に記録）を作る。
 *   人が編集した版が現行なら上書きしない。内容が同じなら版を作らない。
 * - 既存の研究との対応は、PMID / DOI が厳密に一致した場合だけ（asset_version_evidence の role='context'）。推測で結び付けない。
 * - 受け渡し側の未確認事項は review_issues に入れる。境界（不等号・値・単位）の欠けは重大、原典未確認は注意。
 *   承認できるかどうかは DB（concept_blockers）が項目ごとの人の照合と原典の利用判断で決める。
 * - 原典は全ページの共有物で、人の版を飛ばす判定より先に更新される。識別子・版・確認範囲が変わると、DB が
 *   引用するすべての概念を保留し、人の利用判断を pending に戻し、照合を失効させる。正本DBでは先に
 *
 *     npm run import:reference -- <非公開の reference.json> --check
 *
 *   （読み取り専用。何も書かない）で、原典の変更・保留される概念・失効する照合・現在の版との差分を確かめる。
 */
import { readFile } from 'node:fs/promises';
import { resolve, relative, sep } from 'node:path';
import type { Db, Tx } from '../db.ts';
import { audit, withTx } from '../db.ts';
import { createVersion, versionHash, type VersionInput } from '../editorial.ts';
import { sha256 } from '../hash.ts';
import { normalizeDoi, normalizePmid } from '../ids.ts';
import { assertReferenceBundle, referenceIssues } from '../reference/validate.ts';
import type { CheckScope, ReferenceBundle, ReferencePage, ReferenceSource } from '../reference/types.ts';
import { conceptItems, conceptSourceKeys, contentFromReferencePage, diffConcept, type ConceptContent } from '../concept/content.ts';

export const CONCEPT_TAG = 'work-reference/1';
export const conceptAssetId = (pageId: string) => `concept-${pageId}`;

export interface ReferenceImportResult { sources: number; sourcesUpdated: number; concepts: number; versions: number; skippedHuman: string[]; issues: number }

/**
 * import-reference の引数。`--check` はどの位置でもよい。それ以外のオプション・余分な引数は、DB に触れる前に拒む
 * （`--chek` などの打ち間違いで、確認のつもりが本当の取込になるのを防ぐ）。
 */
export function parseReferenceArgs(args: readonly (string | undefined)[]): { file: string; check: boolean } {
  const given = args.filter((x): x is string => !!x);
  const unknown = given.filter((x) => x.startsWith('-') && x !== '--check');
  if (unknown.length) throw new Error(`unknown option ${unknown.join(' ')} (only --check is accepted; nothing was imported)`);
  const files = given.filter((x) => !x.startsWith('-'));
  if (files.length !== 1) throw new Error('import-reference <非公開の reference.json> [--check]（ファイルは1つ。何も取り込んでいません）');
  return { file: files[0]!, check: given.includes('--check') };
}

/** 公開されるディレクトリ（Git 管理下の入力・公開用ファイル）からの取込を拒む */
export function assertPrivateInput(path: string, repoRoot = process.cwd()): void {
  const rel = relative(resolve(repoRoot), resolve(path)).split(sep);
  if (rel[0] !== '..' && !['private-reference', 'reference-review-output'].includes(rel[0] ?? '')) {
    throw new Error('reference bundles contain unreviewed medical text; keep them outside the repository (or under the git-ignored private-reference/)');
  }
}

async function exactEvidence(tx: Tx, s: ReferenceSource): Promise<string | null> {
  const pmid = s.pmid ? normalizePmid(s.pmid) : null;
  const doi = s.doi ? normalizeDoi(s.doi) : null;
  if (!pmid && !doi) return null;
  const r = await tx.query<{ evidence_id: string }>(
    `SELECT DISTINCT evidence_id FROM identifiers WHERE (id_type='pmid' AND value_normalized=$1) OR (id_type='doi' AND value_normalized=$2)`, [pmid, doi]);
  if (r.rows.length > 1) throw new Error(`source ${s.id}: identifiers match more than one record (${r.rows.map((x) => x.evidence_id).join(', ')})`);
  const match = r.rows[0]?.evidence_id ?? null;
  if (!match) return null;
  // 一方の識別子だけが一致し、もう一方が食い違う場合は結び付けない（pipeline/reference/workbench.ts の matchReferenceSource と同じ規則）
  const ids = (await tx.query<{ id_type: string; value_normalized: string }>(
    `SELECT id_type, value_normalized FROM identifiers WHERE evidence_id=$1 AND id_type IN ('pmid','doi')`, [match])).rows;
  for (const i of ids) {
    if (i.id_type === 'pmid' && pmid && i.value_normalized !== pmid) throw new Error(`source ${s.id}: PMID ${pmid} conflicts with ${match} (PMID ${i.value_normalized})`);
    if (i.id_type === 'doi' && doi && i.value_normalized !== doi) throw new Error(`source ${s.id}: DOI ${doi} conflicts with ${match} (DOI ${i.value_normalized})`);
  }
  return match;
}

/**
 * AI 実行の記録（ai_runs.input_source_kinds、source_permissions の data_kind）に残す入力の種類を、原典の確認範囲から導く。
 * 固定値にすると、本文や公式文書を読んだ受け渡しも「書誌・抄録だけ」と記録されてしまう。公式の解説（official_summary）は要約にあたるため abstract。
 */
const SCOPE_INPUT_KIND: Record<CheckScope, 'metadata' | 'abstract' | 'fulltext'> = {
  metadata_only: 'metadata', abstract: 'abstract', official_summary: 'abstract', selected_full_text: 'fulltext', official_document: 'fulltext',
};
export function referenceInputKinds(b: Pick<ReferenceBundle, 'sources'>): string[] {
  const kinds = new Set<string>(['metadata', ...b.sources.map((s) => SCOPE_INPUT_KIND[s.scope])]);
  return ['metadata', 'abstract', 'fulltext'].filter((k) => kinds.has(k));
}

async function ensureAiRun(tx: Tx, b: ReferenceBundle, hash: string): Promise<number> {
  const note = `${CONCEPT_TAG} import (concept reference drafts; not human medical approval)`;
  const found = await tx.query<{ ai_run_id: string }>(`SELECT ai_run_id FROM ai_runs WHERE input_hash=$1 AND note=$2`, [hash, note]);
  if (found.rows[0]) return Number(found.rows[0].ai_run_id);
  const r = await tx.query<{ ai_run_id: string }>(
    `INSERT INTO ai_runs (provider, model, purpose, input_hash, input_source_kinds, status, note)
     VALUES ($1, $2, 'draft_article', $3, $4, 'manual_session', $5) RETURNING ai_run_id`,
    [b.created_by.provider, b.created_by.model, hash, referenceInputKinds(b), note]);
  return Number(r.rows[0]!.ai_run_id);
}

/** 1ページを DB の版の入力に変える（取込と --check で同じものを使う） */
function conceptVersion(p: ReferencePage, sourceEvidence: Map<string, string | null>, aiRunId: number): VersionInput {
  const concept = contentFromReferencePage(p);
  const ids = conceptItems(concept).map((i) => i.id);
  if (new Set(ids).size !== ids.length) throw new Error(`${p.id}: item ids are not unique`);
  const sourceKeys = conceptSourceKeys(concept);
  const evidence = [...new Set(sourceKeys.map((k) => sourceEvidence.get(k)).filter((x): x is string => !!x))].sort()
    .map((evidenceId) => ({ evidenceId, role: 'context' as const }));
  return {
    assetId: conceptAssetId(p.id), title: p.title, dek: p.dek, body: [],
    extra: { origin: CONCEPT_TAG, concept, source_keys: sourceKeys },
    evidence, createdByKind: 'ai', aiRunId,
  };
}

export async function importReferenceBundle(db: Db, raw: unknown, actor = 'pipeline'): Promise<ReferenceImportResult> {
  assertReferenceBundle(raw);
  const b = raw;
  return withTx(db, async (tx) => {
    let sourcesUpdated = 0;
    for (const s of b.sources) {
      const evidenceId = await exactEvidence(tx, s);
      const r = await tx.query<{ inserted: boolean }>(
        `INSERT INTO reference_sources (source_key, title, url, doi, pmid, evidence_id, kind, edition, scope, checked_on, rights_proposal, rights_basis_url, rights_note)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         ON CONFLICT (source_key) DO UPDATE SET title=EXCLUDED.title, url=EXCLUDED.url, doi=EXCLUDED.doi, pmid=EXCLUDED.pmid, evidence_id=EXCLUDED.evidence_id,
           kind=EXCLUDED.kind, edition=EXCLUDED.edition, scope=EXCLUDED.scope, checked_on=EXCLUDED.checked_on,
           rights_proposal=EXCLUDED.rights_proposal, rights_basis_url=EXCLUDED.rights_basis_url, rights_note=EXCLUDED.rights_note
         WHERE ROW(reference_sources.title, reference_sources.url, reference_sources.doi, reference_sources.pmid, reference_sources.evidence_id, reference_sources.kind,
                   reference_sources.edition, reference_sources.scope, reference_sources.checked_on, reference_sources.rights_proposal, reference_sources.rights_basis_url, reference_sources.rights_note)
               IS DISTINCT FROM ROW(EXCLUDED.title, EXCLUDED.url, EXCLUDED.doi, EXCLUDED.pmid, EXCLUDED.evidence_id, EXCLUDED.kind,
                   EXCLUDED.edition, EXCLUDED.scope, EXCLUDED.checked_on, EXCLUDED.rights_proposal, EXCLUDED.rights_basis_url, EXCLUDED.rights_note)
         RETURNING (xmax = 0) AS inserted`,
        [s.id, s.title, s.url, s.doi ?? null, s.pmid ? normalizePmid(s.pmid) : null, evidenceId, s.kind, s.edition, s.scope, s.checked_on, s.rights.status, s.rights.basis_url, s.rights.note]);
      if (r.rows[0] && !r.rows[0].inserted) sourcesUpdated++;
    }
    const sourceEvidence = new Map((await tx.query<{ source_key: string; evidence_id: string | null }>(`SELECT source_key, evidence_id FROM reference_sources`)).rows.map((r) => [r.source_key, r.evidence_id]));

    const aiRunId = await ensureAiRun(tx, b, sha256(b));
    let versions = 0;
    const skippedHuman: string[] = [];
    for (const p of b.pages) {
      const assetId = conceptAssetId(p.id);
      const v = conceptVersion(p, sourceEvidence, aiRunId);
      const cur = await tx.query<{ asset_kind: string; created_by_kind: string | null; content_hash: string | null }>(
        `SELECT a.asset_kind, v.created_by_kind, v.content_hash FROM editorial_assets a LEFT JOIN asset_versions v ON v.version_id=a.current_version_id WHERE a.asset_id=$1`, [assetId]);
      if (cur.rowCount === 0) {
        await tx.query(`INSERT INTO editorial_assets (asset_id, asset_kind, audience, slug) VALUES ($1,'concept','professional',$2)`, [assetId, p.id]);
      } else if (cur.rows[0]!.asset_kind !== 'concept') {
        throw new Error(`${assetId} exists and is not a concept`);
      } else if (cur.rows[0]!.created_by_kind === 'human') {
        skippedHuman.push(assetId);
        continue;
      } else if (cur.rows[0]!.content_hash === versionHash(v)) {
        continue;
      }
      await createVersion(tx, v);
      versions++;
    }

    // 受け渡し側の未確認事項（同じキーは作り直さない。人が閉じたものはそのまま）
    let issues = 0;
    const pageOf = new Map<string, string>();
    for (const p of b.pages) {
      for (const i of conceptItems(contentFromReferencePage(p))) pageOf.set(i.id, p.id);
    }
    for (const x of referenceIssues(b)) {
      if (x.kind === 'rights_pending') continue; // 利用判断は reference_sources の人の判断で強制する
      const page = pageOf.get(x.entry_id);
      if (!page) continue;
      const r = await tx.query(
        `INSERT INTO review_issues (issue_key, asset_id, field_key, severity, category, summary, detail, origin)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'work_quality_review') ON CONFLICT (issue_key) DO NOTHING`,
        [`reference:${page}:${x.entry_id}:${x.kind}`, conceptAssetId(page), x.entry_id, x.kind === 'missing_boundary' ? 'blocking' : 'advisory',
          `reference_${x.kind}`, `${x.entry_id}：${x.message}`, 'Work の受け渡し（work-reference/1）が示した未確認事項。AI の確認であり、人の照合ではない。']);
      issues += r.rowCount ?? 0;
    }
    for (const p of b.pages) {
      for (const [n, q] of p.review_questions.entries()) {
        const r = await tx.query(
          `INSERT INTO review_issues (issue_key, asset_id, severity, category, summary, origin)
           VALUES ($1,$2,'advisory','reference_review_question',$3,'work_quality_review') ON CONFLICT (issue_key) DO NOTHING`,
          [`reference:${p.id}:question:${sha256(q).slice(0, 12)}:${n}`, conceptAssetId(p.id), `監修で確認する問い：${q}`]);
        issues += r.rowCount ?? 0;
      }
    }
    await audit(tx, actor, 'reference_import', null, { sources: b.sources.length, concepts: b.pages.length, versions, skipped_human: skippedHuman });
    return { sources: b.sources.length, sourcesUpdated, concepts: b.pages.length, versions, skippedHuman, issues };
  });
}

/** 原典の列（取込の ON CONFLICT と同じ範囲）。同一性の列が変わると DB が照合を失効させ、利用判断を戻し、引用する概念を保留する */
const SOURCE_COLUMNS = ['title', 'url', 'doi', 'pmid', 'evidence_id', 'kind', 'edition', 'scope', 'checked_on', 'rights_proposal', 'rights_basis_url', 'rights_note'] as const;
const IDENTITY_COLUMNS = new Set<string>(['url', 'doi', 'pmid', 'kind', 'edition', 'scope']);

export interface ReferenceCheckSource {
  source_key: string; status: 'new' | 'unchanged' | 'update'; changed: string[]; identity_change: boolean;
  rights_decision: string | null; rights_reset: boolean;
  /** この原典をいずれかの版で引用している概念（DB の保留の対象と同じ範囲） */
  cited_by: string[];
  /** 取込で保留（needs_recheck）になる概念 */
  holds: string[];
  /** 現行版で有効な照合のうち、失効するもの（概念ごとの件数） */
  expiring_checks: Record<string, number>;
  error?: string;
}
export interface ReferenceCheckPage {
  asset_id: string;
  current: { version_no: number; created_by_kind: string | null; editorial_status: string } | null;
  action: 'create' | 'new_version' | 'unchanged' | 'skip_human' | 'not_concept';
  /** 現在の DB の現行版との差分（受け渡し側の旧稿との差分ではない） */
  diff_vs_current: { added: string[]; removed: string[]; changed: string[] } | null;
}
export interface ReferenceCheckResult { read_only: true; input_source_kinds: string[]; sources: ReferenceCheckSource[]; pages: ReferenceCheckPage[]; errors: string[] }

/**
 * 取り込む前の確認（読み取り専用のトランザクション。何も書かない）。取込と同じ規則で、原典の変更、DB が保留する概念、
 * 戻される利用判断、失効する照合、人の版を飛ばすか、現在の現行版との差分を返す。正本DBでは取込の前にこれを確かめる。
 */
export async function checkReferenceBundle(db: Db, raw: unknown): Promise<ReferenceCheckResult> {
  assertReferenceBundle(raw);
  const b = raw;
  return withTx(db, async (tx) => {
    await tx.query('SET TRANSACTION READ ONLY');
    const errors: string[] = [];
    const sourceEvidence = new Map((await tx.query<{ source_key: string; evidence_id: string | null }>(`SELECT source_key, evidence_id FROM reference_sources`)).rows.map((r) => [r.source_key, r.evidence_id]));
    const sources: ReferenceCheckSource[] = [];
    for (const s of b.sources) {
      let evidenceId: string | null = null;
      let error: string | undefined;
      try { evidenceId = await exactEvidence(tx, s); } catch (e) { error = (e as Error).message; errors.push(error); }
      sourceEvidence.set(s.id, evidenceId);
      const next: Record<string, string | null> = {
        title: s.title, url: s.url, doi: s.doi ?? null, pmid: s.pmid ? normalizePmid(s.pmid) : null, evidence_id: evidenceId, kind: s.kind,
        edition: s.edition, scope: s.scope, checked_on: s.checked_on, rights_proposal: s.rights.status, rights_basis_url: s.rights.basis_url, rights_note: s.rights.note,
      };
      const cur = (await tx.query<Record<string, string | null>>(
        `SELECT title, url, doi, pmid, evidence_id, kind, edition, scope, to_char(checked_on, 'YYYY-MM-DD') AS checked_on, rights_proposal, rights_basis_url, rights_note, rights_decision
           FROM reference_sources WHERE source_key=$1`, [s.id])).rows[0];
      const changed = cur ? SOURCE_COLUMNS.filter((c) => !(c === 'evidence_id' && error) && (cur[c] ?? null) !== next[c]) : [];
      const identityChange = changed.some((c) => IDENTITY_COLUMNS.has(c));
      const cited = (await tx.query<{ asset_id: string; editorial_status: string }>(
        `SELECT DISTINCT a.asset_id, a.editorial_status FROM editorial_assets a JOIN asset_versions v ON v.asset_id = a.asset_id
          WHERE a.asset_kind = 'concept' AND (v.body -> 'extra' -> 'source_keys') ? $1 ORDER BY a.asset_id`, [s.id])).rows;
      const expiring: Record<string, number> = {};
      if (identityChange) {
        const r = await tx.query<{ asset_id: string; n: string }>(
          `WITH items AS (
             SELECT a.asset_id, a.current_version_id AS version_id, i.item_id, i.item
               FROM editorial_assets a JOIN asset_versions v ON v.version_id = a.current_version_id, concept_items(v.body) i
              WHERE a.asset_kind = 'concept' AND $1 = ANY(concept_item_source_keys(i.item))
           ), latest AS (
             SELECT DISTINCT ON (k.version_id, k.item_id) k.version_id, k.item_id, k.action, k.item_hash, k.reviewer_id
               FROM concept_item_checks k JOIN items USING (version_id, item_id) ORDER BY k.version_id, k.item_id, k.check_id DESC
           )
           SELECT items.asset_id, count(*) AS n FROM items JOIN latest USING (version_id, item_id)
            WHERE latest.action = 'verify' AND latest.item_hash = concept_item_hash(items.item)
              AND EXISTS (SELECT 1 FROM reviewers r WHERE r.reviewer_id = latest.reviewer_id AND r.active)
            GROUP BY items.asset_id ORDER BY 1`, [s.id]);
        for (const x of r.rows) expiring[x.asset_id] = Number(x.n);
      }
      sources.push({
        source_key: s.id, status: !cur ? 'new' : changed.length ? 'update' : 'unchanged', changed, identity_change: identityChange,
        rights_decision: cur?.['rights_decision'] ?? null, rights_reset: identityChange && (cur?.['rights_decision'] ?? 'pending') !== 'pending',
        cited_by: cited.map((x) => x.asset_id),
        holds: identityChange ? cited.filter((x) => !['excluded', 'archived'].includes(x.editorial_status)).map((x) => x.asset_id) : [],
        expiring_checks: expiring, ...(error ? { error } : {}),
      });
    }
    const pages: ReferenceCheckPage[] = [];
    for (const p of b.pages) {
      let v: VersionInput;
      try { v = conceptVersion(p, sourceEvidence, 0); } catch (e) { errors.push((e as Error).message); continue; }
      const cur = (await tx.query<{ asset_kind: string; editorial_status: string; version_no: number | null; created_by_kind: string | null; content_hash: string | null; body: { extra?: { concept?: ConceptContent } } | null }>(
        `SELECT a.asset_kind, a.editorial_status, v.version_no, v.created_by_kind, v.content_hash, v.body
           FROM editorial_assets a LEFT JOIN asset_versions v ON v.version_id = a.current_version_id WHERE a.asset_id=$1`, [v.assetId])).rows[0];
      const prev = cur?.body?.extra?.concept ?? null;
      pages.push({
        asset_id: v.assetId,
        current: cur && cur.version_no !== null ? { version_no: cur.version_no, created_by_kind: cur.created_by_kind, editorial_status: cur.editorial_status } : null,
        action: !cur ? 'create' : cur.asset_kind !== 'concept' ? 'not_concept' : cur.created_by_kind === 'human' ? 'skip_human' : cur.content_hash === versionHash(v) ? 'unchanged' : 'new_version',
        diff_vs_current: prev ? diffConcept(prev, contentFromReferencePage(p), sha256) : null,
      });
      if (cur && cur.asset_kind !== 'concept') errors.push(`${v.assetId} exists and is not a concept`);
    }
    return { read_only: true, input_source_kinds: referenceInputKinds(b), sources, pages, errors };
  });
}

export async function checkReferenceFile(db: Db, path: string): Promise<ReferenceCheckResult> {
  assertPrivateInput(path);
  return checkReferenceBundle(db, JSON.parse(await readFile(path, 'utf8')));
}

export async function importReferenceFile(db: Db, path: string, actor = 'cli'): Promise<ReferenceImportResult> {
  assertPrivateInput(path);
  return importReferenceBundle(db, JSON.parse(await readFile(path, 'utf8')), actor);
}
