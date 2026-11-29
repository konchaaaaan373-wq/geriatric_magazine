/**
 * 人による原文照合（study_fields / outcomes）。
 *
 * - 照合は「有効な人のレビュアー」が「原文中の位置（locator）」を確かめて記録する。AI は照合者になれない（reviewers は人のみ）
 * - 照合の結果は reported（記載あり）/ not_reported（記載なし）/ not_applicable（該当なし）/ not_accessible（原文を確認できない）
 * - 値を訂正して照合した場合は extracted_by_kind='human' とし、AI・規則による由来を外す
 * - 照合した内容が後から変わると、照合は DB のトリガで自動的に失効する（移行 0004）
 * - 照合だけでは何も公開されない。公開は要約の人の承認（editorial.ts）を経た研究だけ
 */
import type { Db, Tx } from './db.ts';
import { audit, withTx } from './db.ts';
import { canonicalJson, sha256 } from './hash.ts';
import { DESIGN_LABELS, type DesignCode, type DesignValue } from './design.ts';
import { identifierUrl, type IdType } from './ids.ts';
import { formatEstimate, FIELD_LABEL, DATA_STATUS_LABEL, EDITORIAL_LABEL } from '../src/lib/labels.ts';
import type { DataStatus, EditorialStatus } from './types.ts';

export const FIELD_KEYS = [
  'study_design', 'question', 'population', 'intervention', 'comparison', 'setting',
  'country_of_study', 'sample_size', 'age_distribution', 'frailty', 'adl_function', 'cognition',
  'comorbidity', 'followup', 'limitations', 'applicability_older_adults', 'academic_significance', 'funding_coi',
] as const;
export type FieldKey = (typeof FIELD_KEYS)[number];

/** 学術的意義・適用可能性・限界は原則として編集部の解釈（data-spec §3） */
const INTERPRETATION_KEYS: readonly string[] = ['limitations', 'applicability_older_adults', 'academic_significance'];

export const VERIFIED_STATUSES = ['reported', 'not_reported', 'not_applicable', 'not_accessible'] as const;
export type VerifiedStatus = (typeof VERIFIED_STATUSES)[number];

export const MEASURES = ['RR', 'OR', 'HR', 'RD', 'MD', 'SMD', 'IRR', 'NNT', 'proportion', 'other'] as const;
export type Measure = (typeof MEASURES)[number];
export const CI_SIDES = ['two_sided', 'lower_one_sided', 'upper_one_sided'] as const;
export type CiSided = (typeof CI_SIDES)[number];

export const VERIFIED_DESIGN_BASIS = '人が原文と照合';

type Locator = Record<string, unknown>;

export class VerificationError extends Error {}

function fail(msg: string): never {
  throw new VerificationError(msg);
}

function assertVerifiedStatus(s: string): asserts s is VerifiedStatus {
  if (!(VERIFIED_STATUSES as readonly string[]).includes(s)) {
    fail(`照合の結果は ${VERIFIED_STATUSES.join(' / ')} のいずれか（指定：${s}）。未照合に戻すときは revoke を使う`);
  }
}

function usableLocator(l: unknown): l is Locator {
  return l != null && typeof l === 'object' && !Array.isArray(l) && Object.keys(l).length > 0;
}

function assertLocatorShape(l: unknown): asserts l is Locator | undefined {
  if (l !== undefined && !usableLocator(l)) fail('locator は空でない JSON オブジェクト（例 {"section":"Results","table":2}）');
}

async function assertActiveReviewer(db: Db | Tx, reviewerId: string) {
  const r = await db.query(`SELECT active FROM reviewers WHERE reviewer_id=$1`, [reviewerId]);
  if (!r.rows[0]?.active) fail(`${reviewerId} は有効なレビュアーとして登録されていない（review add-reviewer で人だけを登録する）`);
}

async function assertRecord(db: Db | Tx, evidenceId: string) {
  const r = await db.query(`SELECT 1 FROM records WHERE evidence_id=$1`, [evidenceId]);
  if (!r.rowCount) fail(`研究 ${evidenceId} がない`);
}

// ------------------------------------------------------------------
// 構造化項目（study_fields）
// ------------------------------------------------------------------
export interface VerifyFieldInput {
  evidenceId: string;
  fieldKey: string;
  reviewerId: string;
  status: string;
  /** 訂正後の値。省略時は現在の値を原文と照合したものとする */
  value?: unknown;
  /** study_design のみ：研究デザインのコード（design.ts） */
  design?: string;
  statementKind?: 'fact' | 'interpretation';
  locator?: Locator;
  note?: string;
}

export interface VerifyResult {
  target: string;
  status: VerifiedStatus;
  corrected: boolean;
}

function designValue(code: string): DesignValue {
  if (!(code in DESIGN_LABELS)) fail(`研究デザインのコードが不明：${code}（${Object.keys(DESIGN_LABELS).join(' / ')}）`);
  return { code: code as DesignCode, label_ja: DESIGN_LABELS[code as DesignCode], basis: VERIFIED_DESIGN_BASIS };
}

function isEmptyValue(v: unknown): boolean {
  return v == null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);
}

export async function verifyField(db: Db, input: VerifyFieldInput): Promise<VerifyResult> {
  const { evidenceId, fieldKey, reviewerId, status } = input;
  if (!(FIELD_KEYS as readonly string[]).includes(fieldKey)) fail(`項目名が不明：${fieldKey}（${FIELD_KEYS.join(', ')}）`);
  assertVerifiedStatus(status);
  assertLocatorShape(input.locator);
  if (fieldKey === 'study_design' && input.value !== undefined) fail('研究デザインは --design <コード> で指定する');
  if (fieldKey !== 'study_design' && input.design !== undefined) fail('--design は study_design にだけ使う');
  if (status !== 'reported' && (input.value !== undefined || input.design !== undefined)) {
    fail(`${status} では値を指定しない（記載のない値を残さない）`);
  }

  return withTx(db, async (tx) => {
    await assertRecord(tx, evidenceId);
    await assertActiveReviewer(tx, reviewerId);
    const cur = (await tx.query(`SELECT * FROM study_fields WHERE evidence_id=$1 AND field_key=$2 FOR UPDATE`, [evidenceId, fieldKey])).rows[0];

    let next: unknown = null;
    let corrected: boolean;
    if (status === 'reported') {
      if (fieldKey === 'study_design') {
        const code = input.design ?? (cur?.value as DesignValue | null)?.code;
        if (!code) fail('研究デザインのコードを --design で指定する');
        next = designValue(code);
        corrected = (cur?.value as DesignValue | null)?.code !== code;
      } else {
        next = input.value !== undefined ? input.value : cur?.value;
        if (isEmptyValue(next)) fail('原文に記載がある値を --value または --text で指定する（現在の値がない）');
        corrected = !cur || canonicalJson(cur.value ?? null) !== canonicalJson(next);
      }
    } else {
      corrected = cur?.value != null;
    }

    const kind = input.statementKind ?? cur?.statement_kind ?? (INTERPRETATION_KEYS.includes(fieldKey) ? 'interpretation' : 'fact');
    const locator = input.locator ?? cur?.locator ?? null;
    if (status === 'reported' && kind === 'fact' && !usableLocator(locator)) {
      fail('原文に記載がある事実を照合済みにするには、原文中の位置を --locator で指定する（例 {"section":"Methods","page":3}）');
    }

    await tx.query(
      `INSERT INTO study_fields (evidence_id, field_key, value, statement_kind, data_status, locator, extracted_by_kind, verified_by, verified_at)
       VALUES ($1,$2,$3,$4,$5,$6,'human',$7,clock_timestamp())
       ON CONFLICT (evidence_id, field_key) DO UPDATE SET
         value=EXCLUDED.value, statement_kind=EXCLUDED.statement_kind, data_status=EXCLUDED.data_status, locator=EXCLUDED.locator,
         extracted_by_kind = CASE WHEN $8 THEN 'human' ELSE study_fields.extracted_by_kind END,
         ai_run_id         = CASE WHEN $8 THEN NULL ELSE study_fields.ai_run_id END,
         derived_from      = CASE WHEN $8 THEN NULL ELSE study_fields.derived_from END,
         verified_by=EXCLUDED.verified_by, verified_at=EXCLUDED.verified_at`,
      [evidenceId, fieldKey, next === null ? null : JSON.stringify(next), kind, status, locator, reviewerId, corrected],
    );
    await audit(tx, reviewerId, 'verify_field', `${evidenceId}:${fieldKey}`, {
      status, corrected, previous_value_hash: cur ? sha256(cur.value ?? null) : null, value_hash: sha256(next), note: input.note ?? null,
    });
    return { target: `${evidenceId}:${fieldKey}`, status, corrected };
  });
}

// ------------------------------------------------------------------
// 結果（outcomes）
// ------------------------------------------------------------------
export interface OutcomeValues {
  name?: string;
  comparison?: string | null;
  population?: string | null;
  timepoint?: string | null;
  measure?: string;
  value?: number;
  ciLow?: number | null;
  ciHigh?: number | null;
  ciLevel?: number;
  ciSided?: string;
  unit?: string | null;
}

interface OutcomeRow {
  name: string;
  comparison: string | null;
  population: string | null;
  timepoint: string | null;
  measure: Measure | null;
  value: number | null;
  ci_low: number | null;
  ci_high: number | null;
  ci_level: number;
  ci_sided: CiSided;
  ci_lower_unbounded: boolean;
  ci_upper_unbounded: boolean;
  unit: string | null;
}

const num = (v: unknown) => (v == null ? null : Number(v));

function rowOf(r: Record<string, unknown>): OutcomeRow {
  return {
    name: r['name'] as string,
    comparison: (r['comparison'] as string | null) ?? null,
    population: (r['population'] as string | null) ?? null,
    timepoint: (r['timepoint'] as string | null) ?? null,
    measure: (r['measure'] as Measure | null) ?? null,
    value: num(r['value']),
    ci_low: num(r['ci_low']),
    ci_high: num(r['ci_high']),
    ci_level: Number(r['ci_level']),
    ci_sided: r['ci_sided'] as CiSided,
    ci_lower_unbounded: r['ci_lower_unbounded'] as boolean,
    ci_upper_unbounded: r['ci_upper_unbounded'] as boolean,
    unit: (r['unit'] as string | null) ?? null,
  };
}

/**
 * 訂正を当てた結果の値を作り、信頼区間の規則を確かめる。
 * - 水準は 0〜1 の小数（0.975 を 97.5% として表示する。丸めない）
 * - 片側区間は反対側を無限とし、その側の値を持たない（999 などの代用値を入れない）
 * - 両側区間は上下とも記載があるか、両方とも記載なし
 */
export function applyOutcomeValues(base: OutcomeRow | null, v: OutcomeValues, reported: boolean): OutcomeRow {
  const name = v.name ?? base?.name;
  if (!name || !name.trim()) fail('アウトカム名（--name）が必要');
  const measure = (v.measure ?? base?.measure ?? null) as Measure | null;
  if (measure != null && !(MEASURES as readonly string[]).includes(measure)) fail(`指標が不明：${measure}（${MEASURES.join(' / ')}）`);
  const sided = (v.ciSided ?? base?.ci_sided ?? 'two_sided') as CiSided;
  if (!(CI_SIDES as readonly string[]).includes(sided)) fail(`信頼区間の側が不明：${sided}（${CI_SIDES.join(' / ')}）`);
  const level = v.ciLevel ?? base?.ci_level ?? 0.95;
  if (!(level > 0 && level < 1)) fail(`信頼区間の水準は 0〜1 の小数で指定する（例 0.95、0.975。指定：${level}）`);
  for (const [k, x] of Object.entries({ value: v.value, ciLow: v.ciLow, ciHigh: v.ciHigh })) {
    if (x != null && !Number.isFinite(x)) fail(`${k} が数値でない`);
  }
  const keep = {
    name,
    comparison: v.comparison !== undefined ? v.comparison : base?.comparison ?? null,
    population: v.population !== undefined ? v.population : base?.population ?? null,
    timepoint: v.timepoint !== undefined ? v.timepoint : base?.timepoint ?? null,
    measure,
    unit: v.unit !== undefined ? v.unit : base?.unit ?? null,
    ci_level: level,
  };
  if (!reported) {
    if (v.value !== undefined || v.ciLow !== undefined || v.ciHigh !== undefined || v.ciSided !== undefined) {
      fail('記載なし等の結果には数値・信頼区間を指定しない');
    }
    return { ...keep, value: null, ci_low: null, ci_high: null, ci_sided: 'two_sided', ci_lower_unbounded: false, ci_upper_unbounded: false };
  }
  const value = v.value !== undefined ? v.value : base?.value ?? null;
  if (value == null) fail('原文に記載がある推定値を --value で指定する');
  let lo = v.ciLow !== undefined ? v.ciLow : base?.ci_low ?? null;
  let hi = v.ciHigh !== undefined ? v.ciHigh : base?.ci_high ?? null;
  if (sided === 'lower_one_sided') {
    if (v.ciHigh != null) fail('下側の片側区間（lower_one_sided）は上限が無限。--ci-high は指定しない');
    hi = null;
    if (lo == null) fail('片側区間の下限（--ci-low）が必要');
  } else if (sided === 'upper_one_sided') {
    if (v.ciLow != null) fail('上側の片側区間（upper_one_sided）は下限が無限。--ci-low は指定しない');
    lo = null;
    if (hi == null) fail('片側区間の上限（--ci-high）が必要');
  } else if ((lo == null) !== (hi == null)) {
    fail('両側区間は下限と上限の両方を指定する（記載がなければ両方とも記載なしのまま）');
  }
  if (lo != null && hi != null && lo > hi) fail(`信頼区間の下限 ${lo} が上限 ${hi} より大きい`);
  return {
    ...keep, value, ci_low: lo, ci_high: hi, ci_sided: sided,
    ci_lower_unbounded: sided === 'upper_one_sided', ci_upper_unbounded: sided === 'lower_one_sided',
  };
}

const OUTCOME_KEYS: (keyof OutcomeRow)[] = [
  'name', 'comparison', 'population', 'timepoint', 'measure', 'value', 'ci_low', 'ci_high', 'ci_level', 'ci_sided',
  'ci_lower_unbounded', 'ci_upper_unbounded', 'unit',
];

export function changedOutcomeKeys(a: OutcomeRow, b: OutcomeRow): (keyof OutcomeRow)[] {
  return OUTCOME_KEYS.filter((k) => a[k] !== b[k]);
}

export interface VerifyOutcomeInput extends OutcomeValues {
  outcomeId: number;
  reviewerId: string;
  status: string;
  locator?: Locator;
  note?: string;
}

export async function verifyOutcome(db: Db, input: VerifyOutcomeInput): Promise<VerifyResult & { changed: string[] }> {
  assertVerifiedStatus(input.status);
  assertLocatorShape(input.locator);
  if (!Number.isInteger(input.outcomeId)) fail(`結果の番号が不正：${input.outcomeId}`);
  const status = input.status;
  return withTx(db, async (tx) => {
    const raw = (await tx.query(`SELECT * FROM outcomes WHERE outcome_id=$1 FOR UPDATE`, [input.outcomeId])).rows[0];
    if (!raw) fail(`結果 #${input.outcomeId} がない（verify list <evidence_id> で番号を確認する）`);
    await assertActiveReviewer(tx, input.reviewerId);
    const before = rowOf(raw);
    const after = applyOutcomeValues(before, input, status === 'reported');
    const changed = changedOutcomeKeys(before, after);
    const locator = input.locator ?? raw.locator ?? null;
    if (status === 'reported' && !usableLocator(locator)) {
      fail('原文に記載がある結果を照合済みにするには、原文中の位置を --locator で指定する（例 {"section":"Results","table":2}）');
    }
    const corrected = changed.length > 0;
    await tx.query(
      `UPDATE outcomes SET name=$2, comparison=$3, population=$4, timepoint=$5, measure=$6, value=$7, ci_low=$8, ci_high=$9,
         ci_level=$10, ci_sided=$11, ci_lower_unbounded=$12, ci_upper_unbounded=$13, unit=$14, data_status=$15, locator=$16,
         extracted_by_kind = CASE WHEN $17 THEN 'human' ELSE extracted_by_kind END,
         verified_by=$18, verified_at=clock_timestamp()
       WHERE outcome_id=$1`,
      [input.outcomeId, after.name, after.comparison, after.population, after.timepoint, after.measure, after.value, after.ci_low, after.ci_high,
        after.ci_level, after.ci_sided, after.ci_lower_unbounded, after.ci_upper_unbounded, after.unit, status, locator, corrected, input.reviewerId],
    );
    await audit(tx, input.reviewerId, 'verify_outcome', `outcome:${input.outcomeId}`, {
      evidence_id: raw.evidence_id, status, corrected,
      changes: Object.fromEntries(changed.map((k) => [k, { from: before[k], to: after[k] }])),
      note: input.note ?? null,
    });
    return { target: `outcome:${input.outcomeId}`, status, corrected, changed };
  });
}

export interface AddOutcomeInput extends OutcomeValues {
  evidenceId: string;
  /** 原文から入力した人（有効なレビュアー）。入力しただけでは照合済みにならない */
  enteredBy: string;
  locator: Locator;
  note?: string;
}

/** 人が原文から結果を追加する。未照合（not_verified）で入り、verify outcome で照合する。 */
export async function addOutcome(db: Db, input: AddOutcomeInput): Promise<number> {
  if (!usableLocator(input.locator)) fail('原文中の位置を --locator で指定する（例 {"section":"Results","table":2}）');
  const row = applyOutcomeValues(null, input, true);
  return withTx(db, async (tx) => {
    await assertRecord(tx, input.evidenceId);
    await assertActiveReviewer(tx, input.enteredBy);
    const r = await tx.query<{ outcome_id: string }>(
      `INSERT INTO outcomes (evidence_id, name, comparison, population, timepoint, measure, value, ci_low, ci_high, ci_level,
         ci_sided, ci_lower_unbounded, ci_upper_unbounded, unit, data_status, locator, extracted_by_kind)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'not_verified',$15,'human') RETURNING outcome_id`,
      [input.evidenceId, row.name, row.comparison, row.population, row.timepoint, row.measure, row.value, row.ci_low, row.ci_high,
        row.ci_level, row.ci_sided, row.ci_lower_unbounded, row.ci_upper_unbounded, row.unit, input.locator],
    );
    const id = Number(r.rows[0]!.outcome_id);
    await audit(tx, input.enteredBy, 'add_outcome', `outcome:${id}`, { evidence_id: input.evidenceId, note: input.note ?? null });
    return id;
  });
}

// ------------------------------------------------------------------
// 照合の取消
// ------------------------------------------------------------------
export type VerificationTarget = { kind: 'field'; evidenceId: string; fieldKey: string } | { kind: 'outcome'; outcomeId: number };

/** 照合を取り消して未照合に戻す（照合の誤り、原文の差し替えなど）。理由を残す。 */
export async function revokeVerification(db: Db, target: VerificationTarget, reviewerId: string, reason: string): Promise<string> {
  if (!reason?.trim()) fail('取消の理由が必要');
  return withTx(db, async (tx) => {
    await assertActiveReviewer(tx, reviewerId);
    const r = target.kind === 'field'
      ? await tx.query(
        `UPDATE study_fields SET verified_by=NULL, verified_at=NULL, data_status='not_verified'
          WHERE evidence_id=$1 AND field_key=$2 AND verified_by IS NOT NULL`, [target.evidenceId, target.fieldKey])
      : await tx.query(
        `UPDATE outcomes SET verified_by=NULL, verified_at=NULL, data_status='not_verified'
          WHERE outcome_id=$1 AND verified_by IS NOT NULL`, [target.outcomeId]);
    const label = target.kind === 'field' ? `${target.evidenceId}:${target.fieldKey}` : `outcome:${target.outcomeId}`;
    if (!r.rowCount) fail(`${label} は照合済みではない`);
    await audit(tx, reviewerId, 'revoke_verification', label, { reason });
    return label;
  });
}

// ------------------------------------------------------------------
// 照合用の一覧
// ------------------------------------------------------------------
export interface SheetField {
  field_key: string;
  label: string;
  value: unknown;
  data_status: DataStatus | null;
  statement_kind: string | null;
  extracted_by_kind: string | null;
  locator: Locator | null;
  verified_by: string | null;
  verified_at: string | null;
}
export interface SheetOutcome {
  outcome_id: number;
  name: string;
  comparison: string | null;
  population: string | null;
  timepoint: string | null;
  estimate: string | null;
  data_status: DataStatus;
  extracted_by_kind: string | null;
  locator: Locator | null;
  verified_by: string | null;
  verified_at: string | null;
}
export interface VerificationSheet {
  evidence_id: string;
  title_original: string;
  journal: string | null;
  pub_date: string | null;
  identifiers: { type: string; value: string; url: string | null }[];
  notices: { integrity_id: number; kind: string; status: string; detail: string | null }[];
  summary: { asset_id: string; editorial_status: EditorialStatus; hold_reason: string | null } | null;
  fields: SheetField[];
  outcomes: SheetOutcome[];
}

const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : d == null ? null : String(d));

export async function verificationSheet(db: Db, evidenceId: string): Promise<VerificationSheet> {
  const rec = (await db.query(`SELECT evidence_id, title_original, journal, pub_date FROM records WHERE evidence_id=$1`, [evidenceId])).rows[0];
  if (!rec) fail(`研究 ${evidenceId} がない`);
  const ids = (await db.query(`SELECT id_type, value_normalized FROM identifiers WHERE evidence_id=$1 ORDER BY id_type`, [evidenceId])).rows;
  const fields = (await db.query(`SELECT * FROM study_fields WHERE evidence_id=$1`, [evidenceId])).rows;
  const outcomes = (await db.query(`SELECT * FROM outcomes WHERE evidence_id=$1 ORDER BY outcome_id`, [evidenceId])).rows;
  const notices = (await db.query(
    `SELECT integrity_id, kind, status, detail FROM integrity_events WHERE evidence_id=$1 ORDER BY integrity_id`, [evidenceId])).rows;
  const summary = (await db.query(
    `SELECT asset_id, editorial_status, hold_reason FROM editorial_assets WHERE asset_kind='evidence_summary' AND primary_evidence_id=$1 ORDER BY asset_id LIMIT 1`,
    [evidenceId])).rows[0] ?? null;
  const byKey = new Map(fields.map((f) => [f.field_key as string, f]));
  return {
    evidence_id: rec.evidence_id,
    title_original: rec.title_original,
    journal: rec.journal,
    pub_date: rec.pub_date ? iso(rec.pub_date)!.slice(0, 10) : null,
    identifiers: ids.map((i) => ({ type: i.id_type, value: i.value_normalized, url: identifierUrl({ type: i.id_type as IdType, normalized: i.value_normalized }) })),
    notices: notices.map((n) => ({ integrity_id: Number(n.integrity_id), kind: n.kind, status: n.status, detail: n.detail })),
    summary,
    fields: FIELD_KEYS.map((k) => {
      const f = byKey.get(k);
      return {
        field_key: k, label: FIELD_LABEL[k] ?? k, value: f?.value ?? null, data_status: f?.data_status ?? null,
        statement_kind: f?.statement_kind ?? null, extracted_by_kind: f?.extracted_by_kind ?? null, locator: f?.locator ?? null,
        verified_by: f?.verified_by ?? null, verified_at: iso(f?.verified_at),
      };
    }),
    outcomes: outcomes.map((o) => {
      const row = rowOf(o);
      return {
        outcome_id: Number(o.outcome_id), name: row.name, comparison: row.comparison, population: row.population, timepoint: row.timepoint,
        estimate: formatEstimate(row), data_status: o.data_status, extracted_by_kind: o.extracted_by_kind, locator: o.locator,
        verified_by: o.verified_by, verified_at: iso(o.verified_at),
      };
    }),
  };
}

export function formatValue(v: unknown): string {
  if (v == null) return '—';
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.map(formatValue).join('／');
  if (typeof v === 'object' && 'label_ja' in v) {
    const d = v as DesignValue;
    return `${d.label_ja}（${d.code}・${d.basis}）`;
  }
  return canonicalJson(v);
}

export function formatLocator(l: Locator | null): string {
  if (!l) return '（根拠位置なし）';
  const { source_url, section, ...rest } = l as { source_url?: unknown; section?: unknown } & Locator;
  const parts = [section, Object.keys(rest).length ? canonicalJson(rest) : null, source_url].filter((x) => x != null && x !== '');
  return parts.map(String).join(' — ');
}

const KIND_LABEL: Record<string, string> = { ai: 'AI抽出', rule: '規則', human: '人が入力' };

function stateOf(x: { data_status: DataStatus | null; verified_by: string | null; verified_at: string | null }): string {
  if (!x.data_status) return '未抽出';
  const s = DATA_STATUS_LABEL[x.data_status];
  return x.verified_by ? `照合済み：${s}（${x.verified_by}、${x.verified_at?.slice(0, 10)}）` : s;
}

/** 端末で読む照合用の一覧（原文と見比べるための作業表） */
export function formatSheet(s: VerificationSheet): string {
  const L: string[] = [];
  L.push(`${s.evidence_id}  ${s.title_original}`);
  L.push(`  ${[s.journal, s.pub_date].filter(Boolean).join(' / ')}`);
  for (const i of s.identifiers) L.push(`  ${i.type.toUpperCase()} ${i.value}${i.url ? `  ${i.url}` : ''}`);
  if (s.summary) {
    L.push(`  要約 ${s.summary.asset_id}：${EDITORIAL_LABEL[s.summary.editorial_status]}${s.summary.hold_reason ? `（保留：${s.summary.hold_reason}）` : ''}`);
  }
  for (const n of s.notices) L.push(`  通知 #${n.integrity_id} ${n.kind} [${n.status}] ${n.detail ?? ''}`);
  const done = s.fields.filter((f) => f.verified_by).length;
  L.push('', `■ 構造化項目（照合済み ${done} / ${s.fields.filter((f) => f.data_status).length}、全${s.fields.length}項目）`);
  for (const f of s.fields) {
    L.push(`- ${f.field_key}（${f.label}）  ${stateOf(f)}${f.extracted_by_kind ? `・${KIND_LABEL[f.extracted_by_kind] ?? f.extracted_by_kind}` : ''}${f.statement_kind === 'interpretation' ? '・解釈' : ''}`);
    if (f.data_status) {
      L.push(`    値：${formatValue(f.value)}`);
      L.push(`    根拠：${formatLocator(f.locator)}`);
    }
  }
  const odone = s.outcomes.filter((o) => o.verified_by).length;
  L.push('', `■ 結果（照合済み ${odone} / ${s.outcomes.length}）`);
  if (!s.outcomes.length) L.push('  （なし）');
  for (const o of s.outcomes) {
    L.push(`- #${o.outcome_id} ${o.name}  ${stateOf(o)}${o.extracted_by_kind ? `・${KIND_LABEL[o.extracted_by_kind] ?? o.extracted_by_kind}` : ''}`);
    const ctx = [o.comparison, o.population, o.timepoint].filter(Boolean).join('／');
    if (ctx) L.push(`    比較・集団・時点：${ctx}`);
    L.push(`    推定値：${o.estimate ?? '（記載なし）'}`);
    L.push(`    根拠：${formatLocator(o.locator)}`);
  }
  return L.join('\n');
}

export interface ProgressRow {
  evidence_id: string;
  title: string;
  fields: number;
  fields_verified: number;
  outcomes: number;
  outcomes_verified: number;
  open_notices: number;
  summary_status: EditorialStatus | null;
}

/** 研究ごとの照合の進み具合 */
export async function verificationProgress(db: Db): Promise<ProgressRow[]> {
  const r = await db.query(`
    SELECT r.evidence_id, r.title_original AS title,
      (SELECT count(*) FROM study_fields f WHERE f.evidence_id = r.evidence_id)::int AS fields,
      (SELECT count(*) FROM study_fields f WHERE f.evidence_id = r.evidence_id AND f.verified_by IS NOT NULL)::int AS fields_verified,
      (SELECT count(*) FROM outcomes o WHERE o.evidence_id = r.evidence_id)::int AS outcomes,
      (SELECT count(*) FROM outcomes o WHERE o.evidence_id = r.evidence_id AND o.verified_by IS NOT NULL)::int AS outcomes_verified,
      (SELECT count(*) FROM integrity_events i WHERE i.evidence_id = r.evidence_id
         AND i.kind IN ('correction','retraction','expression_of_concern') AND i.status IN ('candidate','confirmed'))::int AS open_notices,
      (SELECT a.editorial_status FROM editorial_assets a WHERE a.asset_kind='evidence_summary' AND a.primary_evidence_id = r.evidence_id ORDER BY a.asset_id LIMIT 1) AS summary_status
    FROM records r ORDER BY r.evidence_id`);
  return r.rows as ProgressRow[];
}

/** 端末での表示幅（全角を2とする簡易計算）に合わせて右を埋める */
export function padDisplay(s: string, width: number): string {
  const w = [...s].reduce((n, c) => n + (/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/.test(c) ? 2 : 1), 0);
  return s + ' '.repeat(Math.max(0, width - w));
}

export function formatProgress(rows: ProgressRow[]): string {
  const cols = (c: string[]) => [padDisplay(c[0]!, 11), padDisplay(c[1]!, 14), padDisplay(c[2]!, 14), padDisplay(c[3]!, 13), padDisplay(c[4]!, 20), c[5]].join(' ');
  const L = [cols(['研究ID', '項目 照合/全', '結果 照合/全', '未裁定の通知', '要約の状態', '題名'])];
  for (const p of rows) {
    const title = p.title.length > 48 ? `${p.title.slice(0, 47)}…` : p.title;
    L.push(cols([
      p.evidence_id,
      `${p.fields_verified}/${p.fields}`,
      `${p.outcomes_verified}/${p.outcomes}`,
      p.open_notices ? `${p.open_notices}件` : '—',
      p.summary_status ? EDITORIAL_LABEL[p.summary_status] : '—',
      title,
    ]));
  }
  const sum = (k: 'fields' | 'fields_verified' | 'outcomes' | 'outcomes_verified') => rows.reduce((n, p) => n + p[k], 0);
  L.push('', `合計：項目 ${sum('fields_verified')}/${sum('fields')} 照合済み、結果 ${sum('outcomes_verified')}/${sum('outcomes')} 照合済み（${rows.length}研究）`);
  return L.join('\n');
}
