import type { APIRoute } from 'astro';
import { channel, evidenceList, topicList, articleList, perspectiveList, absoluteUrl } from '../lib/data';
import { activeClusters, clusterHasPages, resolvedPages } from '../lib/reference';

/**
 * サイトマップは public チャンネルの、人の承認を経たページのみ。preview では空にする。
 * 基準表の図（SVG）は各ページの本文からリンクする（画像だけのページは作らない）。
 */
export const GET: APIRoute = () => {
  const reference = resolvedPages().filter((p) => p.asset.human_approved);
  const hubs = activeClusters().filter((c) => clusterHasPages(c) && !reference.some((p) => p.path === `/reference/${c.id}/`)).map((c) => `/reference/${c.id}/`);
  const entries: { path: string; lastmod?: string }[] = channel !== 'public' ? [] : [
    { path: '/' }, { path: '/reference/' }, { path: '/evidence/' }, { path: '/perspectives/' }, { path: '/topics/' }, { path: '/learn/' }, { path: '/about/' }, { path: '/methods/' },
    ...reference.map((p) => ({ path: p.path, lastmod: p.asset.revisions?.at(-1)?.published_at ?? p.asset.updated_at })),
    ...hubs.map((path) => ({ path })),
    ...perspectiveList().filter((p) => p.human_approved).map((p) => ({ path: `/perspectives/${p.slug}/`, lastmod: p.revisions?.at(-1)?.published_at ?? p.updated_at })),
    ...evidenceList().filter((e) => e.summary?.human_approved).map((e) => ({ path: `/evidence/${e.evidence_id}/` })),
    ...topicList().map((t) => ({ path: `/topics/${t.topic_id}/` })),
    ...articleList().filter((a) => a.human_approved).map((a) => ({ path: `/learn/${a.slug}/`, lastmod: a.revisions?.at(-1)?.published_at ?? a.updated_at })),
  ];
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.map((e) => `  <url><loc>${esc(absoluteUrl(e.path))}</loc>${e.lastmod ? `<lastmod>${e.lastmod.slice(0, 10)}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
