/**
 * 基本概念の目次（ADR-0012）。トップと /concepts/ の入口に使う、医学的な主張を含まない見出しだけ。
 * 本文（定義・基準・原典）は正本DBの版から、人の照合・原典の利用判断・承認を経たものだけがスナップショットに入る。
 * slug は受け渡し（work-reference/1）のページIDと同じ。
 */
export interface ConceptCatalogEntry { slug: string; name: string; name_en: string; scope: string }
export const CONCEPT_CATALOG: ConceptCatalogEntry[] = [
  { slug: 'frailty', name: 'フレイル', name_en: 'Frailty', scope: '定義と評価方法' },
  { slug: 'sarcopenia', name: 'サルコペニア', name_en: 'Sarcopenia', scope: '定義と診断基準' },
];
