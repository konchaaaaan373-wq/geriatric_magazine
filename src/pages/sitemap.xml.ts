import type { APIRoute } from 'astro';
import { channel, evidenceList, topicList, articleList } from '../lib/data';

/** サイトマップは public チャンネルの、人の承認を経たページのみ。preview では空にする。 */
export const GET: APIRoute = ({ site }) => {
  const base = site?.origin ?? '';
  const paths = channel !== 'public' ? [] : [
    '/', '/evidence/', '/topics/', '/learn/', '/about/', '/methods/',
    ...evidenceList().filter((e) => e.summary?.human_approved).map((e) => `/evidence/${e.evidence_id}/`),
    ...topicList().map((t) => `/topics/${t.topic_id}/`),
    ...articleList().filter((a) => a.human_approved).map((a) => `/learn/${a.slug}/`),
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths.map((p) => `  <url><loc>${base}${p}</loc></url>`).join('\n')}\n</urlset>\n`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
