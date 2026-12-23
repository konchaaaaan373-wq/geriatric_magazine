import { loadEditorialPublication, type EditorialPage } from '../../pipeline/editorial-publication';
import { EDITORIAL_REVISION_PREVIEW_DIR, loadEditorialRevisions, type PageRevision } from '../../pipeline/editorial-revision';
import { channel, conceptList } from './data';
import { topicForEditorial } from './topic-editorial';

/** 承認前の改訂も「公開前の確認用」として出す、手元の確認用ビルド（ADR-0021。配信には使わない）。 */
export const revisionPreview = process.env['EDITORIAL_REVISION_PREVIEW'] === 'true';

const publication = channel === 'public' ? loadEditorialPublication() : null;
// 運営者が承認した改訂（基準値の表など）。初版のファイルは変えずに、同じページに足す
const revisions = publication
  ? loadEditorialRevisions(publication.pages, publication.sources, { previewDir: revisionPreview ? EDITORIAL_REVISION_PREVIEW_DIR : null })
  : new Map<string, PageRevision>();
export const editorialPages: EditorialPage[] = (publication?.pages ?? []).map((p) => {
  const revision = revisions.get(p.article.slug);
  return revision ? { ...p, revision } : p;
});
/** 基準・概念ページとは別に、医療・介護職向けの解説だけを集計する。 */
export const professionalEditorialPages = editorialPages.filter(({ article }) => article.reference_id === null);
/** テーマのページに並べる解説（対応は src/lib/topic-editorial.ts） */
export const topicEditorialPages = (topicId: string): EditorialPage[] =>
  professionalEditorialPages.filter(({ article }) => topicForEditorial(article) === topicId);

const bySlug = new Map(editorialPages.map((p) => [p.article.slug, p]));
const byPath = new Map(editorialPages.map((p) => [p.path, p]));

export const editorialForSlug = (slug: string) => bySlug.get(slug);
export const editorialForPath = (path: string) => byPath.get(path);
export const editorialSource = (sourceId: string) => publication?.sources.get(sourceId);

/** A version carrying the recorded medical approval takes over the same Reference URL. */
export function editorialFallbacks(): EditorialPage[] {
  const approved = new Set(conceptList().filter((c) => c.human_approved).map((c) => c.slug));
  return editorialPages.filter(({ article }) => !article.reference_id || !approved.has(article.reference_id));
}
