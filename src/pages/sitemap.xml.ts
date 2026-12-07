import type { APIRoute } from 'astro';
import { channel, evidenceList, topicList, articleList, perspectiveList, absoluteUrl } from '../lib/data';
import { activeClusters, clusterHasPages, resolvedPages } from '../lib/reference';
import { sitemapEntries, sitemapXml } from '../lib/sitemap';
import { allIssues } from '../lib/issues';

/**
 * サイトマップは public チャンネルの、人の承認を経たページのみ。preview では空にする。
 * 基準表の図（SVG）は各ページの本文からリンクする（画像だけのページは作らない）。
 */
export const GET: APIRoute = () => {
  const reference = resolvedPages();
  const approved = reference.filter((p) => p.asset.human_approved);
  const hubs = activeClusters().filter((c) => clusterHasPages(c) && !approved.some((p) => p.path === `/reference/${c.id}/`)).map((c) => `/reference/${c.id}/`);
  const entries = channel !== 'public' ? [] : sitemapEntries({
    reference, hubs, perspectives: perspectiveList(), evidence: evidenceList(), topics: topicList(), articles: articleList(), issues: allIssues(),
  });
  return new Response(sitemapXml(entries, absoluteUrl), { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
