/**
 * 基準表・比較表の SVG 図（ADR-0013）。ページの HTML 表と同じモデル（src/lib/figures.ts）から作る。
 * public では公開中のページの図だけが作られる（スナップショットに承認済みの版しかないため）。
 */
import type { APIRoute } from 'astro';
import { allFigures } from '../../lib/figures';
import { figureSvg } from '../../../pipeline/reference/svg';
import { conceptOf } from '../../lib/reference';
import { conceptItems, itemSourceKeys } from '../../../pipeline/concept/content';

export function getStaticPaths() {
  return allFigures().map(({ figure, page }) => ({ params: { name: figure.id }, props: { figure, page } }));
}

export const GET: APIRoute = ({ props }) => {
  const { figure, page } = props as ReturnType<typeof allFigures>[number];
  // 出典番号はページ本文と同じ順（本文で最初に現れた順）
  const order: string[] = [];
  for (const i of conceptItems(conceptOf(page.asset))) for (const k of itemSourceKeys(i.item)) if (!order.includes(k)) order.push(k);
  for (const s of figure.sources) if (!order.includes(s.key)) order.push(s.key);
  const svg = figureSvg(figure, { sourceNumber: (k) => (order.indexOf(k) >= 0 ? order.indexOf(k) + 1 : undefined) });
  return new Response(svg, { headers: { 'Content-Type': 'image/svg+xml; charset=utf-8' } });
};
