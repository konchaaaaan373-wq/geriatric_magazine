import { EDITORIAL_LABEL, type EditorialPage } from '../../pipeline/editorial-publication';
import { bodySegments } from '../../pipeline/editorial-revision';
import { findPage } from '../../pipeline/reference/catalog';
import type { SiteItem } from './site-search';

/** ページに出ている本文（承認済みの改訂を反映。出典・確認箇所は含めない）。横断検索の索引に使う。 */
export function editorialBodyText({ article, revision }: EditorialPage): string {
  const thresholds = revision && 'thresholds' in revision ? revision.thresholds : null;
  const body = revision && 'body' in revision ? revision : undefined;
  return [
    article.paragraphs[0]!.text,
    ...(article.flow?.items.flatMap((i) => [i.label, ...i.lines.map((l) => l.text)]) ?? []),
    ...(article.flow?.results.flatMap((r) => [r.label, r.line.text]) ?? []),
    ...(thresholds ? [thresholds.title, ...thresholds.groups.map((g) => g.label), ...thresholds.lines.map((l) => l.text)] : []),
    ...bodySegments(article, body).flatMap((s) => s.paragraphs.flatMap((p) => [p.heading, p.text])),
  ].filter(Boolean).join(' ');
}

/** 横断検索の索引の1件。基本概念・基準は、目録の領域名（「認知症・MCI」など）でも引けるようにする。 */
export function editorialSiteItem(page: EditorialPage): SiteItem {
  const { article, path } = page;
  const cluster = article.reference_id ? findPage(article.reference_id)?.cluster.name : undefined;
  return {
    k: article.reference_id ? 'reference' : 'professional',
    h: path,
    t: article.title,
    m: `${article.theme_ja} · ${EDITORIAL_LABEL}`,
    x: [article.theme_ja, article.kind, cluster].filter(Boolean).join(' '),
    b: editorialBodyText(page),
  };
}
