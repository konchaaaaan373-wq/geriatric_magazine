/**
 * スナップショットと目録から、トップ・ヘッダー・横断検索が使う値を作る（src/lib/home.ts の純粋な関数に渡す）。
 */
import { REFERENCE_CLUSTERS } from '../../pipeline/reference/catalog';
import { articleList, evidenceList, isPreview, topicList } from './data';
import { clusterPages } from './reference';
import { buildSiteIndex, type RefPageEntry } from './home';
import { countSiteItems, isSearchable } from './site-search';
import { editorialFallbacks } from './editorial';
import { editorialSiteItem } from './editorial-text';

/** 目録のすべてのページ（表示できる版があれば asset 付き） */
export const referenceEntries = (): RefPageEntry[] =>
  REFERENCE_CLUSTERS.flatMap((cluster) => clusterPages(cluster).map((p) => ({ cluster, ...p })));

export function searchCounts() {
  return countSiteItems(siteIndex(), evidenceList().length);
}

/** 検索欄・検索への導線を出すか（公開中のページが1件もないあいだは出さない） */
export const siteSearchable = (): boolean => isSearchable(searchCounts());

export const siteIndex = () => [
  ...buildSiteIndex({ reference: referenceEntries(), articles: articleList(), topics: topicList(), clusters: REFERENCE_CLUSTERS, preview: isPreview }),
  ...editorialFallbacks().map(editorialSiteItem),
];
