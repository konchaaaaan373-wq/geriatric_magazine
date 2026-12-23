import { describe, expect, it } from 'vitest';
import { feedItems, rssXml } from '../../src/lib/feed.ts';
import type { AssetView, EvidenceView } from '../../pipeline/snapshot-types.ts';
import type { Issue } from '../../pipeline/issues.ts';

const asset = (slug: string, approved: boolean, o: { version?: number; published_at?: string; title?: string; dek?: string } = {}) => ({
  slug, title: o.title ?? slug, dek: o.dek ?? null, human_approved: approved, version_no: o.version ?? 1, updated_at: '2026-11-30T00:00:00Z',
  revisions: o.published_at ? [{ version_no: o.version ?? 1, published_at: o.published_at }] : [],
}) as unknown as AssetView;
const ev = (id: string, o: { card?: boolean; summary?: boolean; listed_at?: string; retracted?: boolean }) => ({
  evidence_id: id, title_original: `Study ${id}`, title_ja: null, journal: 'J Example', design: { code: 'rct', label_ja: 'ランダム化比較試験', basis: '' },
  retracted: o.retracted ?? false, listed_at: o.listed_at ?? null,
  summary: o.summary === undefined ? null : { human_approved: o.summary, version_no: 2, revisions: o.summary ? [{ version_no: 1, published_at: '2026-11-01T00:00:00Z' }, { version_no: 2, published_at: '2026-12-15T00:00:00Z' }] : [] },
  card: o.card === undefined ? null : { version_no: 1, human_approved: o.card, editorial_status: o.card ? 'published' : 'in_review' },
}) as unknown as EvidenceView;
const issue = (id: string, published: boolean) => ({ issue_id: id, title: `${id}号`, status: published ? 'published' : 'in_preparation', published_at: published ? '2026-12-20T00:00:00Z' : null, history: [], corners: { concepts: [], recent: [], latest: [] } }) as unknown as Issue;

describe('RSS feed (/feed.xml)', () => {
  const input = {
    reference: [
      { path: '/reference/sarcopenia/awgs-2025/', asset: asset('sarcopenia-awgs-2025', true, { version: 2, published_at: '2026-12-10T00:00:00Z', title: 'AWGS 2025診断基準' }), label: 'サルコペニア・診断基準' },
      { path: '/reference/frailty/', asset: asset('frailty', false), label: 'フレイル・概念' },
    ],
    evidence: [ev('GME-000001', { card: true, listed_at: '2026-12-05T00:00:00Z' }), ev('GME-000002', { summary: false }), ev('GME-000003', { card: true, retracted: true })],
    articles: [asset('walk', true, { published_at: '2026-12-01T00:00:00Z', dek: '歩く & 休む <要点>' }), asset('draft', false)],
    issues: [issue('2026-12', true), issue('2027-01', false)],
  };
  it('lists only human-approved, published pages, newest first, with a versioned guid', () => {
    const items = feedItems(input);
    expect(items.map((x) => x.path)).toEqual(['/issues/2026-12/', '/reference/sarcopenia/awgs-2025/', '/evidence/GME-000001/', '/learn/walk/']);
    expect(items.find((x) => x.path.startsWith('/reference/'))!.guid).toBe('/reference/sarcopenia/awgs-2025/#v2');
    expect(items.find((x) => x.path.startsWith('/evidence/'))!.guid).toBe('/evidence/GME-000001/#card');
  });
  it('lists owner-approved first editions with their review state, dated by the latest approved revision', () => {
    const e = (path: string, revisedOn: string | null) => ({ path, title: path, isReference: path.startsWith('/reference/'), label: 'フレイル・基準', approvedOn: '2026-12-13', revisedOn });
    const items = feedItems({ reference: [], evidence: [], articles: [], issues: [], editorial: [e('/articles/a/', null), e('/reference/b/', '2026-12-22')] });
    expect(items.map((x) => [x.guid, x.date, x.category])).toEqual([['/reference/b/#e2026-12-22', '2026-12-22', '基本概念・基準'], ['/articles/a/#e2026-12-13', '2026-12-13', '解説']]);
    for (const x of items) expect(x.description).toContain('医学監修前');
  });
  it('dates a revised research summary by its latest publication, not by the first listing', () => {
    const items = feedItems({ reference: [], articles: [], issues: [], evidence: [ev('GME-000010', { summary: true, listed_at: '2026-11-01T00:00:00Z' }), ev('GME-000011', { card: true, listed_at: '2026-12-01T00:00:00Z' })] });
    expect(items.map((x) => [x.path, x.date, x.guid])).toEqual([
      ['/evidence/GME-000010/', '2026-12-15T00:00:00Z', '/evidence/GME-000010/#s2'],
      ['/evidence/GME-000011/', '2026-12-01T00:00:00Z', '/evidence/GME-000011/#card'],
    ]);
    // 書誌カードの改訂（版2）は、古い日付の新しい項目にしない（guid を変えない）
    const revisedCard = { ...ev('GME-000011', { card: true, listed_at: '2026-12-01T00:00:00Z' }), card: { version_no: 2, human_approved: true, editorial_status: 'published' } } as unknown as EvidenceView;
    expect(feedItems({ reference: [], articles: [], issues: [], evidence: [revisedCard] })[0]!.guid).toBe('/evidence/GME-000011/#card');
    // 上限で切るときも新しい公開が残る
    expect(feedItems({ reference: [], articles: [], issues: [], evidence: [ev('GME-000010', { summary: true, listed_at: '2026-11-01T00:00:00Z' }), ev('GME-000011', { card: true, listed_at: '2026-12-01T00:00:00Z' })] }, 1).map((x) => x.path)).toEqual(['/evidence/GME-000010/']);
  });
  it('is an empty but valid channel when nothing is published, and escapes text', () => {
    const o = { absoluteUrl: (p: string) => `https://example.org${p}`, title: '老年医学マガジン', description: 'd', fallbackDate: '2026-12-11T00:00:00Z' };
    const empty = rssXml([], o);
    expect(empty).toContain('<rss version="2.0"');
    expect(empty).toContain('<lastBuildDate>Fri, 11 Dec 2026 00:00:00 GMT</lastBuildDate>');
    expect(empty).not.toContain('<item>');
    const xml = rssXml(feedItems(input), o);
    expect(xml).toContain('<description>歩く &amp; 休む &lt;要点&gt;</description>');
    expect(xml).toContain('<link>https://example.org/learn/walk/</link>');
    expect(xml.match(/<item>/g)).toHaveLength(4);
  });
});
