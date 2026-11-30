/**
 * ページの図表（基準表・比較表）を組み立てる（ADR-0013）。
 * ページ（HTML の表）と /figures/*.svg（SVG の図）の両方がこの関数だけを使うため、同じ値から作られる。
 */
import type { FigureTable } from '../../pipeline/reference/figure-table';
import { comparisonFigure, criteriaFigure } from '../../pipeline/reference/figure-table';
import { criteriaSet } from '../../pipeline/reference/catalog';
import { absoluteUrl } from './data';
import { conceptOf, criteriaRowsForSet, resolvedPages, sourceLabel, type ResolvedPage } from './reference';

export function figuresFor(r: ResolvedPage): FigureTable[] {
  const concept = conceptOf(r.asset);
  const version = `第${r.asset.version_no}版`;
  const updated = r.asset.updated_at.slice(0, 10);
  const url = absoluteUrl(r.path);
  const out: FigureTable[] = [];
  const ref = r.ref;
  if (concept.criteria.length > 0) {
    const set = ref?.page.criteria_set ? criteriaSet(ref.cluster, ref.page.criteria_set) ?? null : null;
    out.push(criteriaFigure({ pageId: r.asset.slug, title: r.asset.title, set, rows: concept.criteria, sourceLabel, version, updated, url }));
  }
  if (ref?.page.type === 'comparison' && ref.page.compares) {
    const columns = ref.page.compares.map((key) => {
      const set = criteriaSet(ref.cluster, key)!;
      const found = criteriaRowsForSet(ref.cluster, key);
      return { set, rows: found ? found.rows : null, complete: found ? conceptOf(found.asset).criteria_coverage === 'complete' : false };
    });
    // 比較できる版が2つ以上あるときだけ表にする
    if (columns.filter((c) => c.rows && c.rows.length > 0).length >= 2) {
      out.push(comparisonFigure({ pageId: r.asset.slug, title: r.asset.title, columns, sourceLabel, version, updated, url }));
    }
  }
  return out;
}

/** すべてのページの図表（/figures/[name].svg の生成に使う） */
export function allFigures(): { figure: FigureTable; page: ResolvedPage }[] {
  return resolvedPages().flatMap((page) => figuresFor(page).map((figure) => ({ figure, page })));
}
