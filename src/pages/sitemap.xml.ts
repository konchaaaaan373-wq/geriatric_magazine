import type { APIRoute } from 'astro';
import { channel, evidenceList, topicList, articleList, conceptList } from '../lib/data';

/** サイトマップは public チャンネルの、人の承認を経たページのみ。preview では空にする。 */
export const GET: APIRoute = ({ site }) => {
  const base = site?.origin ?? '';
  const paths = channel !== 'public' ? [] : [
    '/', '/evidence/', '/topics/', '/concepts/', '/learn/', '/about/', '/methods/',
    ...evidenceList().filter((e) => e.summary?.human_approved).map((e) => `/evidence/${e.evidence_id}/`),
    ...topicList().map((t) => `/topics/${t.topic_id}/`),
    ...articleList().filter((a) => a.human_approved).map((a) => `/learn/${a.slug}/`),
    ...conceptList().filter((c) => c.page?.human_approved).map((c) => `/concepts/${c.concept_id}/`),
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths.map((p) => `  <url><loc>${base}${p}</loc></url>`).join('\n')}\n</urlset>\n`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
