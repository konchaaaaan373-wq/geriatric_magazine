import type { APIRoute } from 'astro';
import { allowIndexing } from '../lib/data';

// 本番公開の承認（ALLOW_INDEXING=true かつ public）まではすべて拒否する
export const GET: APIRoute = () => {
  const body = allowIndexing ? 'User-agent: *\nAllow: /\nDisallow: /internal/\nSitemap: /sitemap.xml\n' : 'User-agent: *\nDisallow: /\n';
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
