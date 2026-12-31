import type { EditorialPage } from '../../pipeline/editorial-publication';
import { BARTHEL_ARTICLE } from './guides/barthel';
import { EWGSOP2_ARTICLE } from './guides/ewgsop2';

// 運営者が公開を承認するまで、確認用のビルド（npm run build:held）だけに出す原稿（ADR-0021 追補）。
// 公開版のビルドは、ここの新しいページも、既存ページへの補足も読まない。承認の記録ではない。

/** 原稿を書いた日。 */
export const HELD_DRAFTED = '2026-12-31';
export const DRAFT_LABEL = '原稿（医学監修前）';
/** 既存のページに足す早見表と補足のうち、公開を保留しているもの。 */
export const HELD_GUIDES: ReadonlySet<string> = new Set(['kihon-checklist', 'mna-sf-scope', 'fried-phenotype', 'sarcopenia-ewgsop2', 'barthel-index']);
/** まだ公開したことのない新しいページ。 */
export const HELD_PAGES: EditorialPage[] = [
  { article: EWGSOP2_ARTICLE, path: '/reference/sarcopenia/ewgsop2/', approvedOn: HELD_DRAFTED },
  { article: BARTHEL_ARTICLE, path: '/reference/cga/barthel-index/', approvedOn: HELD_DRAFTED },
];
export const isDraftPage = (slug: string): boolean => HELD_PAGES.some((p) => p.article.slug === slug);
