/**
 * テーマの研究を並べる比較表（docs/design/site-definition.md §3、home-ia-20261203.md §7 の 5）。
 * 表に出すのは、スナップショットにある値だけ。public のスナップショットには人が原文と照合した項目・数値しか入らない。
 * 試作版では未照合の値も入るため、行ごとに照合済みかを持ち、画面で「未照合」と示す。
 * 値の換算・研究どうしの優劣の判断はしない（対象・比較・時点が研究ごとに違うため）。
 */
import type { EvidenceView, FieldView } from '../../pipeline/snapshot-types';
import { formatEstimate } from './labels';

export interface CompareCell { text: string; verified: boolean }
export interface CompareRow {
  e: EvidenceView;
  n: CompareCell | null;
  followup: CompareCell | null;
  /** 主な結果：推定値のある最初の結果（照合済みを先に）。more はほかの結果の数 */
  result: (CompareCell & { name: string; more: number }) | null;
}

/** 項目の値を一行の文字列にする（研究の詳細ページと同じ規則） */
export function fieldText(f: FieldView | undefined): string | null {
  if (!f || f.value == null) return null;
  const v = f.value as unknown;
  if (Array.isArray(v)) return v.map(String).join('／') || null;
  if (typeof v === 'object' && v) {
    if ('label_ja' in v) return String((v as { label_ja: string }).label_ja);
    if ('text' in v) return String((v as { text: string }).text);
  }
  const s = String(v).trim();
  return s || null;
}

const cell = (f: FieldView | undefined): CompareCell | null => {
  const text = fieldText(f);
  return text ? { text, verified: f!.human_verified } : null;
};

function mainResult(e: EvidenceView): CompareRow['result'] {
  const withValue = e.outcomes.filter((o) => o.value != null);
  const o = withValue.find((x) => x.human_verified) ?? withValue[0];
  if (!o) return null;
  return { name: o.name, text: formatEstimate(o)!, verified: o.human_verified, more: e.outcomes.length - 1 };
}

/**
 * 比較表の行。並べられる値（対象者数・追跡期間・推定値のある結果）が一つもない研究は入れない。
 * 2件未満なら比べる意味がないため、行を返さない（表を出さない）。並びは渡された順（新しい順）を保ち、上限で切る。
 */
export function compareRows(list: EvidenceView[], limit = 12): { rows: CompareRow[]; total: number } {
  const all = list
    .map((e) => ({ e, n: cell(e.fields['sample_size']), followup: cell(e.fields['followup']), result: mainResult(e) }))
    .filter((r) => r.n || r.followup || r.result);
  if (all.length < 2) return { rows: [], total: all.length };
  return { rows: all.slice(0, limit), total: all.length };
}
