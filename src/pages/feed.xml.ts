import type { APIRoute } from 'astro';
import { evidenceList, articleList, absoluteUrl, snapshot } from '../lib/data';
import { resolvedPages } from '../lib/reference';
import { allIssues } from '../lib/issues';
import { feedItems, rssXml } from '../lib/feed';
import { pageTypeLabel } from '../../pipeline/reference/catalog';

/**
 * 更新情報の RSS。載せるのは人の承認を経て公開中のページだけ（src/lib/feed.ts）。
 * 試作版（preview）でも同じ条件で作る（未承認の下書きは載らない）。
 */
export const GET: APIRoute = () => {
  const reference = resolvedPages().map((p) => ({ path: p.path, asset: p.asset, label: p.ref ? `${p.ref.cluster.name}・${pageTypeLabel(p.ref.page)}` : '基本概念・基準' }));
  const items = feedItems({ reference, evidence: evidenceList(), articles: articleList(), issues: allIssues() });
  const xml = rssXml(items, {
    absoluteUrl,
    title: '老年医学マガジン',
    description: '基本概念や診断・評価基準から、世界の最新研究まで。専門や職種を越えて、老年医学の知識を届けます。',
    fallbackDate: snapshot().meta.generated_at,
  });
  return new Response(xml, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } });
};
