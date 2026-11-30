/**
 * 照合の進み具合と、研究ごとの照合用の一覧（読み取り専用）。
 *
 * 照合・訂正・取り消し・結果の追加は監修作業台（npm run review:serve、pipeline/review/actions.ts）で行い、
 * 記録は verification_events に一本化する（ADR-0011）。この CLI は DB を変更しない。
 * DB 側の強制（照合は有効な人だけ・記載ありには原文中の位置・照合後に内容が変わると失効）は移行 20261130000100。
 */
import type { Db } from './db.ts';
import { canonicalJson } from './hash.ts';
import type { DesignValue } from './design.ts';
import { identifierUrl, type IdType } from './ids.ts';
import { formatEstimate, FIELD_LABEL, DATA_STATUS_LABEL, EDITORIAL_LABEL } from '../src/lib/labels.ts';
import type { DataStatus, EditorialStatus } from './types.ts';

export const FIELD_KEYS = [
  'study_design', 'question', 'population', 'intervention', 'comparison', 'setting',
  'country_of_study', 'sample_size', 'age_distribution', 'frailty', 'adl_function', 'cognition',
  'comorbidity', 'followup', 'limitations', 'applicability_older_adults', 'academic_significance', 'funding_coi',
] as const;
export type FieldKey = (typeof FIELD_KEYS)[number];

type Locator = Record<string, unknown>;

export class VerificationError extends Error {}

function fail(msg: string): never {
  throw new VerificationError(msg);
}

type Measure = 'RR' | 'OR' | 'HR' | 'RD' | 'MD' | 'SMD' | 'IRR' | 'NNT' | 'proportion' | 'other';
type CiSided = 'two_sided' | 'lower_one_sided' | 'upper_one_sided';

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

// ------------------------------------------------------------------
// 照合用の一覧・進み具合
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
