import { describe, expect, it } from 'vitest';
import { filterAndSort, normalizeForSearch, type Filters, type IndexItem } from '../../src/lib/search.ts';

const item = (o: Partial<IndexItem> & { id: string }): IndexItem => ({
  t: '題', o: 'Title', d: 'ランダム化比較試験', dc: 'rct', y: '2024-01-01', dl: '2024年', j: 'J', lg: ['en'], tp: [], ids: [], r: false, ai: false, x: false, ...o,
});
const F: Filters = { q: '', topic: '', design: '', year: '', lang: '', sort: 'new' };

describe('normalizeForSearch', () => {
  it('unifies katakana/hiragana, width and punctuation', () => {
    expect(normalizeForSearch('フレイル')).toBe(normalizeForSearch('ふれいる'));
    expect(normalizeForSearch('ＣＧＡ')).toBe('cga');
    expect(normalizeForSearch('ﾌﾚｲﾙ')).toBe('ふれいる');
    expect(normalizeForSearch('高齢者・総合（機能）評価')).toBe('高齢者総合機能評価');
  });
});

describe('filterAndSort', () => {
  const items = [
    item({ id: 'GME-000001', t: 'フレイル高齢者の運動', o: 'Exercise in frail', y: '2023-05-01', tp: ['frailty'], ids: ['35521829'] }),
    item({ id: 'GME-000002', t: '減処方', o: 'Deprescribing', y: '2025-08-01', dc: 'systematic_review', tp: ['polypharmacy'], ids: ['10.1001/x'] }),
    item({ id: 'GME-000003', t: '高齢者総合機能評価', o: 'Comprehensive geriatric assessment', y: '2024-02-01', lg: ['ja'], tp: ['cga'] }),
  ];
  it('keyword matches Japanese, English, PMID and DOI', () => {
    expect(filterAndSort(items, { ...F, q: 'ふれいる' }).map((i) => i.id)).toEqual(['GME-000001']);
    expect(filterAndSort(items, { ...F, q: 'DEPRESCRIB' }).map((i) => i.id)).toEqual(['GME-000002']);
    expect(filterAndSort(items, { ...F, q: '35521829' }).map((i) => i.id)).toEqual(['GME-000001']);
    expect(filterAndSort(items, { ...F, q: '10.1001/x' }).map((i) => i.id)).toEqual(['GME-000002']);
  });
  it('combines filters and returns empty when nothing matches', () => {
    expect(filterAndSort(items, { ...F, topic: 'cga', lang: 'ja' })).toHaveLength(1);
    expect(filterAndSort(items, { ...F, design: 'systematic_review', year: '2024' })).toHaveLength(0);
    expect(filterAndSort(items, { ...F, q: '存在しない語' })).toHaveLength(0);
  });
  it('sorts by date both ways and by original title', () => {
    expect(filterAndSort(items, F).map((i) => i.id)).toEqual(['GME-000002', 'GME-000003', 'GME-000001']);
    expect(filterAndSort(items, { ...F, sort: 'old' }).map((i) => i.id)).toEqual(['GME-000001', 'GME-000003', 'GME-000002']);
    expect(filterAndSort(items, { ...F, sort: 'title' }).map((i) => i.o)).toEqual(['Comprehensive geriatric assessment', 'Deprescribing', 'Exercise in frail']);
  });
});
