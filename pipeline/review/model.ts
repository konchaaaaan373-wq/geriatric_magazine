/**
 * 監修作業台の読み出し。研究ごと・記事ごとに、原著の該当箇所・抽出値・本文中の記述・未確認事項を並べるための形を作る。
 * DB の正本だけを読む（スナップショットは使わない）。
 */
import type { Db } from '../db.ts';
import { sha256 } from '../hash.ts';
import { identifierUrl } from '../ids.ts';
import type { BodySection } from '../editorial.ts';
import { FIELD_LABEL } from '../../src/lib/labels.ts';
import { matchNumbers, numbersInText, type NumberSource, type TokenMatch } from './numbers.ts';
import { conceptOfAsset, criteriaOf, criterionNumberSources, referenceBlockers, rightsOf, type ConceptHeader, type CriterionRow, type RightsRow } from './concepts.ts';

export interface Locator { source_url?: string | null; section?: string | null; note?: string | null; scope?: string | null; checked_at?: string | null }

export interface OutcomeRow {
  outcome_id: number;
  evidence_id: string;
  name: string;
  comparison: string | null;
  population: string | null;
  timepoint: string | null;
  measure: string | null;
  value: number | null;
  ci_low: number | null;
  ci_high: number | null;
  ci_level: number;
  ci_sided: string;
  ci_lower_unbounded: boolean;
  ci_upper_unbounded: boolean;
  unit: string | null;
  data_status: string;
  locator: Locator | null;
  extracted_by_kind: string | null;
  verified_by: string | null;
  verified_at: string | null;
  /** 画面を開いた後に他の人が変えていないかの確認に使う */
  row_hash: string;
}

export interface FieldRow {
  evidence_id: string;
  field_key: string;
  value: unknown;
  statement_kind: string;
  data_status: string;
  locator: Locator | null;
  extracted_by_kind: string | null;
  verified_by: string | null;
  verified_at: string | null;
  row_hash: string;
}

export interface IssueRow {
  issue_id: number;
  issue_key: string;
  evidence_id: string | null;
  asset_id: string | null;
  outcome_id: number | null;
  severity: 'blocking' | 'advisory';
  category: string;
  summary: string;
  detail: string | null;
  source_urls: string[];
  locator: string | null;
  origin: string;
  raised_by: string | null;
  status: 'open' | 'resolved' | 'wont_fix';
  resolved_by: string | null;
  resolved_at: string | null;
  resolution: string | null;
  created_at: string;
}

export interface VerificationRow {
  verification_id: number;
  target_kind: string;
  outcome_id: number | null;
  field_key: string | null;
  action: string;
  reviewer_id: string;
  before_value: unknown;
  after_value: unknown;
  source_url: string | null;
  locator: string | null;
  note: string | null;
  created_at: string;
}

export interface EvidenceHeader {
  evidence_id: string;
  title_original: string;
  title_ja: string | null;
  journal: string | null;
  pub_year: string | null;
  identifiers: { type: string; value: string; url: string | null }[];
}

export interface ParagraphView {
  sectionIndex: number;
  blockIndex: number;
  paragraphIndex: number;
  section: string;
  text: string;
  /** 段落が参照する研究（[n] 参照がなければ記事の全根拠） */
  evidenceIds: string[];
  explicitRefs: boolean;
  numbers: TokenMatch[];
}

export interface AssetHeader {
  asset_id: string;
  asset_kind: string;
  audience: string;
  slug: string;
  editorial_status: string;
  hold_reason: string | null;
  version_id: number;
  version_no: number;
  content_hash: string;
  created_by_kind: string;
  title: string;
  dek: string | null;
}

const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : d == null ? null : String(d));
const num = (v: unknown) => (v == null ? null : Number(v));

export function outcomeHash(o: Omit<OutcomeRow, 'row_hash'>): string {
  const { outcome_id, name, comparison, population, timepoint, measure, value, ci_low, ci_high, ci_level, ci_sided, ci_lower_unbounded, ci_upper_unbounded, unit, data_status, verified_by } = o;
  return sha256({ outcome_id, name, comparison, population, timepoint, measure, value, ci_low, ci_high, ci_level, ci_sided, ci_lower_unbounded, ci_upper_unbounded, unit, data_status, verified_by }).slice(0, 16);
}

export function fieldHash(f: Omit<FieldRow, 'row_hash'>): string {
  return sha256({ k: f.field_key, v: f.value, s: f.data_status, by: f.verified_by }).slice(0, 16);
}

function toOutcome(r: Record<string, unknown>): OutcomeRow {
  const o = {
    outcome_id: Number(r['outcome_id']),
    evidence_id: String(r['evidence_id']),
    name: String(r['name']),
    comparison: (r['comparison'] as string) ?? null,
    population: (r['population'] as string) ?? null,
    timepoint: (r['timepoint'] as string) ?? null,
    measure: (r['measure'] as string) ?? null,
    value: num(r['value']),
    ci_low: num(r['ci_low']),
    ci_high: num(r['ci_high']),
    ci_level: Number(r['ci_level']),
    ci_sided: String(r['ci_sided'] ?? 'two_sided'),
    ci_lower_unbounded: Boolean(r['ci_lower_unbounded']),
    ci_upper_unbounded: Boolean(r['ci_upper_unbounded']),
    unit: (r['unit'] as string) ?? null,
    data_status: String(r['data_status']),
    locator: (r['locator'] as Locator) ?? null,
    extracted_by_kind: (r['extracted_by_kind'] as string) ?? null,
    verified_by: (r['verified_by'] as string) ?? null,
    verified_at: iso(r['verified_at']),
  };
  return { ...o, row_hash: outcomeHash(o) };
}

function toField(r: Record<string, unknown>): FieldRow {
  const f = {
    evidence_id: String(r['evidence_id']),
    field_key: String(r['field_key']),
    value: r['value'],
    statement_kind: String(r['statement_kind']),
    data_status: String(r['data_status']),
    locator: (r['locator'] as Locator) ?? null,
    extracted_by_kind: (r['extracted_by_kind'] as string) ?? null,
    verified_by: (r['verified_by'] as string) ?? null,
    verified_at: iso(r['verified_at']),
  };
  return { ...f, row_hash: fieldHash(f) };
}

function toIssue(r: Record<string, unknown>): IssueRow {
  return {
    ...(r as unknown as IssueRow),
    issue_id: Number(r['issue_id']),
    outcome_id: num(r['outcome_id']),
    resolved_at: iso(r['resolved_at']),
    created_at: iso(r['created_at'])!,
  };
}

/** 研究の数値の候補：結果の値・区間・群の人数、結果と項目の文中の数値 */
export function numberSources(outcomes: OutcomeRow[], fields: FieldRow[]): NumberSource[] {
  const out: NumberSource[] = [];
  for (const o of outcomes) {
    const base = { verified: o.verified_by != null, evidenceId: o.evidence_id, outcomeId: o.outcome_id };
    for (const [label, v] of [['値', o.value], ['区間下限', o.ci_low], ['区間上限', o.ci_high]] as const) {
      if (v != null) out.push({ ...base, value: v, label: `${o.name}：${label}` });
    }
    for (const [label, t] of [['対象', o.population], ['比較', o.comparison], ['時点', o.timepoint], ['名称', o.name]] as const) {
      out.push(...numbersInText(t, { ...base, label: `${o.name}：${label}` }));
    }
    // 抽出時のメモの数値は、照合しても「照合済み」にはしない（メモは照合の対象外）。
    // 本文で使うなら、結果の値・対象・比較などの欄に入れて照合する
    out.push(...numbersInText(o.locator?.note, { ...base, verified: false, label: `${o.name}：抽出時のメモ（照合の対象外）` }));
  }
  for (const f of fields) {
    const text = typeof f.value === 'string' ? f.value : f.value == null ? null : JSON.stringify(f.value);
    out.push(...numbersInText(text, { verified: f.verified_by != null, evidenceId: f.evidence_id, fieldKey: f.field_key, label: `項目「${FIELD_LABEL[f.field_key] ?? f.field_key}」` }));
  }
  return out;
}

async function evidenceHeaders(db: Db, ids: string[]): Promise<Map<string, EvidenceHeader>> {
  if (ids.length === 0) return new Map();
  const r = await db.query(
    `SELECT r.evidence_id, r.title_original, r.journal, to_char(r.pub_date,'YYYY') AS pub_year,
            (SELECT t.text FROM record_translations t WHERE t.evidence_id=r.evidence_id AND t.field='title' AND t.language='ja') AS title_ja,
            COALESCE((SELECT json_agg(json_build_object('type', i.id_type, 'value', i.value_normalized) ORDER BY i.id_type) FROM identifiers i WHERE i.evidence_id=r.evidence_id), '[]') AS ids
       FROM records r WHERE r.evidence_id = ANY($1)`, [ids]);
  return new Map(r.rows.map((x) => [x.evidence_id, {
    evidence_id: x.evidence_id,
    title_original: x.title_original,
    title_ja: x.title_ja ?? null,
    journal: x.journal ?? null,
    pub_year: x.pub_year ?? null,
    identifiers: (x.ids as { type: string; value: string }[]).map((i) => ({ type: i.type, value: i.value, url: identifierUrl({ type: i.type as never, normalized: i.value }) })),
  }]));
}

async function outcomesFor(db: Db, ids: string[]): Promise<OutcomeRow[]> {
  return (await db.query(`SELECT * FROM outcomes WHERE evidence_id = ANY($1) ORDER BY evidence_id, outcome_id`, [ids])).rows.map(toOutcome);
}
async function fieldsFor(db: Db, ids: string[]): Promise<FieldRow[]> {
  return (await db.query(`SELECT * FROM study_fields WHERE evidence_id = ANY($1) ORDER BY evidence_id, field_key`, [ids])).rows.map(toField);
}

// ------------------------------------------------------------------
// 一覧
// ------------------------------------------------------------------
export interface QueueEvidence {
  evidence_id: string; title: string; pmid: string | null;
  outcomes: number; outcomes_verified: number; fields: number; fields_verified: number;
  blocking: number; advisory: number; summary_status: string | null;
}
export interface QueueAsset {
  asset_id: string; asset_kind: string; audience: string; title: string; editorial_status: string; version_no: number;
  created_by_kind: string; evidence: number; blocking: number; advisory: number;
}

export async function reviewQueue(db: Db): Promise<{ evidence: QueueEvidence[]; assets: QueueAsset[] }> {
  const ev = await db.query(`
    SELECT r.evidence_id, COALESCE(t.text, r.title_original) AS title,
      (SELECT value_normalized FROM identifiers i WHERE i.evidence_id=r.evidence_id AND i.id_type='pmid' LIMIT 1) AS pmid,
      (SELECT count(*) FROM outcomes o WHERE o.evidence_id=r.evidence_id)::int AS outcomes,
      (SELECT count(*) FROM outcomes o WHERE o.evidence_id=r.evidence_id AND o.verified_by IS NOT NULL)::int AS outcomes_verified,
      (SELECT count(*) FROM study_fields f WHERE f.evidence_id=r.evidence_id)::int AS fields,
      (SELECT count(*) FROM study_fields f WHERE f.evidence_id=r.evidence_id AND f.verified_by IS NOT NULL)::int AS fields_verified,
      (SELECT count(*) FROM review_issues x WHERE x.evidence_id=r.evidence_id AND x.asset_id IS NULL AND x.status='open' AND x.severity='blocking')::int AS blocking,
      (SELECT count(*) FROM review_issues x WHERE x.evidence_id=r.evidence_id AND x.asset_id IS NULL AND x.status='open' AND x.severity='advisory')::int AS advisory,
      (SELECT a.editorial_status FROM editorial_assets a WHERE a.primary_evidence_id=r.evidence_id AND a.asset_kind='evidence_summary' LIMIT 1) AS summary_status
    FROM records r
    LEFT JOIN record_translations t ON t.evidence_id=r.evidence_id AND t.field='title' AND t.language='ja'
    WHERE EXISTS (SELECT 1 FROM outcomes o WHERE o.evidence_id=r.evidence_id) OR EXISTS (SELECT 1 FROM study_fields f WHERE f.evidence_id=r.evidence_id)
    ORDER BY blocking DESC, (SELECT count(*) FROM outcomes o WHERE o.evidence_id=r.evidence_id AND o.verified_by IS NULL) DESC, r.evidence_id`);
  const as = await db.query(`
    SELECT a.asset_id, a.asset_kind, a.audience, v.title, a.editorial_status, v.version_no, v.created_by_kind,
      (SELECT count(*) FROM asset_version_evidence e WHERE e.version_id=v.version_id)::int AS evidence,
      (SELECT count(*) FROM review_issues x WHERE x.status='open' AND x.severity='blocking' AND (x.asset_id=a.asset_id
         OR (x.asset_id IS NULL AND x.evidence_id IN (SELECT e.evidence_id FROM asset_version_evidence e WHERE e.version_id=v.version_id AND e.role IN ('primary','supports')))))::int AS blocking,
      (SELECT count(*) FROM review_issues x WHERE x.status='open' AND x.severity='advisory' AND x.asset_id=a.asset_id)::int AS advisory
    FROM editorial_assets a JOIN asset_versions v ON v.version_id=a.current_version_id
    WHERE a.asset_kind IN ('article','evidence_summary','reference_page') AND a.editorial_status NOT IN ('archived','excluded')
    ORDER BY CASE a.editorial_status WHEN 'in_review' THEN 0 WHEN 'changes_requested' THEN 1 WHEN 'needs_recheck' THEN 2 WHEN 'draft' THEN 3 ELSE 4 END,
             a.asset_kind, a.asset_id`);
  return { evidence: ev.rows as QueueEvidence[], assets: as.rows.map((r) => ({ ...r, version_no: Number(r.version_no) })) as QueueAsset[] };
}

// ------------------------------------------------------------------
// 研究ごとの画面
// ------------------------------------------------------------------
export interface EvidenceDetail {
  header: EvidenceHeader;
  outcomes: OutcomeRow[];
  fields: FieldRow[];
  issues: IssueRow[];
  history: VerificationRow[];
  /** この研究を根拠にする記事・要約と、この研究に関わる段落 */
  citing: { asset: AssetHeader; paragraphs: ParagraphView[] }[];
}

export async function evidenceDetail(db: Db, evidenceId: string): Promise<EvidenceDetail | null> {
  const header = (await evidenceHeaders(db, [evidenceId])).get(evidenceId);
  if (!header) return null;
  const outcomes = await outcomesFor(db, [evidenceId]);
  const fields = await fieldsFor(db, [evidenceId]);
  const issues = (await db.query(`SELECT * FROM review_issues WHERE evidence_id=$1 OR outcome_id IN (SELECT outcome_id FROM outcomes WHERE evidence_id=$1) ORDER BY status='open' DESC, severity, issue_id`, [evidenceId])).rows.map(toIssue);
  const history = (await db.query(`SELECT * FROM verification_events WHERE evidence_id=$1 ORDER BY verification_id DESC LIMIT 50`, [evidenceId])).rows.map((r) => ({ ...r, verification_id: Number(r.verification_id), outcome_id: num(r.outcome_id), created_at: iso(r.created_at)! })) as VerificationRow[];
  const assetIds = (await db.query<{ asset_id: string }>(
    `SELECT DISTINCT a.asset_id FROM editorial_assets a JOIN asset_version_evidence e ON e.version_id=a.current_version_id
      WHERE e.evidence_id=$1 AND a.editorial_status NOT IN ('archived','excluded') ORDER BY a.asset_id`, [evidenceId])).rows.map((r) => r.asset_id);
  const citing = [];
  for (const id of assetIds) {
    const d = await assetDetail(db, id);
    if (d) citing.push({ asset: d.header, paragraphs: d.paragraphs.filter((p) => p.evidenceIds.includes(evidenceId) && (p.explicitRefs || p.numbers.length > 0)) });
  }
  return { header, outcomes, fields, issues, history, citing };
}

// ------------------------------------------------------------------
// 記事・要約ごとの画面
// ------------------------------------------------------------------
export interface AssetDetail {
  header: AssetHeader;
  sections: BodySection[];
  extra: Record<string, unknown>;
  evidence: { header: EvidenceHeader; role: string; outcomes: OutcomeRow[]; fields: FieldRow[] }[];
  paragraphs: ParagraphView[];
  issues: IssueRow[];
  reviews: { review_id: number; version_no: number; reviewer_id: string; action: string; checklist: Record<string, unknown>; note: string | null; created_at: string; current: boolean }[];
  versions: { version_no: number; created_by_kind: string; created_at: string; content_hash: string }[];
  /** 基準ページ（reference_page）だけ：概念・基準行・引用文献の利用条件・DB が示す承認の前提の不足 */
  reference: { concept: ConceptHeader; criteria: CriterionRow[]; rights: RightsRow[]; blockers: string[] } | null;
}

/**
 * 出典リストの n 番目 → 研究ID。[n] 参照を段落の根拠に使う。
 * PubMed の URL（PMID）を優先し、なければ DOI、それもなければ識別子として登録した URL で対応付ける。
 */
export function referenceMap(sections: BodySection[], idToEvidence: Map<string, string>): Map<number, string> {
  const refs = new Map<number, string>();
  const list = sections.find((s) => s.heading === '出典')?.blocks.find((b) => b.type === 'list');
  if (list && list.type === 'list') {
    list.items.forEach((item, i) => {
      const pmid = item.match(/pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)/)?.[1];
      const doi = item.match(/doi\.org\/(10\.\d{4,9}\/\S+)/)?.[1]?.toLowerCase();
      const urls = [...item.matchAll(/https:\/\/\S+/g)].map((m) => m[0]);
      const ev = (pmid && idToEvidence.get(`pmid:${pmid}`)) || (doi && idToEvidence.get(`doi:${doi}`)) || urls.map((u) => idToEvidence.get(`url:${u}`)).find(Boolean);
      if (ev) refs.set(i + 1, ev);
    });
  }
  return refs;
}

export async function assetDetail(db: Db, assetId: string): Promise<AssetDetail | null> {
  const a = (await db.query(
    `SELECT a.asset_id, a.asset_kind, a.audience, a.slug, a.editorial_status, a.hold_reason, v.version_id, v.version_no, v.content_hash,
            v.created_by_kind, v.title, v.dek, v.body
       FROM editorial_assets a JOIN asset_versions v ON v.version_id=a.current_version_id WHERE a.asset_id=$1`, [assetId])).rows[0];
  if (!a) return null;
  const body = a.body as { sections: BodySection[]; extra?: Record<string, unknown> };
  const header: AssetHeader = {
    asset_id: a.asset_id, asset_kind: a.asset_kind, audience: a.audience, slug: a.slug, editorial_status: a.editorial_status,
    hold_reason: a.hold_reason, version_id: Number(a.version_id), version_no: Number(a.version_no), content_hash: a.content_hash,
    created_by_kind: a.created_by_kind, title: a.title, dek: a.dek,
  };
  const ev = (await db.query<{ evidence_id: string; role: string }>(`SELECT evidence_id, role FROM asset_version_evidence WHERE version_id=$1 ORDER BY evidence_id`, [header.version_id])).rows;
  const ids = ev.map((e) => e.evidence_id);
  const headers = await evidenceHeaders(db, ids);
  const outcomes = await outcomesFor(db, ids);
  const fields = await fieldsFor(db, ids);
  const evidence = ev.map((e) => ({ header: headers.get(e.evidence_id)!, role: e.role, outcomes: outcomes.filter((o) => o.evidence_id === e.evidence_id), fields: fields.filter((f) => f.evidence_id === e.evidence_id) }));
  const idToEvidence = new Map<string, string>();
  for (const h of headers.values()) for (const i of h.identifiers) if (['pmid', 'doi', 'url'].includes(i.type)) idToEvidence.set(`${i.type}:${i.value}`, h.evidence_id);
  const refs = referenceMap(body.sections, idToEvidence);
  // 基準ページ：基準行の値も本文の数値の照合候補にする（研究の結果ではないので、別の種類として扱う）
  const concept = header.asset_kind === 'reference_page' ? await conceptOfAsset(db, assetId) : null;
  const criteria = concept ? await criteriaOf(db, concept.concept_id) : [];

  const paragraphs: ParagraphView[] = [];
  body.sections.forEach((s, si) => {
    if (s.heading === '出典') return;
    s.blocks.forEach((b, bi) => {
      const texts = b.type === 'paragraphs' ? b.text : b.items;
      texts.forEach((text, pi) => {
        const explicit = [...text.matchAll(/\[(\d+)\]/g)].map((m) => refs.get(Number(m[1]))).filter((x): x is string => !!x);
        const scope = explicit.length ? [...new Set(explicit)] : ids;
        const sources = [
          ...numberSources(outcomes.filter((o) => scope.includes(o.evidence_id)), fields.filter((f) => scope.includes(f.evidence_id))),
          ...criterionNumberSources(criteria.filter((c) => scope.includes(c.evidence_id))),
        ];
        paragraphs.push({ sectionIndex: si, blockIndex: bi, paragraphIndex: pi, section: s.heading, text, evidenceIds: scope, explicitRefs: explicit.length > 0, numbers: matchNumbers(text, sources) });
      });
    });
  });

  const issues = (await db.query(
    `SELECT * FROM review_issues WHERE asset_id=$1 OR (evidence_id = ANY($2) AND asset_id IS NULL) ORDER BY status='open' DESC, severity, issue_id`, [assetId, ids])).rows.map(toIssue);
  const reviews = (await db.query(
    `SELECT r.review_id, v.version_no, r.reviewer_id, r.action, r.checklist, r.note, r.created_at, r.version_id=$2 AS current
       FROM review_events r JOIN asset_versions v ON v.version_id=r.version_id WHERE r.asset_id=$1 ORDER BY r.review_id DESC`, [assetId, header.version_id])).rows
    .map((r) => ({ ...r, review_id: Number(r.review_id), version_no: Number(r.version_no), created_at: iso(r.created_at)! }));
  const versions = (await db.query(`SELECT version_no, created_by_kind, created_at, content_hash FROM asset_versions WHERE asset_id=$1 ORDER BY version_no DESC`, [assetId])).rows
    .map((r) => ({ ...r, version_no: Number(r.version_no), created_at: iso(r.created_at)! }));
  let reference: AssetDetail['reference'] = null;
  if (concept) {
    const cited = [...new Set([...criteria.map((c) => c.evidence_id), ...ids])];
    reference = { concept, criteria, rights: await rightsOf(db, cited), blockers: await referenceBlockers(db, assetId, header.version_id) };
  }
  return { header, sections: body.sections, extra: body.extra ?? {}, evidence, paragraphs, issues, reviews, versions, reference };
}

// ------------------------------------------------------------------
// 版の差分（I05：承認済みの版・前の版から何が変わったか）
// ------------------------------------------------------------------
export interface VersionDiff {
  asset_id: string;
  title: string;
  versions: { version_no: number; created_by_kind: string; created_at: string; approved: boolean }[];
  from: number;
  to: number;
  ops: import('./diff.ts').DiffOp[];
}

export async function versionDiff(db: Db, assetId: string, fromNo?: number, toNo?: number): Promise<VersionDiff | null> {
  const { units, diffUnits } = await import('./diff.ts');
  const vs = (await db.query(
    `SELECT v.version_no, v.created_by_kind, v.created_at, v.title, v.dek, v.body,
            EXISTS (SELECT 1 FROM review_events r WHERE r.version_id = v.version_id AND r.action = 'approve' AND r.content_hash = v.content_hash) AS approved
       FROM asset_versions v WHERE v.asset_id=$1 ORDER BY v.version_no`, [assetId])).rows;
  if (!vs.length) return null;
  const latest = Number(vs.at(-1)!.version_no);
  const to = toNo && vs.some((v) => Number(v.version_no) === toNo) ? toNo : latest;
  // 既定の比較元：対象より前で最後に承認された版、なければ直前の版
  const approvedBefore = vs.filter((v) => v.approved && Number(v.version_no) < to).at(-1);
  const from = fromNo && vs.some((v) => Number(v.version_no) === fromNo) ? fromNo : Number(approvedBefore?.version_no ?? Math.max(1, to - 1));
  const pick = (n: number) => vs.find((v) => Number(v.version_no) === n)!;
  const asUnits = (v: Record<string, unknown>) => [
    { section: '題', text: `題：${String(v['title'])}` }, { section: '題', text: `リード：${String(v['dek'] ?? '')}` },
    ...units(v['body'] as { sections: BodySection[] }),
  ];
  return {
    asset_id: assetId, title: String(vs.at(-1)!.title),
    versions: vs.map((v) => ({ version_no: Number(v.version_no), created_by_kind: v.created_by_kind, created_at: iso(v.created_at)!, approved: v.approved })),
    from, to, ops: diffUnits(asUnits(pick(from)), asUnits(pick(to))),
  };
}
