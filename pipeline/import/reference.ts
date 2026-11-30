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
 */
import { readFile } from 'node:fs/promises';
import { resolve, relative, sep } from 'node:path';
import type { Db, Tx } from '../db.ts';
import { audit, withTx } from '../db.ts';
import { createVersion, versionHash, type VersionInput } from '../editorial.ts';
import { sha256 } from '../hash.ts';
import { normalizeDoi, normalizePmid } from '../ids.ts';
import { assertReferenceBundle, referenceIssues } from '../reference/validate.ts';
import type { ReferenceBundle, ReferenceSource } from '../reference/types.ts';
import { conceptItems, conceptSourceKeys, contentFromReferencePage } from '../concept/content.ts';

export const CONCEPT_TAG = 'work-reference/1';
export const conceptAssetId = (pageId: string) => `concept-${pageId}`;

export interface ReferenceImportResult { sources: number; sourcesUpdated: number; concepts: number; versions: number; skippedHuman: string[]; issues: number }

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

async function ensureAiRun(tx: Tx, b: ReferenceBundle, hash: string): Promise<number> {
  const note = `${CONCEPT_TAG} import (concept reference drafts; not human medical approval)`;
  const found = await tx.query<{ ai_run_id: string }>(`SELECT ai_run_id FROM ai_runs WHERE input_hash=$1 AND note=$2`, [hash, note]);
  if (found.rows[0]) return Number(found.rows[0].ai_run_id);
  const r = await tx.query<{ ai_run_id: string }>(
    `INSERT INTO ai_runs (provider, model, purpose, input_hash, input_source_kinds, status, note)
     VALUES ($1, $2, 'draft_article', $3, $4, 'manual_session', $5) RETURNING ai_run_id`,
    [b.created_by.provider, b.created_by.model, hash, ['metadata', 'abstract'], note]);
  return Number(r.rows[0]!.ai_run_id);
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
      const concept = contentFromReferencePage(p);
      const ids = conceptItems(concept).map((i) => i.id);
      if (new Set(ids).size !== ids.length) throw new Error(`${p.id}: item ids are not unique`);
      const sourceKeys = conceptSourceKeys(concept);
      const evidence = [...new Set(sourceKeys.map((k) => sourceEvidence.get(k)).filter((x): x is string => !!x))].sort()
        .map((evidenceId) => ({ evidenceId, role: 'context' as const }));
      const v: VersionInput = {
        assetId, title: p.title, dek: p.dek, body: [],
        extra: { origin: CONCEPT_TAG, concept, source_keys: sourceKeys },
        evidence, createdByKind: 'ai', aiRunId,
      };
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

export async function importReferenceFile(db: Db, path: string, actor = 'cli'): Promise<ReferenceImportResult> {
  assertPrivateInput(path);
  return importReferenceBundle(db, JSON.parse(await readFile(path, 'utf8')), actor);
}
