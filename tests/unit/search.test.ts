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
    // 掲載が新しい順：掲載日のないものは後ろ（出版日の新しい順）
    const withListed = items.map((it, i) => (i === items.length - 1 ? { ...it, ld: '2026-12-01T00:00:00Z' } : it));
    expect(filterAndSort(withListed, { ...F, sort: 'listed' })[0]!.id).toBe(items[items.length - 1]!.id);
  });
});

describe('abbreviations in the synonym dictionary', () => {
  const items = [
    item({ id: 'GME-000010', t: 'Missed deadline for discharge', o: 'Missed deadline for discharge', d: 'コホート研究', dc: 'cohort' }),
    item({ id: 'GME-000011', t: 'ADL decline after admission', o: 'ADL decline after admission', d: 'コホート研究', dc: 'cohort' }),
    item({ id: 'GME-000012', t: 'Trajectories of ADLs', o: 'Trajectories of ADLs', d: 'コホート研究', dc: 'cohort' }),
    item({ id: 'GME-000013', t: '入院後のADL低下', o: 'Functional loss', d: 'コホート研究', dc: 'cohort' }),
  ];
  const ids = (q: string) => filterAndSort(items, { ...F, q }).map((i) => i.id).sort();
  it('match only as whole words (not inside deadline / badly)', () => {
    expect(ids('日常生活動作')).toEqual(['GME-000011', 'GME-000012', 'GME-000013']);
    expect(ids('ADL')).toEqual(['GME-000011', 'GME-000012', 'GME-000013']);
  });
  it('words outside the dictionary still match as substrings', () => {
    expect(ids('dline')).toEqual(['GME-000010']);
  });
});

describe('Reference cluster terms in the synonym dictionary', () => {
  const items = [
    item({ id: 'GME-000020', t: 'GLIM criteria in older inpatients', o: 'GLIM criteria in older inpatients', d: 'コホート研究', dc: 'cohort' }),
    item({ id: 'GME-000021', t: 'Oral frailty and disability', o: 'Oral frailty and disability', d: 'コホート研究', dc: 'cohort' }),
    item({ id: 'GME-000022', t: 'MNA-SF in nursing homes', o: 'MNA-SF in nursing homes', d: 'コホート研究', dc: 'cohort' }),
    item({ id: 'GME-000023', t: 'Oral hypofunction prevalence', o: 'Oral hypofunction prevalence', d: '横断研究', dc: 'cross_sectional' }),
  ];
  const ids = (q: string) => filterAndSort(items, { ...F, q }).map((i) => i.id).sort();
  it('finds English titles by the Japanese names, and keeps different criteria apart', () => {
    expect(ids('GLIM基準')).toEqual(['GME-000020']);
    expect(ids('オーラルフレイル')).toEqual(['GME-000021']);
    expect(ids('簡易栄養状態評価表')).toEqual(['GME-000022']);
    expect(ids('口腔機能低下症')).toEqual(['GME-000023']); // オーラルフレイルとは別の語
  });
});
