/**
 * 基準表・比較表の SVG 図（ADR-0013）。ページの HTML 表と同じモデル（src/lib/figures.ts）から作る。
 * public では公開中のページの図だけが作られる（スナップショットに承認済みの版しかないため）。
 */
import type { APIRoute } from 'astro';
import { allFigures } from '../../lib/figures';
import { figureSvg } from '../../../pipeline/reference/svg';
import { timelineSvg } from '../../../pipeline/reference/timeline';
import { activeClusters, clusterHasPages, conceptOf, timelineFor } from '../../lib/reference';
import { absoluteUrl } from '../../lib/data';
import { conceptItems, itemSourceKeys } from '../../../pipeline/concept/content';

type Props = { kind: 'table'; figure: ReturnType<typeof allFigures>[number]['figure']; page: ReturnType<typeof allFigures>[number]['page'] } | { kind: 'timeline'; cluster: string };

export function getStaticPaths() {
  const tables = allFigures().map(({ figure, page }) => ({ params: { name: figure.id }, props: { kind: 'table' as const, figure, page } }));
  // 版の年表：表示できるページを持つクラスタだけ（ハブ・概要・変遷のページから参照する）
  const timelines = activeClusters().filter((c) => clusterHasPages(c) && c.criteria_sets.length > 0)
    .map((c) => ({ params: { name: `${c.id}-editions` }, props: { kind: 'timeline' as const, cluster: c.id } }));
  return [...tables, ...timelines];
}

export const GET: APIRoute = ({ props }) => {
  const p = props as Props;
  if (p.kind === 'timeline') {
    const cluster = activeClusters().find((c) => c.id === p.cluster)!;
    return new Response(timelineSvg(timelineFor(cluster)!, absoluteUrl(`/reference/${cluster.id}/`)), { headers: { 'Content-Type': 'image/svg+xml; charset=utf-8' } });
  }
  const { figure, page } = p;
  // 出典番号はページ本文と同じ順（本文で最初に現れた順）
  const order: string[] = [];
  for (const i of conceptItems(conceptOf(page.asset))) for (const k of itemSourceKeys(i.item)) if (!order.includes(k)) order.push(k);
  for (const s of figure.sources) if (!order.includes(s.key)) order.push(s.key);
  const svg = figureSvg(figure, { sourceNumber: (k) => (order.indexOf(k) >= 0 ? order.indexOf(k) + 1 : undefined) });
  return new Response(svg, { headers: { 'Content-Type': 'image/svg+xml; charset=utf-8' } });
};
