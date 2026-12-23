import { describe, expect, it } from 'vitest';
import { loadEditorialPublication } from '../../pipeline/editorial-publication.ts';
import { loadEditorialRevisions } from '../../pipeline/editorial-revision.ts';
import { editorialBodyText, editorialSiteItem } from '../../src/lib/editorial-text.ts';
import { siteSearch, type SiteItem } from '../../src/lib/site-search.ts';
import { topicForEditorial } from '../../src/lib/topic-editorial.ts';

const publication = loadEditorialPublication();
const revisions = loadEditorialRevisions(publication.pages, publication.sources);
const pages = publication.pages.map((p) => {
  const revision = revisions.get(p.article.slug);
  return revision ? { ...p, revision } : p;
});
const items: SiteItem[] = pages.map(editorialSiteItem);
const search = (q: string) => siteSearch(q, { site: items, evidence: [], limit: 100 }).flatMap((g) => g.items as SiteItem[]).map((x) => x.h);

describe('編集初版とテーマ・検索の結び付け', () => {
  it('解説は領域に合うテーマへ結び、テーマのない領域だけを残す', () => {
    const rest = pages.filter((p) => !p.article.reference_id && topicForEditorial(p.article) === null).map((p) => p.article.theme);
    expect([...new Set(rest)].sort()).toEqual(['cognition', 'community-care', 'sleep-senses']);
    const bySlug = (s: string) => topicForEditorial(pages.find((p) => p.article.slug === s)!.article);
    expect([bySlug('hypoactive-delirium'), bySlug('dementia-carer-support'), bySlug('silent-aspiration')]).toEqual(['delirium', null, 'dysphagia']);
  });
  it('略語と本文の語で引け、題の一致を先に並べる', () => {
    expect(search('CFS')[0]).toBe('/reference/frailty/clinical-frailty-scale/');
    expect(search('TUG')[0]).toBe('/articles/gait-speed-vs-tug/');
    expect(search('入れ歯')).toContain('/reference/oral-function/');
    expect(search('認知症')).toContain('/reference/dementia/mci/');
    expect(search('低活動型')[0]).toBe('/articles/hypoactive-delirium/');
  });
  it('索引の本文は承認済みの改訂を反映し、差し替え前の段落を残さない', () => {
    const text = editorialBodyText(pages.find((p) => p.article.slug === 'frailty-j-chs-2020')!);
    expect(text).toContain('ジャマー型握力計');
    expect(text).not.toContain('この配布表の確認範囲では未記載');
  });
});
