import type { EditorialArticle } from '../../pipeline/editorial-publication';
import { emphasisParts, figureFor } from './editorial-figures';

// トップの「臨床で使えるツール」（図解・早見表・基準の比較・計算ツールへの入口）。
// 行き先は、このチャネルに公開されているページだけ（未公開・未実装のものは出さない）。
// 基準の値や判定条件はここに書かない：プレビューの語は、公開済みのページの図表から名前だけを取る。
// 計算・評価ツール（Issue #106・ADR-0020）は、公開の指示があるものを src/lib/tool-pages.ts から受け取り、目録の後ろに並べる。

export type ToolKind = 'figure' | 'checklist' | 'comparison' | 'calculator';
export interface ToolEntry { id: string; kind: ToolKind; name: string; summary: string; path: string }

/** 種類の名前（カードの先頭に図像とともに示す）。 */
export const TOOL_KIND_LABEL: Record<ToolKind, string> = { figure: '図解', checklist: '評価項目', comparison: '比較表', calculator: '計算ツール' };

/** 掲載の候補（並びは掲載の順）。GLIM・SPPB・4AT・CGA なども、ここに足す。 */
export const TOOL_CATALOG: readonly ToolEntry[] = [
  { id: 'awgs-2025', kind: 'figure', name: 'AWGS 2025', summary: 'サルコペニアの診断基準', path: '/reference/sarcopenia/awgs-2025/' },
  { id: 'j-chs-2020', kind: 'checklist', name: 'J-CHS 2020', summary: 'フレイルの評価項目と判定方法', path: '/reference/frailty/j-chs-2020/' },
  { id: 'awgs-editions', kind: 'comparison', name: 'AWGSの新旧基準比較', summary: '2014・2019・2025年版', path: '/reference/sarcopenia/awgs-2025-2019-2014/' },
];

/** トップに並べる数の上限（増えたら専用の一覧ページへ送る）。 */
export const HOME_TOOL_LIMIT = 4;

/**
 * 並べる順の優先度（小さいほど先）。入力して使う計算ツールを先に、読む図解・評価項目・比較表をその後に置く（2026-12-18 本人の指示）。
 * 同じ優先度の中は、目録（TOOL_CATALOG）と計算ツールの公開の順のまま。画面の幅で並びを変えない（見た目・キーボード・読み上げの順を同じにする）。
 */
export const TOOL_KIND_PRIORITY: Record<ToolKind, number> = { calculator: 0, figure: 1, checklist: 1, comparison: 1 };

/** 種類の優先度の順に並べる（同じ優先度の中は元の順）。 */
export const orderTools = <T extends { kind: ToolKind }>(tools: readonly T[]): T[] =>
  tools.map((t, i) => ({ t, i })).sort((a, b) => TOOL_KIND_PRIORITY[a.t.kind] - TOOL_KIND_PRIORITY[b.t.kind] || a.i - b.i).map(({ t }) => t);

/** 公開されているページのあるものだけを、優先度の順に上限まで。 */
export function homeTools(isPublished: (path: string) => boolean, catalog: readonly ToolEntry[] = TOOL_CATALOG, limit = HOME_TOOL_LIMIT): ToolEntry[] {
  return orderTools(catalog.filter((t) => isPublished(t.path))).slice(0, limit);
}

/** 計算ツールが一つも公開されていないか（「準備中」の1行を出すかどうか）。 */
export const calculatorsPending = (isPublished: (path: string) => boolean, catalog: readonly ToolEntry[] = TOOL_CATALOG): boolean =>
  !catalog.some((t) => t.kind === 'calculator' && isPublished(t.path));

export type PreviewText = { text: string; strong: boolean }[];
/** カードの中の小さなプレビュー。items：項目の名前を並べ、その下に結果の名前。rows：見出しと内容の小さな表。 */
export type ToolPreview =
  | { kind: 'items'; items: string[]; note: string | null; outcomes: string[] }
  | { kind: 'rows'; rows: { header: string; cells: PreviewText[] }[] };

const PREVIEW_ROWS = 3;

/**
 * 公開済みの解説から、カードのプレビューを作る（図表と同じデータ。基準値の行は使わず、項目・区分の名前だけ）。
 * 図表が出ないページ（本文が改訂されて図表を止めているときを含む）は null：プレビューなしのカードになる。
 */
export function toolPreview(article: EditorialArticle): ToolPreview | null {
  if (article.flow) {
    return { kind: 'items', items: article.flow.items.map((i) => i.label), note: null, outcomes: article.flow.results.map((r) => r.label) };
  }
  const figure = figureFor(article);
  if (!figure) return null;
  if (figure.kind === 'criteria') {
    const d = figure.criteria.decision;
    return { kind: 'items', items: figure.criteria.groups.map((g) => g.label), note: d?.condition ?? null, outcomes: d ? [d.result] : [] };
  }
  if (figure.kind === 'table') {
    const rows = figure.groups.flatMap((g) => g.rows).filter((r) => r.header).slice(0, PREVIEW_ROWS)
      .map((r) => ({ header: r.header!, cells: r.cells.map((c) => emphasisParts(c.text)) }));
    return rows.length > 0 ? { kind: 'rows', rows } : null;
  }
  return { kind: 'items', items: figure.steps.map((s) => s.heading), note: null, outcomes: [] };
}

/** 公開されている計算ツールのページを、カードの項目にする（目録の後ろに並べる）。 */
export const calculatorEntry = (page: { id: string; name: string; summary: string; path: string }): ToolEntry =>
  ({ id: `calc-${page.id}`, kind: 'calculator', name: page.name, summary: page.summary, path: page.path });
