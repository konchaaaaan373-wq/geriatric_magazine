/**
 * スナップショットと目録から、トップ・ヘッダー・横断検索が使う値を作る（src/lib/home.ts の純粋な関数に渡す）。
 */
import { REFERENCE_CLUSTERS } from '../../pipeline/reference/catalog';
import { articleList, evidenceList, isPreview, topicList } from './data';
import { clusterPages } from './reference';
import { buildSiteIndex, type RefPageEntry } from './home';
import { countSiteItems, isSearchable } from './site-search';
import { editorialFallbacks, scaleIndexPath } from './editorial';
import { DRAFT_LABEL, heldWords, isDraftPage } from './held-pages';
import { SCALES, SCALE_INDEX_TITLE, scaleForSlug } from './scale-index';
import { measureTools } from './measure-tools';
import { toolPages } from './tool-pages';
import { EDITORIAL_LABEL } from '../../pipeline/editorial-publication';
import { TOOL_LABEL } from '../../pipeline/tools/publication';

/** 目録のすべてのページ（表示できる版があれば asset 付き） */
export const referenceEntries = (): RefPageEntry[] =>
  REFERENCE_CLUSTERS.flatMap((cluster) => clusterPages(cluster).map((p) => ({ cluster, ...p })));

export function searchCounts() {
  return countSiteItems(siteIndex(), evidenceList().length);
}

/** 検索欄・検索への導線を出すか（公開中のページが1件もないあいだは出さない） */
export const siteSearchable = (): boolean => isSearchable(searchCounts());

const scaleWords = (slug: string): string[] => {
  const s = scaleIndexPath ? scaleForSlug(slug) : undefined;
  return s ? [s.abbr, s.name, s.question] : [];
};
export const siteIndex = () => [
  ...buildSiteIndex({ reference: referenceEntries(), articles: articleList(), topics: topicList(), preview: isPreview }),
  ...editorialFallbacks().map(({ article, path }) => ({
    k: article.reference_id ? 'reference' as const : 'professional' as const,
    h: path,
    t: article.title,
    m: `${article.theme_ja} · ${isDraftPage(article.slug) ? DRAFT_LABEL : EDITORIAL_LABEL}`,
    // 確認用のビルドでは、略称と、その尺度で確かめることからも引けるようにする
    x: [article.theme_ja, article.kind, ...scaleWords(article.slug), ...heldWords(article.slug)].join(' '),
  })),
  // 計算ツールは、確認用のビルドでだけ検索に出す
  ...(scaleIndexPath ? toolPages().map((t) => ({ k: 'reference' as const, h: t.path, t: t.name, m: `計算ツール · ${TOOL_LABEL}`, x: `計算 判定 ツール ${t.reference.article.theme_ja}` })) : []),
  ...measureTools().map((t) => ({ k: 'reference' as const, h: t.path, t: t.name, m: `計算ツール · ${TOOL_LABEL}`, x: `計算 ツール ${t.theme} ${t.words}` })),
  ...(scaleIndexPath ? [{ k: 'reference' as const, h: scaleIndexPath, t: SCALE_INDEX_TITLE, m: `一覧 · ${DRAFT_LABEL}`, x: SCALES.map((s) => `${s.abbr} ${s.name}`).join(' ') }] : []),
];
