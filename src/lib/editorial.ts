import { loadEditorialPublication, type EditorialPage } from '../../pipeline/editorial-publication';
import { channel, conceptList } from './data';

const publication = channel === 'public' ? loadEditorialPublication() : null;
export const editorialPages = publication?.pages ?? [];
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
