/**
 * トップと横断検索の組み立て（docs/design/home-ia-20261203.md）。純粋な関数だけを置き、画面とビルド時の索引から使う。
 * 入力はスナップショット（public なら人の承認済み・公開中だけ）と目録。ここで「ある」ものは、そのチャネルで表示してよいもの。
 */
import type { AssetView, TopicView } from '../../pipeline/snapshot-types';
import { pageTypeLabel, type CatalogPage, type ReferenceCluster } from '../../pipeline/reference/catalog';
import { EDITORIAL_LABEL, editorialTone } from './labels';
import type { SiteItem } from './site-search';

export interface RefPageEntry { cluster: ReferenceCluster; page: CatalogPage; path: string; asset: AssetView | undefined }

/** 公開中（試作版では表示できる）の版の最新の公開日時。履歴がなければ版の更新日時 */
export const lastPublished = (a: AssetView): string => a.revisions?.at(-1)?.published_at ?? a.updated_at;

/**
 * トップに出す基本概念・基準（「主要な入口」）。表示できる版のあるページだけ。
 * 並び：優先度（目録で編集部が決めた制作・参照の重要度）→ 新しく公開・改訂された順 → 目録の順。
 * 領域が偏らないよう、まず各領域の最上位を1件ずつ取り、残りを同じ順で足す。
 */
export function pickFeaturedReference(entries: RefPageEntry[], limit = 6): (RefPageEntry & { asset: AssetView })[] {
  const avail = entries.filter((e): e is RefPageEntry & { asset: AssetView } => !!e.asset);
  const order = new Map(avail.map((e, i) => [e, i]));
  const sorted = [...avail].sort((a, b) => a.page.priority - b.page.priority
    || lastPublished(b.asset).localeCompare(lastPublished(a.asset))
    || order.get(a)! - order.get(b)!);
  const firstPerCluster = new Map<string, RefPageEntry & { asset: AssetView }>();
  for (const e of sorted) if (!firstPerCluster.has(e.cluster.id)) firstPerCluster.set(e.cluster.id, e);
  const lead = sorted.filter((e) => firstPerCluster.get(e.cluster.id) === e);
  const rest = sorted.filter((e) => firstPerCluster.get(e.cluster.id) !== e);
  return [...lead, ...rest].slice(0, limit);
}

export interface TopicRow {
  topic: TopicView;
  /** このテーマに対応する基本概念の領域（目録の topic_ids で結ぶ） */
  clusters: { id: string; name: string; href: string; published: number }[];
}

/**
 * テーマ（研究・記事・基準を束ねるハブ）ごとに、対応する基本概念の領域を並べた索引。
 * 領域は、目録の topic_ids のうちテーマ一覧に最初に現れるテーマへ1回だけ置く（同じ領域を二度並べない）。
 * どのテーマにも結べない制作中の領域は unmatched に返す（画面では「そのほかの領域」）。
 */
export function buildTopicIndex(topics: TopicView[], clusters: ReferenceCluster[], publishedCount: (c: ReferenceCluster) => number): { rows: TopicRow[]; unmatched: TopicRow['clusters'] } {
  const topicIds = new Set(topics.map((t) => t.topic_id));
  const rows: TopicRow[] = topics.map((topic) => ({ topic, clusters: [] }));
  const unmatched: TopicRow['clusters'] = [];
  for (const c of clusters) {
    const n = publishedCount(c);
    const entry = { id: c.id, name: c.name, href: n > 0 ? `/reference/${c.id}/` : `/reference/#${c.id}`, published: n };
    const home = c.topic_ids.find((t) => topicIds.has(t));
    if (home) rows.find((r) => r.topic.topic_id === home)!.clusters.push(entry);
    else unmatched.push(entry);
  }
  return { rows, unmatched };
}

/** 横断検索の索引（研究以外）。preview のときだけ編集状態を付ける */
export function buildSiteIndex(input: {
  reference: RefPageEntry[];
  articles: AssetView[];
  topics: TopicView[];
  clusters: ReferenceCluster[];
  preview: boolean;
}): SiteItem[] {
  const topicName = Object.fromEntries(input.topics.map((t) => [t.topic_id, t.name_ja]));
  const state = (a: AssetView) => (input.preview ? { st: { label: EDITORIAL_LABEL[a.editorial_status], tone: editorialTone(a.editorial_status) } } : {});
  const items: SiteItem[] = [];
  for (const e of input.reference) {
    if (!e.asset) continue;
    items.push({
      k: 'reference', t: e.asset.title, m: `${e.cluster.name}・${pageTypeLabel(e.page)}`, h: e.path,
      x: [e.page.title, e.cluster.name_en, ...e.cluster.topic_ids.map((t) => topicName[t] ?? '')].join(' '), ...state(e.asset),
    });
  }
  for (const a of input.articles) {
    items.push({ k: 'learn', t: a.title, m: a.topic_id ? (topicName[a.topic_id] ?? '') : '一般向け', h: `/learn/${a.slug}/`, x: a.dek ?? '', ...state(a) });
  }
  for (const t of input.topics) {
    const related = input.clusters.filter((c) => c.topic_ids.includes(t.topic_id)).map((c) => c.name);
    const counts = [t.evidence_ids.length ? `研究 ${t.evidence_ids.length}件` : '', t.article_ids.length ? `読みもの ${t.article_ids.length}本` : ''].filter(Boolean).join('・');
    items.push({ k: 'topic', t: t.name_ja, m: counts || 'テーマのページ', h: `/topics/${t.topic_id}/`, x: [t.name_en ?? '', ...related].join(' ') });
  }
  return items;
}
