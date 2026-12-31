import type { APIRoute } from 'astro';
import { allowIndexing, absoluteUrl } from '../lib/data';

// 本番公開の承認（ALLOW_INDEXING=true かつ public）まではすべて拒否する
// Google-Extended は明示的に許可する。固有グループにも /internal/ の拒否を維持する。
export const GET: APIRoute = () => {
  const body = allowIndexing ? `User-agent: *\nAllow: /\nDisallow: /internal/\n\nUser-agent: Google-Extended\nAllow: /\nDisallow: /internal/\n\nSitemap: ${absoluteUrl('/sitemap.xml')}\n` : 'User-agent: *\nDisallow: /\n';
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
