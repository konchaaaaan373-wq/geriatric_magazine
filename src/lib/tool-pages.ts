import { channel } from './data';
import { editorialForPath, editorialSource } from './editorial';
import { JCHS_TOOL, approvalFor, loadToolRelease, ruleFromFlow, type ToolRule } from '../../pipeline/tools/publication';
import type { EditorialPage, EditorialSource } from '../../pipeline/editorial-publication';

// サイトに出す計算ツール（ADR-0020）。公開版に出すのは、いまの決まりの指紋で公開の指示が出ているものだけ。
// TOOLS_PREVIEW=true は手元で画面を確かめるためのビルド（公開前の確認用の帯を出し、検索エンジンに載せない。配信には使わない）。

export const toolsPreview = process.env['TOOLS_PREVIEW'] === 'true';

export interface ToolPage {
  id: string; path: string; name: string; summary: string;
  rule: ToolRule;
  /** もとの基準ページ（項目・区分・出典はここから）。 */
  reference: EditorialPage;
  sources: EditorialSource[];
  /** 公開の指示の日付。確認用のビルドで、まだ指示がないときは null。 */
  approvedOn: string | null;
}

function jchsPage(): ToolPage | null {
  const reference = editorialForPath(JCHS_TOOL.referencePath);
  if (!reference?.article.flow) return null;
  const rule = ruleFromFlow(JCHS_TOOL.id, JCHS_TOOL.logic, reference.article);
  const approval = approvalFor(loadToolRelease(), rule);
  if (!approval && !toolsPreview) return null;
  const ids: string[] = [];
  for (const c of [...rule.items.flatMap((i) => i.lines.flatMap((l) => l.citations)), ...rule.results.flatMap((r) => r.citations)]) if (!ids.includes(c.source_id)) ids.push(c.source_id);
  return {
    id: JCHS_TOOL.id, path: JCHS_TOOL.path, name: 'J-CHS 2020 フレイル判定', summary: '5項目の該当数から区分を判定',
    rule, reference, sources: ids.map((id) => editorialSource(id)!), approvedOn: approval?.approved_on ?? null,
  };
}

/** このビルドに出すツールのページ（試作版チャネルには基準ページのデータがないため、出ない）。 */
export const toolPages = (): ToolPage[] => (channel === 'public' ? [jchsPage()].filter((p): p is ToolPage => p !== null) : []);
export const toolPageForPath = (path: string): ToolPage | undefined => toolPages().find((p) => p.path === path);
/** 基準ページから、その基準の計算ツールへ（あれば）。 */
export const toolForReference = (referencePath: string): ToolPage | undefined => toolPages().find((p) => p.reference.path === referencePath);
