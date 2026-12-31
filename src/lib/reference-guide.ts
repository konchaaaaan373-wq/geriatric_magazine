import type { EditorialPage, EditorialSource } from '../../pipeline/editorial-publication';
import type { ConceptCitation } from '../../pipeline/concept/content';
import type { AnyToolRule } from '../../pipeline/tools/publication';
import { barthelGuide } from './guides/barthel';
import { cfsGuide } from './guides/cfs';
import { ewgsop2Guide } from './guides/ewgsop2';
import { friedGuide } from './guides/fried';
import { glimGuide } from './guides/glim';
import { jchsGuide } from './guides/jchs';
import { kclGuide } from './guides/kcl';
import { mnaGuide } from './guides/mna';
import { HELD_GUIDES } from './held-pages';

// 基準のページの早見表と案内（J-CHS 2020・GLIM・CFS）。AWGS 2025 は値の表があるので threshold-guide.ts。
// 承認済みのデータがある値は、そこから作る（ここに書き写さない）。新しく書く文には、確かめた出典と位置を必ず付ける。

/** 早見表と補足（医学監修前）を加えた日。 */
export const GUIDE_ADDED = '2026-12-31';

/** text の **〜** は強調。引用のない行は、このサイトの扱いや読み方の説明に限る。 */
export interface GuideLine { text: string; citations?: ConceptCitation[] }
export interface GuideExample { topic: string; input: string; rows: { label: string; value: string; state: string }[]; result: string; note: string; citations?: ConceptCitation[] }
export interface GuideTable { id: string; caption: string; columns: string[]; rows: { label: string; cells: GuideLine[][] }[] }
export interface GuideBlock { label: string; lines: GuideLine[]; link?: { href: string; label: string } }
export interface GuideSection { id: string; title: string; blocks: GuideBlock[] }
export interface ReferenceGuide {
  title: string; description: string;
  /** 冒頭の結論（1〜2文）。 */
  conclusion: GuideLine;
  /** 表を包む要素の id（初版からあるアンカーを残すとき）。 */
  anchor?: string;
  heading?: string | undefined;
  jumps: { href: string; label: string }[];
  tables: GuideTable[];
  notes: GuideLine[];
  caution: string;
  /** 早見表の直後に置く外部の公式ページ。 */
  links?: { href: string; label: string }[];
  cases: { title?: string; intro: string; examples: GuideExample[] };
  /** 初版の導入文の前に置く見出し。 */
  aboutTitle: string;
  sections: GuideSection[];
  /** 初版・改訂の本文の見出しに付ける id。 */
  headingIds: Record<string, string>;
  toc: { href: string; label: string }[];
  next: string[];
  sources: EditorialSource[];
}
export interface GuideInput { page: EditorialPage; rule: AnyToolRule | undefined; find: (slug: string) => EditorialPage | undefined; held?: boolean }

const GUIDES: Record<string, (input: GuideInput) => ReferenceGuide> = {
  'barthel-index': barthelGuide,
  'clinical-frailty-scale': cfsGuide,
  'fried-phenotype': friedGuide,
  'frailty-j-chs-2020': jchsGuide,
  'glim-diagnosis': glimGuide,
  'kihon-checklist': kclGuide,
  'mna-sf-scope': mnaGuide,
  'sarcopenia-ewgsop2': ewgsop2Guide,
};
/** 公開を保留している補足は、held（確認用のビルド）を渡したときだけ返す。 */
export const referenceGuide = (input: GuideInput): ReferenceGuide | undefined =>
  HELD_GUIDES.has(input.page.article.slug) && !input.held ? undefined : GUIDES[input.page.article.slug]?.(input);

/** ページに出る順の、引用のある行（出典の番号を振るため）。 */
export const guideLines = (g: ReferenceGuide): { citations: ConceptCitation[] }[] => [
  g.conclusion, ...g.tables.flatMap((t) => t.rows.flatMap((r) => r.cells.flat())), ...g.notes, ...g.cases.examples,
].map((l) => ({ citations: l.citations ?? [] }));
export const guideSectionLines = (g: ReferenceGuide): { citations: ConceptCitation[] }[] =>
  g.sections.flatMap((s) => s.blocks.flatMap((b) => b.lines)).map((l) => ({ citations: l.citations ?? [] }));

/** 文を、強調とそれ以外に分ける。 */
export const emphasis = (text: string): { text: string; strong: boolean }[] =>
  text.split('**').map((t, i) => ({ text: t, strong: i % 2 === 1 })).filter((t) => t.text !== '');
