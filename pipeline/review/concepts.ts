/**
 * 監修作業台：基本概念の基準行と、引用文献の利用条件（ADR-0012）。
 * 照合・修正・取り消し・削除のたびに前後の値を verification_events に残す。最終的な強制は DB（CHECK・トリガ）が行う。
 */
import type { Db, Tx } from '../db.ts';
import { audit, withTx } from '../db.ts';
import { sha256 } from '../hash.ts';
import type { NumberSource } from './numbers.ts';
import { numbersInText } from './numbers.ts';

export type Comparator = '<' | '<=' | '>' | '>=' | '=';
export type CriterionRole = 'definition' | 'case_finding' | 'diagnostic_component' | 'severity' | 'assessment' | 'outcome';
export type RightsStatus = 'pending' | 'link_only' | 'cc_by' | 'cc_by_nc' | 'permission_granted';

export { CRITERION_ROLE_LABEL as ROLE_LABEL, SEX_LABEL, CHECK_SCOPE_LABEL, thresholdText } from '../../src/lib/labels.ts';
export const RIGHTS_LABEL: Record<RightsStatus, string> = {
  pending: '未判断', link_only: 'リンクと独自の説明・事実の記載のみ（転載しない）', cc_by: 'CC BY', cc_by_nc: 'CC BY-NC', permission_granted: '個別に許諾済み',
};

export interface CriterionRow {
  criterion_id: number;
  concept_id: string;
  criterion_key: string;
  edition: string;
  role: CriterionRole;
  component: string;
  population: string;
  age: string;
  sex: string;
  method: string;
  normalization: string;
  threshold_kind: 'numeric' | 'categorical';
  comparator: Comparator | null;
  value: number | null;
  unit: string | null;
  note: string | null;
  evidence_id: string;
  locator: { section?: string | null; source_url?: string | null; scope?: string | null; checked_at?: string | null };
  check_scope: string;
  data_status: string;
  extracted_by_kind: string;
  verified_by: string | null;
  verified_at: string | null;
  sort_order: number;
  row_hash: string;
}

export interface RightsRow {
  evidence_id: string;
  title: string;
  status: RightsStatus;
  basis_url: string | null;
  note: string | null;
  proposal: { status?: string; basis_url?: string; note?: string; from?: string } | null;
  decided_by: string | null;
  decided_at: string | null;
}

export interface ConceptHeader { concept_id: string; name_ja: string; name_en: string | null; taxonomy: string; aliases: string[] }

const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : d == null ? null : String(d));
const num = (v: unknown) => (v == null ? null : Number(v));

const CONTENT_KEYS = ['edition', 'role', 'component', 'population', 'age', 'sex', 'method', 'normalization', 'threshold_kind', 'comparator', 'value', 'unit', 'note', 'evidence_id'] as const;

export function criterionHash(c: Omit<CriterionRow, 'row_hash'>): string {
  return sha256({ id: c.criterion_id, ...Object.fromEntries(CONTENT_KEYS.map((k) => [k, c[k]])), locator: c.locator, s: c.data_status, by: c.verified_by }).slice(0, 16);
}

function toCriterion(r: Record<string, unknown>): CriterionRow {
  const c = {
    criterion_id: Number(r['criterion_id']), concept_id: String(r['concept_id']), criterion_key: String(r['criterion_key']),
    edition: String(r['edition']), role: r['role'] as CriterionRole, component: String(r['component']), population: String(r['population']),
    age: String(r['age']), sex: String(r['sex']), method: String(r['method']), normalization: String(r['normalization']),
    threshold_kind: r['threshold_kind'] as 'numeric' | 'categorical', comparator: (r['comparator'] as Comparator) ?? null,
    value: num(r['value']), unit: (r['unit'] as string) ?? null, note: (r['note'] as string) ?? null, evidence_id: String(r['evidence_id']),
    locator: (r['locator'] as CriterionRow['locator']) ?? {}, check_scope: String(r['check_scope']), data_status: String(r['data_status']),
    extracted_by_kind: String(r['extracted_by_kind']), verified_by: (r['verified_by'] as string) ?? null, verified_at: iso(r['verified_at']),
    sort_order: Number(r['sort_order']),
  };
  return { ...c, row_hash: criterionHash(c) };
}

export async function conceptOfAsset(db: Db | Tx, assetId: string): Promise<ConceptHeader | null> {
  const r = await db.query(
    `SELECT c.concept_id, c.name_ja, c.name_en, c.taxonomy, c.aliases FROM editorial_assets a JOIN concepts c ON c.concept_id = a.concept_id
      WHERE a.asset_id=$1 AND a.asset_kind='reference_page'`, [assetId]);
  return (r.rows[0] as ConceptHeader | undefined) ?? null;
}

export async function criteriaOf(db: Db | Tx, conceptId: string): Promise<CriterionRow[]> {
  return (await db.query(`SELECT * FROM concept_criteria WHERE concept_id=$1 ORDER BY sort_order, criterion_id`, [conceptId])).rows.map(toCriterion);
}

/** 基準ページが引用する文献の利用条件（基準の出典と版の根拠） */
export async function rightsOf(db: Db | Tx, evidenceIds: string[]): Promise<RightsRow[]> {
  if (!evidenceIds.length) return [];
  const r = await db.query(
    `SELECT r.evidence_id, r.title_original AS title, COALESCE(x.status,'pending') AS status, x.basis_url, x.note, x.proposal, x.decided_by, x.decided_at
       FROM records r LEFT JOIN record_rights x ON x.evidence_id = r.evidence_id WHERE r.evidence_id = ANY($1) ORDER BY r.evidence_id`, [evidenceIds]);
  return r.rows.map((x) => ({ ...x, decided_at: iso(x.decided_at) })) as RightsRow[];
}

/** DB の承認の前提（reference_page_blockers）を、画面に出すために読む */
export async function referenceBlockers(db: Db | Tx, assetId: string, versionId: number): Promise<string[]> {
  return (await db.query<{ b: string[] }>(`SELECT reference_page_blockers($1,$2) AS b`, [assetId, versionId])).rows[0]?.b ?? [];
}

/** 本文の数値の照合に使う、基準行の値（照合済みかどうかを付ける） */
export function criterionNumberSources(criteria: CriterionRow[]): NumberSource[] {
  const out: NumberSource[] = [];
  for (const c of criteria) {
    const base = { verified: c.verified_by != null && c.data_status === 'reported', evidenceId: c.evidence_id, criterionId: c.criterion_id };
    const label = `基準「${c.edition}／${c.component}」`;
    if (c.value != null) out.push({ ...base, value: c.value, label: `${label}：境界値` });
    for (const [k, t] of [['対象', c.population], ['年齢', c.age], ['測定法', c.method], ['補正', c.normalization], ['構成要素', c.component], ['版', c.edition]] as const) {
      out.push(...numbersInText(t, { ...base, label: `${label}：${k}` }));
    }
  }
  return out;
}

// ------------------------------------------------------------------
// 操作
// ------------------------------------------------------------------
export class CriterionConflict extends Error {}

async function lockCriterion(tx: Tx, id: number): Promise<CriterionRow> {
  if (!Number.isInteger(id)) throw new Error('基準行の番号が不正です。');
  const r = await tx.query(`SELECT * FROM concept_criteria WHERE criterion_id=$1 FOR UPDATE`, [id]);
  if (!r.rows[0]) throw new Error(`基準行 ${id} がありません。`);
  return toCriterion(r.rows[0]);
}

function checkExpected(c: CriterionRow, expected: string | undefined) {
  if (expected !== undefined && c.row_hash !== expected) throw new CriterionConflict(`基準行「${c.component}」は画面を開いた後に変更されています。開き直してから操作してください。`);
}

const view = (c: CriterionRow) => Object.fromEntries([...CONTENT_KEYS, 'locator', 'data_status', 'verified_by'].map((k) => [k, c[k as keyof CriterionRow]]));

async function logEvent(tx: Tx, c: CriterionRow, action: string, reviewerId: string, before: unknown, after: unknown, sourceUrl: string | null, locator: string | null, note: string | null) {
  await tx.query(
    `INSERT INTO verification_events (evidence_id, target_kind, criterion_id, concept_id, action, reviewer_id, before_value, after_value, source_url, locator, note)
     VALUES ($1,'criterion',$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [c.evidence_id, action === 'remove' ? null : c.criterion_id, c.concept_id, action, reviewerId, before, after, sourceUrl, locator, note]);
}

/** 原典と一致：照合済みにする（境界の欠けた数値の基準は、修正で埋めるまで照合できない） */
export async function verifyCriterion(db: Db, i: { reviewerId: string; criterionId: number; expectedHash?: string | undefined; locator?: string | null; sourceUrl?: string | null; note?: string | null }) {
  return withTx(db, async (tx) => {
    const before = await lockCriterion(tx, i.criterionId);
    checkExpected(before, i.expectedHash);
    if (before.verified_by) throw new Error('すでに照合済みです。');
    if (before.threshold_kind === 'numeric' && (before.comparator == null || before.value == null || before.unit == null)) {
      throw new Error('不等号・値・単位のどれかが未確認です。原典の該当表で確かめ、「修正して照合済みにする」で埋めてください（推測で埋めない）。');
    }
    const section = i.locator?.trim() || before.locator.section?.trim();
    if (!section) throw new Error('照合には、原典の該当箇所（例：Table 2）が必要です。');
    await tx.query(
      `UPDATE concept_criteria SET verified_by=$2, verified_at=clock_timestamp(), data_status='reported',
         locator = locator || jsonb_strip_nulls(jsonb_build_object('section', $3::text, 'source_url', $4::text))
       WHERE criterion_id=$1`, [i.criterionId, i.reviewerId, section, i.sourceUrl?.trim() || null]);
    const after = await lockCriterion(tx, i.criterionId);
    await logEvent(tx, after, 'verify', i.reviewerId, view(before), view(after), after.locator.source_url ?? null, section, i.note ?? null);
    return after;
  });
}

export type CriterionPatch = Partial<Pick<CriterionRow, 'edition' | 'role' | 'component' | 'population' | 'age' | 'sex' | 'method' | 'normalization' | 'threshold_kind' | 'comparator' | 'value' | 'unit' | 'note'>>;

function patchProblem(c: Pick<CriterionRow, 'threshold_kind' | 'comparator' | 'value' | 'unit' | 'edition' | 'component'>): string | null {
  if (!c.edition?.trim()) return '版は必須です。';
  if (!c.component?.trim()) return '構成要素は必須です。';
  if (c.threshold_kind === 'categorical') {
    if (c.comparator != null || c.value != null || c.unit != null) return '区分の基準には、不等号・値・単位を入れません。';
    return null;
  }
  if (c.comparator == null || c.value == null || !c.unit?.trim()) return '数値の基準を照合済みにするには、不等号・値・単位がすべて必要です（原典の記載どおり）。';
  if (!Number.isFinite(c.value)) return '値が数値ではありません。';
  return null;
}

/** 原典に合わせて修正し、照合済みにする（人の入力。AI の由来を外す） */
export async function correctCriterion(db: Db, i: { reviewerId: string; criterionId: number; expectedHash?: string | undefined; patch: CriterionPatch; sourceUrl: string; locator: string; note?: string | null }) {
  if (!/^https:\/\//.test(i.sourceUrl ?? '')) throw new Error('修正には、照合した原典の URL（https）が必要です。');
  if (!i.locator?.trim()) throw new Error('修正には、照合した位置（例：Table 2）が必要です。');
  return withTx(db, async (tx) => {
    const before = await lockCriterion(tx, i.criterionId);
    checkExpected(before, i.expectedHash);
    const next = { ...before, ...i.patch };
    if (next.threshold_kind === 'categorical') { next.comparator = null; next.value = null; next.unit = null; }
    const bad = patchProblem(next);
    if (bad) throw new Error(bad);
    await tx.query(
      `UPDATE concept_criteria SET edition=$2, role=$3, component=$4, population=$5, age=$6, sex=$7, method=$8, normalization=$9,
         threshold_kind=$10, comparator=$11, value=$12, unit=$13, note=$14, data_status='reported', extracted_by_kind='human', ai_run_id=NULL,
         locator = locator || jsonb_build_object('section', $15::text, 'source_url', $16::text),
         verified_by=$17, verified_at=clock_timestamp()
       WHERE criterion_id=$1`,
      [i.criterionId, next.edition.trim(), next.role, next.component.trim(), next.population, next.age, next.sex, next.method, next.normalization,
        next.threshold_kind, next.comparator, next.value, next.unit?.trim() ?? null, next.note, i.locator.trim(), i.sourceUrl.trim(), i.reviewerId]);
    const after = await lockCriterion(tx, i.criterionId);
    await logEvent(tx, after, 'correct', i.reviewerId, view(before), view(after), i.sourceUrl.trim(), i.locator.trim(), i.note ?? null);
    return after;
  });
}

export async function unverifyCriterion(db: Db, i: { reviewerId: string; criterionId: number; expectedHash?: string | undefined; note: string }) {
  if (!i.note?.trim()) throw new Error('取り消しの理由が必要です。');
  return withTx(db, async (tx) => {
    const before = await lockCriterion(tx, i.criterionId);
    checkExpected(before, i.expectedHash);
    if (!before.verified_by) throw new Error('照合されていません。');
    await tx.query(`UPDATE concept_criteria SET verified_by=NULL, verified_at=NULL, data_status='not_verified' WHERE criterion_id=$1`, [i.criterionId]);
    const after = await lockCriterion(tx, i.criterionId);
    await logEvent(tx, after, 'unverify', i.reviewerId, view(before), view(after), null, null, i.note.trim());
    return after;
  });
}

/** 原典にない・重複・この概念に当たらない基準行を削除する（理由必須。削除で公開中のページは保留になる） */
export async function removeCriterion(db: Db, i: { reviewerId: string; criterionId: number; expectedHash?: string | undefined; note: string }) {
  if (!i.note?.trim()) throw new Error('削除の理由が必要です。');
  return withTx(db, async (tx) => {
    const before = await lockCriterion(tx, i.criterionId);
    checkExpected(before, i.expectedHash);
    const rev = await tx.query(`SELECT 1 FROM reviewers WHERE reviewer_id=$1 AND active`, [i.reviewerId]);
    if (!rev.rowCount) throw new Error(`${i.reviewerId} は有効なレビュアーとして登録されていません。`);
    await tx.query(`UPDATE review_issues SET criterion_id=NULL WHERE criterion_id=$1`, [i.criterionId]);
    await tx.query(`DELETE FROM concept_criteria WHERE criterion_id=$1`, [i.criterionId]);
    await logEvent(tx, before, 'remove', i.reviewerId, view(before), {}, null, null, i.note.trim());
  });
}

/** 引用文献の利用条件を人が判断する。pending に戻すことはできない（判断の取り消しは別の判断で上書きする） */
export async function decideRights(db: Db, i: { reviewerId: string; evidenceId: string; status: Exclude<RightsStatus, 'pending'>; basisUrl?: string | null; note: string }) {
  if (!(['link_only', 'cc_by', 'cc_by_nc', 'permission_granted'] as const).includes(i.status)) throw new Error('利用条件の区分が不正です。');
  if (!i.note?.trim()) throw new Error('判断の理由（何を確認したか）が必要です。');
  if (i.status !== 'link_only' && !/^https:\/\//.test(i.basisUrl ?? '')) throw new Error('ライセンス・許諾の根拠の URL（https）が必要です。');
  return withTx(db, async (tx) => {
    const prev = (await tx.query(`SELECT status FROM record_rights WHERE evidence_id=$1 FOR UPDATE`, [i.evidenceId])).rows[0];
    await tx.query(
      `INSERT INTO record_rights (evidence_id, status, basis_url, note, decided_by, decided_at) VALUES ($1,$2,$3,$4,$5,clock_timestamp())
       ON CONFLICT (evidence_id) DO UPDATE SET status=EXCLUDED.status, basis_url=EXCLUDED.basis_url, note=EXCLUDED.note,
         decided_by=EXCLUDED.decided_by, decided_at=EXCLUDED.decided_at`,
      [i.evidenceId, i.status, i.basisUrl?.trim() || null, i.note.trim(), i.reviewerId]);
    await audit(tx, i.reviewerId, 'decide_rights', i.evidenceId, { from: prev?.status ?? null, to: i.status, basis_url: i.basisUrl ?? null, note: i.note.trim() });
  });
}
