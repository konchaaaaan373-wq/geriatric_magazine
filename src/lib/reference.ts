/**
 * Reference（基本概念・基準）のサイト側の組み立て（ADR-0013）。
 * 目録（pipeline/reference/catalog.ts）と、スナップショットの concept 資産を突き合わせる。
 * public のスナップショットには人の承認済み・公開中の版だけが入るため、ここで「ある」ページは公開してよいページ。
 */
import type { AssetView } from '../../pipeline/snapshot-types';
import type { ConceptContent } from '../../pipeline/concept/content';
import {
  REFERENCE_CLUSTERS, clusterForTopic, findPage, pagePath, pageForSet, criteriaSet,
  type CatalogPage, type CriteriaSet, type PageRef, type ReferenceCluster,
} from '../../pipeline/reference/catalog';
import type { ReferenceCriterion } from '../../pipeline/reference/types';
import { editionTimeline, type EditionTimeline } from '../../pipeline/reference/timeline';
import { conceptList, conceptSources, perspectiveList } from './data';
import { editorialForPath, topicEditorialPages } from './editorial';

export const conceptOf = (a: AssetView) => a.extra['concept'] as ConceptContent;

/** スナップショットにある（public なら公開中の）ページの資産 */
export function pageAsset(pageId: string): AssetView | undefined {
  return conceptList().find((c) => c.slug === pageId);
}

export interface ResolvedPage { ref: PageRef | null; asset: AssetView; path: string }

/** スナップショットにある概念ページすべてを URL に解決する。目録にない資産は /reference/{slug}/（目録への登録漏れはテストで検出） */
export function resolvedPages(): ResolvedPage[] {
  return conceptList().map((asset) => {
    const ref = findPage(asset.slug) ?? null;
    return { ref, asset, path: ref ? pagePath(ref) : `/reference/${asset.slug}/` };
  });
}

/** クラスタのページの一覧（目録の順）。asset は、このチャネルで表示できる版があるときだけ */
export function clusterPages(cluster: ReferenceCluster): { page: CatalogPage; path: string; asset: AssetView | undefined }[] {
  return cluster.pages.map((page) => ({ page, path: pagePath({ cluster, page }), asset: pageAsset(page.id) }));
}

/** このチャネルで読めるページか（版があるか、公開中の編集初版があるか） */
export const pageAvailable = (cluster: ReferenceCluster, page: CatalogPage): boolean =>
  !!pageAsset(page.id) || !!editorialForPath(pagePath({ cluster, page }));

/** 表示できるページが1つでもあるクラスタ */
export function clusterHasPages(cluster: ReferenceCluster): boolean {
  return cluster.pages.some((p) => pageAsset(p.id));
}

/** テーマで読める編集初版の数（基本概念・基準のページと、医療・介護職向けの解説） */
export function topicEditorialCounts(topicId: string): { reference: number; professional: number; total: number } {
  const reference = clusterForTopic(topicId).flatMap(clusterPages).filter((p) => !p.asset && editorialForPath(p.path)).length;
  const professional = topicEditorialPages(topicId).length;
  return { reference, professional, total: reference + professional };
}

export const activeClusters = () => REFERENCE_CLUSTERS.filter((c) => c.stage === 'active');
export const plannedClusters = () => REFERENCE_CLUSTERS.filter((c) => c.stage === 'planned');

/** 基準セットの基準行（その基準ページがこのチャネルにあるときだけ。ないときは null） */
export function criteriaRowsForSet(cluster: ReferenceCluster, setKey: string): { rows: ReferenceCriterion[]; asset: AssetView } | null {
  const page = pageForSet(cluster, setKey);
  const asset = page ? pageAsset(page.id) : undefined;
  if (!page || !asset) return null;
  const set = criteriaSet(cluster, setKey)!;
  // 基準ページの行のうち、この基準セットの版表記の行だけ（ほかの版の行を混ぜない）
  const rows = conceptOf(asset).criteria.filter((r) => set.edition_labels.includes(r.edition));
  return { rows, asset };
}

export function setLink(cluster: ReferenceCluster, set: CriteriaSet | null): { label: string; href: string | null; year: number } | null {
  if (!set) return null;
  const page = pageForSet(cluster, set.key);
  const available = page && pageAvailable(cluster, page);
  return { label: set.label, href: page && available ? pagePath({ cluster, page }) : null, year: set.year };
}

/** 出典の表示名（原典の書名と版） */
export function sourceLabel(key: string): string {
  const s = conceptSources().find((x) => x.source_key === key);
  return s ? `${s.title}（${s.edition}）` : key;
}

/** このクラスタの論説（論じる対象にクラスタのページ・基準セットが含まれるもの） */
export function perspectivesForCluster(cluster: ReferenceCluster): AssetView[] {
  const pageIds = new Set(cluster.pages.map((p) => p.id));
  const setKeys = new Set(cluster.criteria_sets.map((s) => s.key));
  return perspectiveList().filter((p) => {
    const subject = (p.extra['perspective'] as { subject?: { reference_pages?: string[]; criteria_sets?: string[] } } | undefined)?.subject;
    return (subject?.reference_pages ?? []).some((id) => pageIds.has(id)) || (subject?.criteria_sets ?? []).some((k) => setKeys.has(k));
  });
}

/** 論説が論じるページ（このチャネルにあるものだけリンク） */
export function perspectiveSubjects(p: AssetView): { label: string; href: string | null; cluster: string | null }[] {
  const subject = (p.extra['perspective'] as { subject?: { reference_pages?: string[] } } | undefined)?.subject;
  return (subject?.reference_pages ?? []).map((id) => {
    const ref = findPage(id);
    // cluster：挿絵リンクの図像（ThemeGlyph）を選ぶ領域ID。URL の形から推し量らない
    return { label: ref?.page.title ?? id, href: ref && pageAvailable(ref.cluster, ref.page) ? pagePath(ref) : null, cluster: ref?.cluster.id ?? null };
  });
}

export const figureUrl = (figureId: string) => `/figures/${figureId}.svg`;

/** 版の年表（目録の書誌情報だけ）。リンクはこのチャネルに基準ページがあるときだけ */
export function timelineFor(cluster: ReferenceCluster): EditionTimeline | null {
  return editionTimeline(cluster, (key) => setLink(cluster, criteriaSet(cluster, key) ?? null)?.href ?? null);
}
