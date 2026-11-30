/**
 * work-reference/1（Work の基本概念リファレンスの受渡し）を共通DBへ取り込む（ADR-0012）。
 *
 *   npm run import:reference -- <work-reference.json>
 *
 * - 受渡しは PR #8 の検証（assertReferenceBundle）を通ったものだけ。承認・照合の記録を含む入力は拒否される
 * - 出典の書誌は定期収集と同じ経路（runIngestion, manual_import）で入れる。取得元は ED-REFERENCE（編集部による書誌の転記）
 *   → DOI/PMID/URL による重複排除・既存書誌の保護が共通の規則で働く。既存の研究IDと一致すれば同じIDを使う。推測で割り当てない
 * - 基準行は「AI抽出・未照合」。取込時の確認範囲は check_scope に残す（人の照合ではない）
 * - 人が照合・修正した基準行、人の版、人が判断した利用条件は上書きしない
 * - 冪等：同じ受渡しを何度取り込んでも件数は変わらない
 * ネットワークには接続しない。公開スナップショットは作らない。
 */
import { readFile } from 'node:fs/promises';
import type { Db, Tx } from '../db.ts';
import { audit, withTx } from '../db.ts';
import { sha256 } from '../hash.ts';
import { makeIdentifier, type Identifier } from '../ids.ts';
import { runIngestion } from '../ingest.ts';
import { createVersion, versionHash, type BodySection, type VersionInput } from '../editorial.ts';
import type { DocumentType, RawRecord } from '../types.ts';
import type { ReferenceBundle, ReferencePage, ReferenceParagraph, ReferenceSource } from './types.ts';
import { assertReferenceBundle, referenceIssues } from './validate.ts';

export const REFERENCE_SOURCE_ID = 'ED-REFERENCE';
export const REFERENCE_IMPORT_TAG = 'work-reference/1';

const DOC_TYPE: Record<ReferenceSource['kind'], DocumentType> = {
  original: 'journal_article', official: 'guideline', official_summary: 'report', review: 'journal_article',
};
const CHECK_SCOPE = { primary_checked: 'primary', official_summary_checked: 'official_summary', not_accessible: 'not_accessible' } as const;
const SCOPE_KIND: Record<ReferenceSource['scope'], string> = {
  abstract: 'abstract', selected_full_text: 'fulltext', official_document: 'fulltext', official_summary: 'fulltext', metadata_only: 'metadata',
};

/** 受渡しのページに任意で付けられる概念の情報（なければ題名から作る） */
interface ConceptExtras { name_ja?: string; name_en?: string; aliases?: string[]; topic_id?: string }

export function conceptOf(p: ReferencePage): { name_ja: string; name_en: string | null; aliases: string[]; topic_id: string | null } {
  const x = p as ReferencePage & ConceptExtras;
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  if (x.aliases !== undefined && !(Array.isArray(x.aliases) && x.aliases.every((a) => typeof a === 'string' && a.trim()))) {
    throw new Error(`aliases must be non-empty strings: ${p.id}`);
  }
  // 「フレイル：定義と評価基準」のような題名は、区切りの前を概念名にする
  const fromTitle = p.title.split(/[：:]/)[0]!.trim() || p.title.trim();
  return {
    name_ja: str(x.name_ja) ?? fromTitle,
    name_en: str(x.name_en),
    aliases: [...new Set((x.aliases ?? []).map((a) => a.trim()))],
    topic_id: str(x.topic_id),
  };
}

export function sourceIdentifiers(s: ReferenceSource): Identifier[] {
  const ids = [makeIdentifier('pmid', s.pmid), makeIdentifier('doi', s.doi)].filter((i): i is Identifier => i !== null);
  // PMID・DOI がない出典（公式文書など）だけ、URL を識別子にする（同じ論文の別 URL で別の研究IDを作らないため）
  if (ids.length === 0) ids.push({ type: 'url', raw: s.url, normalized: s.url.trim() });
  return ids;
}

export function sourceToRaw(s: ReferenceSource, retrievedAt: string): RawRecord {
  return {
    sourceId: REFERENCE_SOURCE_ID,
    retrievedAt,
    identifiers: sourceIdentifiers(s),
    documentType: DOC_TYPE[s.kind],
    titleOriginal: s.title,
    topicHints: [],
  };
}

/** ED-REFERENCE：編集部が原典から書誌（題名・識別子・URL）を転記する取得元。外部には接続しない。本文・抄録は保存しない */
export async function ensureReferenceSource(db: Db | Tx): Promise<void> {
  await db.query(
    `INSERT INTO sources (source_id, name, country_region, source_type, acquisition_gate, verification_level, notes)
     VALUES ($1, '編集部による原典の書誌の転記（基本概念の出典）', '—', 'editorial', 'editorial_manual_entry', 'editorial_transcription',
             '題名・識別子・URL のみ。本文・抄録・図表は保存しない。外部取得は行わない（enabled=false のまま）')
     ON CONFLICT (source_id) DO NOTHING`, [REFERENCE_SOURCE_ID]);
  await db.query(
    `INSERT INTO source_permissions (source_id, data_kind, acquire, store, publish)
     VALUES ($1, 'metadata', 'conditional', 'conditional', 'conditional') ON CONFLICT DO NOTHING`, [REFERENCE_SOURCE_ID]);
}

export interface ReferenceImportResult {
  ingestion: { status: string; inserted: number; duplicates: number; updated: number; conflicts: number };
  sources: Record<string, string>; // 受渡しの source id → 研究ID
  concepts: number;
  criteria: { written: number; keptHuman: number; removedStale: number; keptStaleVerified: number };
  versions: number;
  skippedHumanVersions: number;
  issues: number;
  rightsProposals: number;
}

async function resolveSources(tx: Tx, b: ReferenceBundle): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const s of b.sources) {
    const ids = sourceIdentifiers(s);
    const r = await tx.query<{ evidence_id: string }>(
      `SELECT DISTINCT evidence_id FROM identifiers WHERE (id_type, value_normalized) IN (SELECT * FROM unnest($1::text[], $2::text[]))`,
      [ids.map((i) => i.type), ids.map((i) => i.normalized)]);
    if (r.rowCount !== 1) {
      throw new Error(`source ${s.id} did not resolve to exactly one record (${r.rowCount} found; identity conflict?). Resolve it before importing criteria.`);
    }
    out.set(s.id, r.rows[0]!.evidence_id);
  }
  return out;
}

async function ensureAiRun(tx: Tx, b: ReferenceBundle): Promise<number> {
  const note = `${REFERENCE_IMPORT_TAG} import (AI-assisted reference draft by ${b.created_by.provider}; checked_on ${b.checked_on})`;
  const hash = sha256(b);
  const found = await tx.query<{ ai_run_id: string }>(`SELECT ai_run_id FROM ai_runs WHERE input_hash=$1 AND note=$2`, [hash, note]);
  if (found.rows[0]) return Number(found.rows[0].ai_run_id);
  const kinds = [...new Set(b.sources.map((s) => SCOPE_KIND[s.scope]))].sort();
  const r = await tx.query<{ ai_run_id: string }>(
    `INSERT INTO ai_runs (provider, model, purpose, input_hash, input_source_kinds, status, note)
     VALUES ($1,$2,'draft_article',$3,$4,'manual_session',$5) RETURNING ai_run_id`,
    [b.created_by.provider, b.created_by.model, hash, kinds, note]);
  return Number(r.rows[0]!.ai_run_id);
}

/** 本文：定義・各節・概念の変遷・出典。基準行は表から描画するため本文に複製しない */
export function referenceBody(b: ReferenceBundle, p: ReferencePage): { body: BodySection[]; cited: string[] } {
  const used: string[] = [];
  const cite = (cs: ReferenceParagraph['citations']) => {
    for (const c of cs) if (!used.includes(c.source_id)) used.push(c.source_id);
    return '';
  };
  // 出典番号はこのページで使う出典の順（定義→節→変遷→基準）
  cite(p.definition.citations);
  for (const s of p.sections) for (const v of s.paragraphs) cite(v.citations);
  for (const t of p.timeline) cite(t.citations);
  for (const c of p.criteria) cite([{ source_id: c.source_id, locator: c.locator }]);
  const n = (id: string) => used.indexOf(id) + 1;
  const marks = (cs: ReferenceParagraph['citations']) => [...new Set(cs.map((c) => n(c.source_id)))].map((k) => `[${k}]`).join('');
  const byId = new Map(b.sources.map((s) => [s.id, s]));
  const body: BodySection[] = [
    { heading: '定義', blocks: [{ type: 'paragraphs', text: [p.definition.text + marks(p.definition.citations)] }] },
    ...p.sections.map((s) => ({ heading: s.heading, blocks: [{ type: 'paragraphs' as const, text: s.paragraphs.map((v) => v.text + marks(v.citations)) }] })),
  ];
  if (p.timeline.length) body.push({ heading: '概念の変遷', blocks: [{ type: 'list', items: p.timeline.map((t) => `${t.year}：${t.text}${marks(t.citations)}`) }] });
  body.push({
    heading: '出典',
    blocks: [{ type: 'list', items: used.map((id) => {
      const s = byId.get(id)!;
      return `${s.title}（${s.edition}）${s.pmid ? ` https://pubmed.ncbi.nlm.nih.gov/${s.pmid}/` : ''}${s.doi ? ` https://doi.org/${s.doi}` : ''} ${s.url}`;
    }) }],
  });
  return { body, cited: used };
}

export async function importReferenceBundle(db: Db, raw: unknown, actor = 'pipeline'): Promise<ReferenceImportResult> {
  assertReferenceBundle(raw);
  const b = raw;
  for (const p of b.pages) conceptOf(p); // 任意項目の検証を書き込みより前に
  await ensureReferenceSource(db);
  const retrievedAt = new Date(`${b.checked_on}T00:00:00Z`).toISOString();
  const ing = await runIngestion(db, {
    sourceId: REFERENCE_SOURCE_ID,
    queryVersion: REFERENCE_IMPORT_TAG,
    window: { start: new Date(Date.parse(retrievedAt) - 86_400_000), end: new Date(retrievedAt) },
    mode: 'manual_import',
    fetchRecords: async () => b.sources.map((s) => sourceToRaw(s, retrievedAt)),
  });
  if (ing.status !== 'succeeded') throw new Error(`reference source ingestion failed: ${ing.error ?? 'unknown'}`);

  return withTx(db, async (tx) => {
    const ev = await resolveSources(tx, b);
    const aiRunId = await ensureAiRun(tx, b);
    const result: ReferenceImportResult = {
      ingestion: { status: ing.status, inserted: ing.inserted, duplicates: ing.duplicates, updated: ing.updated, conflicts: ing.conflicts },
      sources: Object.fromEntries(ev), concepts: 0,
      criteria: { written: 0, keptHuman: 0, removedStale: 0, keptStaleVerified: 0 },
      versions: 0, skippedHumanVersions: 0, issues: 0, rightsProposals: 0,
    };
    const byId = new Map(b.sources.map((s) => [s.id, s]));

    // 利用条件：取込元の見立ては proposal に置く。人が判断した行は触らない
    for (const s of b.sources) {
      const proposal = { status: s.rights.status, basis_url: s.rights.basis_url, note: s.rights.note, from: REFERENCE_IMPORT_TAG, checked_on: s.checked_on };
      const r = await tx.query(
        `INSERT INTO record_rights (evidence_id, proposal) VALUES ($1,$2)
         ON CONFLICT (evidence_id) DO UPDATE SET proposal = EXCLUDED.proposal
         WHERE record_rights.status = 'pending' AND record_rights.proposal IS DISTINCT FROM EXCLUDED.proposal`,
        [ev.get(s.id)!, proposal]);
      result.rightsProposals += r.rowCount ?? 0;
    }

    for (const p of b.pages) {
      const c = conceptOf(p);
      if (c.topic_id) {
        const t = await tx.query(`SELECT 1 FROM topics WHERE topic_id=$1`, [c.topic_id]);
        if (!t.rowCount) throw new Error(`unknown topic_id ${c.topic_id} on page ${p.id}`);
      }
      const ins = await tx.query(
        `INSERT INTO concepts (concept_id, name_ja, name_en, taxonomy, topic_id, aliases) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (concept_id) DO NOTHING`, [p.id, c.name_ja, c.name_en, p.taxonomy, c.topic_id, c.aliases]);
      result.concepts += ins.rowCount ?? 0;

      // 基準行
      const keys: string[] = [];
      for (const [i, cr] of p.criteria.entries()) {
        const s = byId.get(cr.source_id)!;
        const key = `${REFERENCE_IMPORT_TAG}:${p.id}:${cr.id}`;
        keys.push(key);
        const r = await tx.query(
          `INSERT INTO concept_criteria (concept_id, criterion_key, edition, role, component, population, age, sex, method, normalization,
              threshold_kind, comparator, value, unit, note, evidence_id, locator, check_scope, data_status, extracted_by_kind, ai_run_id, import_key, sort_order)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'numeric',$11,$12,$13,$14,$15,$16,$17,'not_verified','ai',$18,$19,$20)
           ON CONFLICT (concept_id, criterion_key) DO UPDATE SET edition=EXCLUDED.edition, role=EXCLUDED.role, component=EXCLUDED.component,
             population=EXCLUDED.population, age=EXCLUDED.age, sex=EXCLUDED.sex, method=EXCLUDED.method, normalization=EXCLUDED.normalization,
             comparator=EXCLUDED.comparator, value=EXCLUDED.value, unit=EXCLUDED.unit, note=EXCLUDED.note, evidence_id=EXCLUDED.evidence_id,
             locator=EXCLUDED.locator, check_scope=EXCLUDED.check_scope, ai_run_id=EXCLUDED.ai_run_id, import_key=EXCLUDED.import_key,
             sort_order=EXCLUDED.sort_order
           WHERE concept_criteria.verified_by IS NULL AND concept_criteria.extracted_by_kind = 'ai'`,
          [p.id, cr.id, cr.edition, cr.role, cr.component, cr.population, cr.age, cr.sex, cr.method, cr.normalization,
            cr.comparator, cr.value, cr.unit, cr.note, ev.get(cr.source_id)!,
            { section: cr.locator, source_url: s.url, scope: s.scope, checked_at: s.checked_on },
            CHECK_SCOPE[cr.ai_check], aiRunId, key, (i + 1) * 10]);
        if (r.rowCount) result.criteria.written++; else result.criteria.keptHuman++;
      }
      // 受渡しから消えた未照合の AI 行は残さない（古い境界値を出さないため）。照合済み・人の行は残して件数を報告する
      const prefix = `${REFERENCE_IMPORT_TAG}:${p.id}:`;
      const del = await tx.query(
        `DELETE FROM concept_criteria WHERE concept_id=$1 AND starts_with(import_key, $2) AND NOT (import_key = ANY($3))
            AND verified_by IS NULL AND extracted_by_kind='ai'`, [p.id, prefix, keys]);
      result.criteria.removedStale += del.rowCount ?? 0;
      const kept = await tx.query(`SELECT count(*)::int AS n FROM concept_criteria WHERE concept_id=$1 AND starts_with(import_key, $2) AND NOT (import_key = ANY($3))`, [p.id, prefix, keys]);
      result.criteria.keptStaleVerified += Number(kept.rows[0].n);

      // 基準ページ（AI 下書きの版）
      const assetId = `reference-${p.id}`;
      const { body, cited } = referenceBody(b, p);
      const v: VersionInput = {
        assetId, title: p.title, dek: p.dek, body,
        extra: { origin: REFERENCE_IMPORT_TAG, related: p.related, checked_on: b.checked_on },
        evidence: [...new Set(cited.map((id) => ev.get(id)!))].map((evidenceId) => ({ evidenceId, role: 'supports' as const })),
        createdByKind: 'ai', aiRunId,
      };
      const a = await tx.query<{ created_by_kind: string | null; content_hash: string | null; concept_id: string | null; asset_kind: string }>(
        `SELECT v.created_by_kind, v.content_hash, a.concept_id, a.asset_kind FROM editorial_assets a
           LEFT JOIN asset_versions v ON v.version_id = a.current_version_id WHERE a.asset_id=$1`, [assetId]);
      if (a.rowCount === 0) {
        await tx.query(
          `INSERT INTO editorial_assets (asset_id, asset_kind, audience, slug, topic_id, concept_id) VALUES ($1,'reference_page','professional',$2,$3,$2)`,
          [assetId, p.id, c.topic_id]);
        await createVersion(tx, v);
        result.versions++;
      } else if (a.rows[0]!.asset_kind !== 'reference_page' || a.rows[0]!.concept_id !== p.id) {
        throw new Error(`asset ${assetId} exists but is not the reference page of ${p.id}`);
      } else if (a.rows[0]!.created_by_kind === 'human') {
        result.skippedHumanVersions++;
      } else if (a.rows[0]!.content_hash !== versionHash(v)) {
        await createVersion(tx, v);
        result.versions++;
      }

      // 監修で先に確認すること → 重大な未確認事項（人が理由を付けて閉じるまで承認できない）
      for (const q of p.review_questions) {
        const r = await tx.query(
          `INSERT INTO review_issues (issue_key, asset_id, severity, category, summary, origin)
           VALUES ($1,$2,'blocking','reference_review_question',$3,'work_quality_review') ON CONFLICT (issue_key) DO NOTHING`,
          [`${REFERENCE_IMPORT_TAG}:${p.id}:question:${sha256(q).slice(0, 16)}`, assetId, q]);
        result.issues += r.rowCount ?? 0;
      }
    }

    // 境界の欠け・原典未確認・権利未確認：構造の強制（照合の CHECK・承認の前提）と重なるため参考の事項として表示する
    const criterionIds = new Map((await tx.query<{ concept_id: string; criterion_key: string; criterion_id: string }>(
      `SELECT concept_id, criterion_key, criterion_id FROM concept_criteria WHERE concept_id = ANY($1)`, [b.pages.map((p) => p.id)])).rows
      .map((r) => [`${r.concept_id}:${r.criterion_key}`, Number(r.criterion_id)]));
    const pageOfCriterion = new Map(b.pages.flatMap((p) => p.criteria.map((c) => [c.id, p.id] as const)));
    for (const i of referenceIssues(b)) {
      const page = pageOfCriterion.get(i.entry_id);
      const sourceEvidence = ev.get(i.entry_id);
      const r = await tx.query(
        `INSERT INTO review_issues (issue_key, evidence_id, asset_id, criterion_id, severity, category, summary, origin)
         VALUES ($1,$2,$3,$4,'advisory',$5,$6,'work_quality_review') ON CONFLICT (issue_key) DO NOTHING`,
        [`${REFERENCE_IMPORT_TAG}:${page ?? 'source'}:${i.entry_id}:${i.kind}`,
          sourceEvidence ?? (page ? ev.get(b.pages.find((p) => p.id === page)!.criteria.find((c) => c.id === i.entry_id)!.source_id)! : null),
          page ? `reference-${page}` : null, page ? criterionIds.get(`${page}:${i.entry_id}`) ?? null : null,
          `reference_${i.kind}`, i.message]);
      result.issues += r.rowCount ?? 0;
    }
    await audit(tx, actor, 'work_reference_import', null, { ...result, sources: Object.keys(result.sources).length });
    return result;
  });
}

export async function importReferenceFile(db: Db, path: string, actor = 'pipeline'): Promise<ReferenceImportResult> {
  return importReferenceBundle(db, JSON.parse(await readFile(path, 'utf8')) as unknown, actor);
}
