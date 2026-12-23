/**
 * サイトマップに載せるページ（ADR-0013・0019）。public チャンネルの公開承認を経たページ。
 * 画面（Astro）から切り離した純粋な関数にして、試験で入力を与えて確かめられるようにする。
 */
import type { AssetView, EvidenceView, TopicView } from '../../pipeline/snapshot-types';
import { isPublished, issueUpdated, type Issue } from '../../pipeline/issues';

export interface SitemapEntry { path: string; lastmod?: string }
export interface SitemapInput {
  /** 目録で URL が決まり、版がある基本概念のページ */
  reference: { path: string; asset: AssetView }[];
  /** 承認済みのページが1つ以上あるクラスタの入口（その入口自体が概念ページでないもの） */
  hubs: string[];
  perspectives: AssetView[];
  evidence: EvidenceView[];
  topics: TopicView[];
  articles: AssetView[];
  /** 公開承認を受けた編集初版のURL。監修済み版がある同一URLは呼出側で外す。 */
  editorial?: SitemapEntry[];
  /** 編集初版の読めるページがあるテーマ */
  editorialTopics?: ReadonlySet<string>;
  /** 公開の指示がある計算ツール（ADR-0020）。 */
  tools?: SitemapEntry[];
  /** 月号（ADR-0017）。公開済みの号だけ載せる。準備中の号と、公開済みの号がないときの一覧は載せない */
  issues?: Issue[];
}

const STATIC_PATHS = ['/', '/reference/', '/evidence/', '/topics/', '/about/', '/methods/', '/privacy/', '/terms/'];
const lastmodOf = (a: AssetView) => a.revisions?.at(-1)?.published_at ?? a.updated_at;

/** 研究の公開条件：承認済みの要約か、承認済みの書誌カード（ADR-0015）のどちらか。撤回は載せない */
export const evidencePublished = (e: EvidenceView) => (e.summary?.human_approved === true || e.card?.human_approved === true) && !e.retracted;

export function sitemapEntries(i: SitemapInput): SitemapEntry[] {
  return [
    ...STATIC_PATHS.map((path) => ({ path })),
    // 論説の入口は、承認済みの論説があるときだけ（事業化まで論説は出さない。2026-12-01 の本人の方針）
    ...(i.perspectives.some((p) => p.human_approved) ? [{ path: '/perspectives/' }] : []),
    ...i.reference.filter((p) => p.asset.human_approved).map((p) => ({ path: p.path, lastmod: lastmodOf(p.asset) })),
    ...i.hubs.map((path) => ({ path })),
    ...i.perspectives.filter((p) => p.human_approved).map((p) => ({ path: `/perspectives/${p.slug}/`, lastmod: lastmodOf(p) })),
    ...i.evidence.filter(evidencePublished).map((e) => ({ path: `/evidence/${e.evidence_id}/` })),
    // テーマは、承認済みの解説・研究・記事か、公開中の編集初版のどれかがあるときだけ（本文のない入口を量産しない）
    ...i.topics.filter((t) => t.page?.human_approved || t.evidence_ids.length > 0 || t.article_ids.length > 0 || i.editorialTopics?.has(t.topic_id)).map((t) => ({ path: `/topics/${t.topic_id}/` })),
    ...(i.articles.some((a) => a.human_approved) ? [{ path: '/learn/' }] : []),
    ...i.articles.filter((a) => a.human_approved).map((a) => ({ path: `/learn/${a.slug}/`, lastmod: lastmodOf(a) })),
    ...(i.editorial?.length ? [{ path: '/articles/' }, ...i.editorial] : []),
    // 計算ツール（ADR-0020）：公開の指示があるツールと、その一覧
    ...(i.tools?.length ? [{ path: '/tools/' }, ...i.tools] : []),
    ...((i.issues ?? []).some(isPublished) ? [{ path: '/issues/' }] : []),
    ...(i.issues ?? []).filter(isPublished).map((x) => ({ path: `/issues/${x.issue_id}/`, lastmod: issueUpdated(x) })),
  ];
}

export function sitemapXml(entries: SitemapEntry[], absoluteUrl: (path: string) => string): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.map((e) => `  <url><loc>${esc(absoluteUrl(e.path))}</loc>${e.lastmod ? `<lastmod>${e.lastmod.slice(0, 10)}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`;
}
