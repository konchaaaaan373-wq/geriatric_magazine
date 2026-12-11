/**
 * 研究要約の「30秒サマリー」（現場への一言）の値の読み方（docs/data-spec.md §5）。
 * 画面（src/lib/evidence-brief.ts）と公開ゲートの検査（pipeline/published-snapshot.ts）で同じ読み方を使う。
 */

/** 現場への一言の行数の上限（2〜3行の枠）。超えたものは表示で切らず、公開ゲートで止める（承認した文の一部だけを見せない） */
export const BRIEF_MAX_LINES = 3;

/** 文字列、または文字列の配列を、前後の空白を除いた空でない行の配列にする（それ以外の値は無視する） */
export const briefStrings = (v: unknown): string[] =>
  (typeof v === 'string' ? [v] : Array.isArray(v) ? v : []).filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean);

/** 現場への一言の行（要約の版の extra.bottom_line） */
export const briefLines = (extra: Record<string, unknown> | null | undefined): string[] => briefStrings(extra?.['bottom_line']);
