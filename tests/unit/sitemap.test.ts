import { describe, expect, it } from 'vitest';
import { evidencePublished, sitemapEntries, sitemapXml } from '../../src/lib/sitemap.ts';
import type { AssetView, EvidenceView, TopicView } from '../../pipeline/snapshot-types.ts';

const ev = (id: string, o: { summary?: boolean; card?: boolean; retracted?: boolean }) => ({
  evidence_id: id, retracted: o.retracted ?? false,
  summary: o.summary === undefined ? null : { human_approved: o.summary },
  card: o.card === undefined ? null : { version_no: 1, human_approved: o.card, editorial_status: o.card ? 'published' : 'in_review' },
}) as unknown as EvidenceView;
const asset = (slug: string, approved: boolean, published_at?: string) => ({
  slug, human_approved: approved, updated_at: '2026-11-30T00:00:00Z', revisions: published_at ? [{ version_no: 1, published_at }] : [],
}) as unknown as AssetView;

describe('sitemap entries (ADR-0013・0015)', () => {
  it('lists research published by an approved summary or an approved bibliographic card, never drafts or retractions', () => {
    expect(evidencePublished(ev('GME-000001', { summary: true }))).toBe(true);
    expect(evidencePublished(ev('GME-000002', { card: true }))).toBe(true);
    expect(evidencePublished(ev('GME-000003', { summary: false, card: false }))).toBe(false);
    expect(evidencePublished(ev('GME-000004', { card: true, retracted: true }))).toBe(false);
    const paths = sitemapEntries({
      reference: [{ path: '/reference/sarcopenia/', asset: asset('sarcopenia', true, '2026-12-01T09:00:00Z') }, { path: '/reference/frailty/', asset: asset('frailty', false) }],
      hubs: ['/reference/frailty-hub/'],
      perspectives: [asset('draft-view', false)],
      evidence: [ev('GME-000001', { summary: true }), ev('GME-000002', { card: true }), ev('GME-000003', {})],
      topics: [{ topic_id: 'sarcopenia', page: null, evidence_ids: ['GME-000001'], article_ids: [] } as unknown as TopicView, { topic_id: 'empty-topic', page: null, evidence_ids: [], article_ids: [] } as unknown as TopicView],
      articles: [asset('approved-article', true), asset('draft-article', false)],
    });
    const byPath = new Map(paths.map((p) => [p.path, p]));
    expect([...byPath.keys()]).toEqual(expect.arrayContaining(['/', '/evidence/', '/evidence/GME-000001/', '/evidence/GME-000002/', '/reference/sarcopenia/', '/reference/frailty-hub/', '/topics/sarcopenia/', '/learn/approved-article/']));
    // 下書き・未承認・本文のないテーマ・承認済みの論説がないときの論説の入口は載せない
    for (const p of ['/evidence/GME-000003/', '/reference/frailty/', '/perspectives/draft-view/', '/learn/draft-article/', '/topics/empty-topic/', '/perspectives/']) expect(byPath.has(p)).toBe(false);
    expect(byPath.get('/reference/sarcopenia/')!.lastmod).toBe('2026-12-01T09:00:00Z');
  });

  it('writes absolute URLs, escapes them and keeps only the date in lastmod', () => {
    const xml = sitemapXml([{ path: '/a&b/', lastmod: '2026-12-01T09:00:00Z' }], (p) => `https://example.org${p}`);
    expect(xml).toContain('<loc>https://example.org/a&amp;b/</loc><lastmod>2026-12-01</lastmod>');
  });
});
