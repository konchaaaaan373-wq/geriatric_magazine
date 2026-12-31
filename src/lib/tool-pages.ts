import { channel } from './data';
import { editorialForPath, editorialSource } from './editorial';
import { TOOL_DEFS, approvalFor, loadToolRelease, ruleForTool, type AnyToolRule, type ToolDef } from '../../pipeline/tools/publication';
import type { EditorialPage, EditorialSource } from '../../pipeline/editorial-publication';

// サイトに出す計算ツール（ADR-0020）。公開版に出すのは、いまの決まりの指紋で公開の指示が出ているものだけ。
// TOOLS_PREVIEW=true は手元で画面を確かめるためのビルド（公開前の確認用の帯を出し、検索エンジンに載せない。配信には使わない）。

export const toolsPreview = process.env['TOOLS_PREVIEW'] === 'true';

export interface ToolPage {
  id: string; path: string; name: string; summary: string;
  rule: AnyToolRule;
  /** もとの基準ページ（項目・区分・基準値・出典はここから）。 */
  reference: EditorialPage;
  sources: EditorialSource[];
  /** 公開の指示の日付。確認用のビルドで、まだ指示がないときは null。 */
  approvedOn: string | null;
}

/** 決まりに使った出典（出てきた順、重複なし）。 */
function citedIds(rule: AnyToolRule): string[] {
  const all = rule.kind === 'count'
    ? [...rule.items.flatMap((i) => i.lines.flatMap((l) => l.citations)), ...rule.results.flatMap((r) => r.citations)]
    : [...rule.citations, ...rule.formula.citations];
  return [...new Set(all.map((c) => c.source_id))];
}

function pageFor(def: ToolDef, release = loadToolRelease()): ToolPage | null {
  const reference = editorialForPath(def.referencePath);
  const rule = ruleForTool(def, reference);
  if (!reference || !rule) return null;
  const approval = approvalFor(release, rule);
  if (!approval && !toolsPreview) return null;
  return {
    id: def.id, path: def.path, name: def.name, summary: def.summary,
    rule, reference, sources: citedIds(rule).map((id) => editorialSource(id)!), approvedOn: approval?.approved_on ?? null,
  };
}

/** このビルドに出すツールのページ（試作版チャネルには基準ページのデータがないため、出ない）。 */
export const toolPages = (): ToolPage[] => {
  if (channel !== 'public') return [];
  const release = loadToolRelease();
  return TOOL_DEFS.map((def) => pageFor(def, release)).filter((p): p is ToolPage => p !== null);
};
export const toolPageForPath = (path: string): ToolPage | undefined => toolPages().find((p) => p.path === path);
/** 基準ページから、その基準の計算ツールへ（あれば）。 */
export const toolForReference = (referencePath: string): ToolPage | undefined => toolPages().find((p) => p.reference.path === referencePath);
