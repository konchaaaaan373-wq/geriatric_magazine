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

/** 効果量の表示："HR 0.82（95%CI 0.70〜0.96）"。値がなければ null。 */
export function formatEstimate(o: { measure: string | null; value: number | null; ci_low: number | null; ci_high: number | null; ci_level: number; unit: string | null }): string | null {
  if (o.value == null) return null;
  const m = o.measure && o.measure !== 'other' ? `${o.measure} ` : '';
  const u = o.unit ? ` ${o.unit}` : '';
  const ci = o.ci_low != null && o.ci_high != null ? `（${Math.round(o.ci_level * 100)}%CI ${o.ci_low}〜${o.ci_high}）` : '（信頼区間の記載なし）';
  return `${m}${o.value}${u}${ci}`;
}

/** ISO 日時 → 「2026年11月28日」（日本時間） */
export function formatUpdated(iso: string): string {
  const d = new Date(iso);
  return new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: 'long', day: 'numeric' }).format(d);
}
