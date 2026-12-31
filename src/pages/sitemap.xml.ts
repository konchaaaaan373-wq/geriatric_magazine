import type { APIRoute } from 'astro';
import { channel, evidenceList, topicList, articleList, perspectiveList, absoluteUrl } from '../lib/data';
import { activeClusters, clusterHasPages, resolvedPages } from '../lib/reference';
import { sitemapEntries, sitemapXml } from '../lib/sitemap';
import { allIssues } from '../lib/issues';
import { HELD_DRAFTED } from '../lib/held-pages';
import { editorialFallbacks, scaleIndexPath } from '../lib/editorial';
import { toolPages } from '../lib/tool-pages';

/**
 * サイトマップは public チャンネルの公開承認を経たページ。preview では空にする。
 * 基準表の図（SVG）は各ページの本文からリンクする（画像だけのページは作らない）。
 */
export const GET: APIRoute = () => {
  const reference = resolvedPages();
  const approved = reference.filter((p) => p.asset.human_approved);
  const editorial = editorialFallbacks().map((p) => ({ path: p.path, lastmod: p.approvedOn }));
  if (scaleIndexPath) editorial.push({ path: scaleIndexPath, lastmod: HELD_DRAFTED });
  const occupied = new Set([...approved, ...editorial].map((p) => p.path));
  const hubs = activeClusters().filter((c) => clusterHasPages(c) && !occupied.has(`/reference/${c.id}/`)).map((c) => `/reference/${c.id}/`);
  const entries = channel !== 'public' ? [] : sitemapEntries({
    reference, hubs, perspectives: perspectiveList(), evidence: evidenceList(), topics: topicList(), articles: articleList(), editorial, issues: allIssues(),
    // 確認用のビルドで出しているだけのツール（公開の指示なし）は載せない
    tools: toolPages().filter((t) => t.approvedOn).map((t) => ({ path: t.path, lastmod: t.approvedOn! })),
  });
  return new Response(sitemapXml(entries, absoluteUrl), { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
