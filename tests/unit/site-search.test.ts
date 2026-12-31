import { describe, expect, it } from 'vitest';
import { countSiteItems, isSearchable, siteSearch, type SiteItem } from '../../src/lib/site-search.ts';
import type { IndexItem } from '../../src/lib/search.ts';
import { buildSiteIndex, latestEvidence, topicCounts, type RefPageEntry } from '../../src/lib/home.ts';
import type { AssetView, EvidenceView, TopicView } from '../../pipeline/snapshot-types.ts';
import type { CatalogPage, ReferenceCluster } from '../../pipeline/reference/catalog.ts';

const ev = (o: Partial<IndexItem> & { id: string }): IndexItem => ({
  t: '題', o: 'Title', d: 'ランダム化比較試験', dc: 'rct', y: '2024-01-01', dl: '2024年', j: 'J', lg: ['en'], tp: [], ids: [], r: true, ai: false, x: false, ...o,
});
const site: SiteItem[] = [
  { k: 'reference', t: 'AWGS 2019診断基準', m: 'サルコペニア・診断基準', h: '/reference/sarcopenia/awgs-2019/', x: 'サルコペニア 診断基準 Sarcopenia' },
  { k: 'reference', t: 'サルコペニアとは', m: 'サルコペニア・概念', h: '/reference/sarcopenia/', x: 'サルコペニア 概念 Sarcopenia' },
  { k: 'reference', t: '高齢者の不適切処方の基準の比較', m: '薬剤・ポリファーマシー・比較', h: '/reference/medication/comparison/', x: '薬剤・ポリファーマシー 比較 Medication' },
  { k: 'professional', t: '薬剤照合の実務', m: '医療・介護職向け', h: '/articles/medication-check/', x: 'ポリファーマシーと減処方' },
  { k: 'learn', t: '薬が多いと感じたら', m: 'ポリファーマシーと減処方', h: '/learn/many-medicines/', x: 'ポリファーマシーと減処方' },
];
const evidence = [
  ev({ id: 'GME-000001', t: '多剤併用の高齢者への減処方', y: '2023-01-01', tp: ['polypharmacy'] }),
  ev({ id: 'GME-000002', t: 'サルコペニアの運動介入', y: '2025-01-01', tp: ['frailty'], ids: ['35521829'] }),
];
const topicNames = { polypharmacy: 'ポリファーマシーと減処方', frailty: 'フレイルと生活機能' };

describe('siteSearch', () => {
  it('returns every kind in a fixed order and keeps zero-hit kinds for the screen', () => {
    const g = siteSearch('サルコペニア', { site, evidence, topicNames });
    expect(g.map((x) => x.kind)).toEqual(['reference', 'evidence', 'professional', 'learn']);
    expect(g.map((x) => x.total)).toEqual([2, 1, 0, 0]);
  });

  it('puts items whose title contains the query before items matched only by metadata', () => {
    const [ref] = siteSearch('サルコペニア', { site, evidence, topicNames });
    expect(ref!.items.map((x) => (x as SiteItem).t)).toEqual(['サルコペニアとは', 'AWGS 2019診断基準']);
  });

  it('expands synonyms across kinds (多剤併用 → ポリファーマシー / polypharmacy)', () => {
    const g = siteSearch('多剤併用', { site, evidence, topicNames });
    const by = Object.fromEntries(g.map((x) => [x.kind, x.total]));
    expect(by['evidence']).toBe(1);
    expect(by['learn']).toBe(1);
    expect(by['professional']).toBe(1);
    expect(by['reference']).toBe(1);
    // テーマのページは検索結果の種類にない（テーマ名は基準・解説を探す語としてだけ使う）
    expect(by).not.toHaveProperty('topic');
  });

  it('finds studies by identifier, newest first, and limits each kind unless narrowed', () => {
    expect(siteSearch('35521829', { site, evidence, topicNames }).find((x) => x.kind === 'evidence')!.items).toHaveLength(1);
    const many = Array.from({ length: 12 }, (_, i) => ev({ id: `GME-1000${String(i).padStart(2, '0')}`, t: `フレイル研究${i}`, y: `20${10 + i}-01-01` }));
    const all = siteSearch('フレイル', { site, evidence: many, topicNames }).find((x) => x.kind === 'evidence')!;
    expect(all.total).toBe(12);
    expect(all.items).toHaveLength(5);
    expect((all.items[0] as IndexItem).y).toBe('2021-01-01');
    const one = siteSearch('フレイル', { site, evidence: many, topicNames, kind: 'evidence' });
    expect(one).toHaveLength(1);
    expect(one[0]!.items).toHaveLength(12);
  });

  it('does not match the generated display line (counts such as 「研究 12件」), only the title and keywords', () => {
    const items: SiteItem[] = [
      { k: 'professional', t: '転倒', m: '研究 12件・読みもの 3本', h: '/articles/falls/', x: 'Falls' },
      { k: 'learn', t: '家での過ごし方', m: '一般向け', h: '/learn/home/', x: '' },
    ];
    const by = (q: string) => Object.fromEntries(siteSearch(q, { site: items, evidence: [] }).map((g) => [g.kind, g.total]));
    expect(by('研究')['professional']).toBe(0);
    expect(by('一般向け')['learn']).toBe(0);
    expect(by('falls')['professional']).toBe(1);
  });

  it('ranks a title that contains a synonym of the query like a title match', () => {
    const items: SiteItem[] = [
      { k: 'reference', t: '処方の基準', m: '', h: '/reference/a/', x: 'ポリファーマシー' },
      { k: 'reference', t: '高齢者のポリファーマシーの基準', m: '', h: '/reference/b/', x: '' },
    ];
    const [ref] = siteSearch('多剤併用', { site: items, evidence: [] });
    expect(ref!.items.map((x) => (x as SiteItem).h)).toEqual(['/reference/b/', '/reference/a/']);
  });

  it('separates both readerships and derives counts from the actual index', () => {
    const counts = countSiteItems(site, evidence.length);
    expect(counts).toEqual({ reference: 3, evidence: 2, professional: 1, learn: 1 });
    for (const [kind, path] of [['learn', '/learn/many-medicines/'], ['professional', '/articles/medication-check/']] as const) {
      const result = siteSearch('多剤併用', { site, evidence, topicNames, kind });
      expect(result).toHaveLength(1);
      expect(result[0]!.total).toBe(1);
      expect((result[0]!.items[0] as SiteItem).h).toBe(path);
    }
    expect(siteSearch('不存在の語', { site, evidence, kind: 'professional' })[0]!.total).toBe(0);
  });

  it('returns nothing for an empty query', () => {
    expect(siteSearch('  ', { site, evidence })).toEqual([]);
  });

  it('is searchable only when a published reference page, study or article exists', () => {
    expect(isSearchable({ reference: 0, evidence: 0, professional: 0, learn: 0 })).toBe(false);
    expect(isSearchable({ reference: 1, evidence: 0, professional: 0, learn: 0 })).toBe(true);
    expect(isSearchable({ reference: 0, evidence: 0, professional: 0, learn: 2 })).toBe(true);
    expect(isSearchable({ reference: 0, evidence: 0, professional: 2, learn: 0 })).toBe(true);
  });
});

// ---- トップの組み立て ----
const asset = (slug: string, o: Partial<AssetView> = {}): AssetView => ({
  asset_id: slug, asset_kind: 'concept', audience: 'professional', slug, topic_id: null, title: slug, dek: null, sections: [], extra: {},
  evidence_ids: [], editorial_status: 'published', human_approved: true, version_no: 1, created_by_kind: 'human', updated_at: '2026-01-01T00:00:00Z', hold_reason: null, ...o,
});
const page = (id: string, priority: 1 | 2 | 3, type: CatalogPage['type'] = 'overview'): CatalogPage => ({ id, type, segment: id, title: `目録：${id}`, intent: '', priority });
const cluster = (id: string, topic_ids: string[], pages: CatalogPage[] = []): ReferenceCluster =>
  ({ id, name: `領域${id}`, name_en: id, scope: '', topic_ids, criteria_sets: [], pages, stage: 'active' });
const entry = (c: ReferenceCluster, p: CatalogPage, a?: AssetView): RefPageEntry => ({ cluster: c, page: p, path: `/reference/${c.id}/${p.segment}/`, asset: a });
const topic = (topic_id: string, o: Partial<TopicView> = {}): TopicView => ({ topic_id, name_ja: `テーマ${topic_id}`, name_en: null, sort_order: 0, page: null, evidence_ids: [], article_ids: [], ...o });

describe('topicCounts', () => {
  it('omits kinds with zero items from the count line', () => {
    expect(topicCounts(topic('a', { evidence_ids: Array.from({ length: 1200 }, (_, i) => `GME-${i}`) }))).toBe('研究 1,200件');
    expect(topicCounts(topic('a', { article_ids: ['a0', 'a1'] }))).toBe('読みもの 2本');
    expect(topicCounts(topic('a'))).toBe('');
  });
});

describe('buildSiteIndex', () => {
  const c = cluster('a', ['t1'], [page('a1', 1, 'criteria')]);
  const input = (preview: boolean) => ({
    reference: [entry(c, c.pages[0]!, asset('a1', { title: 'A基準', editorial_status: preview ? 'draft' : 'published', human_approved: !preview })), entry(c, page('a2', 1))],
    articles: [
      asset('art', { asset_kind: 'article', title: '記事', topic_id: 't1' }),
      asset('public-art', { asset_kind: 'article', audience: 'public', title: '一般向け記事', topic_id: 't1' }),
      asset('draft-art', { asset_kind: 'article', title: '未承認', human_approved: false, editorial_status: 'draft' }),
    ],
    topics: [topic('t1', { name_ja: 'テーマ1', evidence_ids: ['GME-000001'] })],
    preview,
  });
  it('indexes only pages that have a version, with readable kinds and links', () => {
    const idx = buildSiteIndex(input(false));
    expect(idx.map((x) => [x.k, x.h])).toEqual([['reference', '/reference/a/a1/'], ['professional', '/learn/art/'], ['learn', '/learn/public-art/']]);
    // テーマのページは検索の索引に入れない
    expect(idx.some((x) => x.h.startsWith('/topics/'))).toBe(false);
    expect(idx.some((x) => x.st)).toBe(false);
    // 表示用の m は検索しないため、領域名・ページの種類・テーマ名は x に入れる
    expect(idx.find((x) => x.k === 'reference')!.x).toContain('領域a');
    expect(idx.find((x) => x.k === 'learn')!.x).toContain('テーマ1');
    expect(idx.find((x) => x.k === 'professional')!.x).toContain('テーマ1');
    expect(idx.some((x) => x.h === '/learn/draft-art/')).toBe(false);
  });
  it('marks editorial state only in the preview index', () => {
    expect(buildSiteIndex(input(true)).find((x) => x.k === 'reference')!.st).toEqual({ label: '下書き（未監修）', tone: 'draft' });
    expect(buildSiteIndex(input(true)).find((x) => x.h === '/learn/draft-art/')).toMatchObject({ k: 'professional', st: { label: '下書き（未監修）', tone: 'draft' } });
  });
});

describe('latestEvidence (掲載日と出版日の区別)', () => {
  const e = (id: string, pub: string, listed?: string) => ({ evidence_id: id, pub_date: { iso: pub, precision: 'day' }, listed_at: listed ?? null }) as unknown as EvidenceView;
  it('orders by publication date when no study has a listing date', () => {
    const r = latestEvidence([e('A', '2024-01-01'), e('B', '2025-01-01')]);
    expect(r.by).toBe('published');
    expect(r.items.map((x) => x.evidence_id)).toEqual(['B', 'A']);
  });
  it('orders by listing date once any study has one, keeping unlisted ones last by publication date', () => {
    const r = latestEvidence([e('A', '2025-06-01', '2026-11-01T00:00:00Z'), e('B', '2020-01-01', '2026-12-01T00:00:00Z'), e('C', '2026-01-01'), e('D', '2024-01-01')], 3);
    expect(r.by).toBe('listed');
    expect(r.items.map((x) => x.evidence_id)).toEqual(['B', 'A', 'C']);
  });
});
