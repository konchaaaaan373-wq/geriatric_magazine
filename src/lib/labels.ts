import type { DataStatus, EditorialStatus } from '../../pipeline/types.ts';
import type { PartialDate } from '../../pipeline/dates.ts';
export { formatPartialDateJa } from '../../pipeline/dates.ts';

export const EDITORIAL_LABEL: Record<EditorialStatus, string> = {
  candidate: '候補',
  excluded: '除外',
  draft: '下書き（未監修）',
  in_review: 'レビュー中（未監修）',
  changes_requested: '差戻し',
  approved: '承認済み・未公開',
  published: '公開中（人の承認済み）',
  needs_recheck: '要再確認',
  archived: '保管',
};

export function editorialTone(s: EditorialStatus): 'draft' | 'ok' | 'warn' | 'neutral' {
  if (s === 'published' || s === 'approved') return 'ok';
  if (s === 'needs_recheck' || s === 'changes_requested') return 'warn';
  if (s === 'draft' || s === 'in_review' || s === 'candidate') return 'draft';
  return 'neutral';
}

export const DATA_STATUS_LABEL: Record<DataStatus, string> = {
  reported: '原文に記載',
  not_reported: '原文に記載なし',
  not_applicable: '該当なし',
  not_verified: '未照合',
  not_accessible: '原文を確認できない',
};

/** 照合の状態。照合済みでも「記載なし」「該当なし」などはその旨を残す（値がないことを照合した、と分かるように） */
export function verifiedLabel(x: { human_verified: boolean; data_status: DataStatus }): string {
  if (!x.human_verified) return DATA_STATUS_LABEL[x.data_status];
  return x.data_status === 'reported' ? '人が原文と照合済み' : `${DATA_STATUS_LABEL[x.data_status]}（人が原文と照合済み）`;
}

export const FIELD_LABEL: Record<string, string> = {
  study_design: '研究デザイン',
  question: '検証した問い',
  population: '対象集団',
  intervention: '介入・曝露',
  comparison: '比較対照',
  setting: '場面・環境',
  country_of_study: '研究実施国',
  sample_size: '対象者数',
  age_distribution: '年齢分布',
  frailty: 'フレイルの扱い',
  adl_function: '生活機能（ADL/IADL）',
  cognition: '認知機能',
  comorbidity: '併存疾患・多剤併用',
  followup: '追跡期間',
  limitations: '限界',
  applicability_older_adults: '高齢者への適用可能性',
  academic_significance: '学術的意義',
  funding_coi: '資金・利益相反',
};

export const LANG_LABEL: Record<string, string> = { en: '英語', ja: '日本語', zh: '中国語', de: 'ドイツ語', fr: 'フランス語', es: 'スペイン語' };

export const TRANSLATION_LABEL = {
  ai_draft: '訳題はAI下書き（未確認）',
  human_draft: '訳題は編集部下書き（未確認）',
  verified: '訳題は確認済み',
  official: '公式の日本語題',
} as const;

export function pubYear(d: PartialDate | null): string {
  return d ? d.iso.slice(0, 4) : '';
}

export interface IntervalLike {
  ci_low: number | null;
  ci_high: number | null;
  ci_level: number;
  ci_sided: 'two_sided' | 'lower_one_sided' | 'upper_one_sided';
  ci_lower_unbounded: boolean;
  ci_upper_unbounded: boolean;
}

/** 0.975 → "97.5"。丸めて別の水準（98%）に見せない。 */
export function formatCiLevel(level: number): string {
  return String(Number((level * 100).toFixed(6)));
}

/** 信頼区間："95%CI 0.70〜0.96" / "97.5%片側CI 0.92〜∞"。区間がなければ null。 */
export function formatInterval(o: IntervalLike): string | null {
  const lo = o.ci_lower_unbounded ? '−∞' : o.ci_low;
  const hi = o.ci_upper_unbounded ? '∞' : o.ci_high;
  if (lo == null || hi == null) return null;
  const side = o.ci_sided === 'two_sided' ? '' : '片側';
  return `${formatCiLevel(o.ci_level)}%${side}CI ${lo}〜${hi}`;
}

/** 効果量の表示："HR 0.82（95%CI 0.70〜0.96）"。値がなければ null。 */
export function formatEstimate(o: IntervalLike & { measure: string | null; value: number | null; unit: string | null }): string | null {
  if (o.value == null) return null;
  const m = o.measure && o.measure !== 'other' ? `${o.measure} ` : '';
  const u = o.unit ? ` ${o.unit}` : '';
  const ci = formatInterval(o);
  return `${m}${o.value}${u}${ci ? `（${ci}）` : '（信頼区間の記載なし）'}`;
}

/** ISO 日時 → 「2026年11月28日」（日本時間） */
export function formatUpdated(iso: string): string {
  const d = new Date(iso);
  return new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: 'long', day: 'numeric' }).format(d);
}

// ------------------------------------------------------------------
// 基本概念（ADR-0012）
// ------------------------------------------------------------------
export const CRITERION_ROLE_LABEL: Record<string, string> = {
  definition: '定義', case_finding: '症例発見', diagnostic_component: '診断の構成要素', severity: '重症度', assessment: '評価尺度', outcome: 'アウトカム',
};
export const SEX_LABEL: Record<string, string> = { male: '男性', female: '女性', all: '共通', as_reported: '原典の区分' };
export const TAXONOMY_LABEL: Record<string, string> = { concept: '概念', syndrome: '老年症候群', assessment: '評価法', diagnostic_criteria: '診断基準' };
export const CHECK_SCOPE_LABEL: Record<string, string> = {
  primary: '取込時に AI が原典の指定箇所を確認', official_summary: '取込時は公式解説のみ（原典の表は未確認）', not_accessible: '取込時に原典の数値を確認できず',
};

/** 基準の境界："≤ 12.5 kg"。欠けた部分は「未確認」と明示し、推測で補わない */
export function thresholdText(c: { threshold_kind: 'numeric' | 'categorical'; comparator: string | null; value: number | null; unit: string | null }): string {
  if (c.threshold_kind === 'categorical') return '区分（数値の境界なし）';
  const cmp = c.comparator === '<=' ? '≤' : c.comparator === '>=' ? '≥' : c.comparator;
  return `${cmp ?? '不等号未確認'} ${c.value ?? '値未確認'}${c.unit ? ` ${c.unit}` : '（単位未確認）'}`;
}
