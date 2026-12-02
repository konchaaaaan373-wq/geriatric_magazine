import { describe, expect, it } from 'vitest';
import { identifierUrl, makeIdentifier, normalizeDoi, normalizePmcid, normalizePmid, normalizeNct } from '../../pipeline/ids.ts';
import { formatPartialDateJa, parsePubmedDate } from '../../pipeline/dates.ts';
import { designFromPublicationTypes } from '../../pipeline/design.ts';

describe('identifier normalization', () => {
  it('DOI: removes resolver prefixes, lowercases, decodes', () => {
    expect(normalizeDoi('https://doi.org/10.1002/14651858.CD012705.pub2')).toBe('10.1002/14651858.cd012705.pub2');
    expect(normalizeDoi('doi: 10.1001/JAMA.2025.1')).toBe('10.1001/jama.2025.1');
    expect(normalizeDoi('http://dx.doi.org/10.1000%2Fabc')).toBe('10.1000/abc');
    expect(normalizeDoi('not a doi')).toBeNull();
  });
  it('PMID / PMCID / NCT', () => {
    expect(normalizePmid(' 035521829 ')).toBe('35521829');
    expect(normalizePmid('PMID: 1')).toBe('1');
    expect(normalizePmid('12a')).toBeNull();
    expect(normalizePmcid('pmc9074104')).toBe('PMC9074104');
    expect(normalizeNct('nct01234567')).toBe('NCT01234567');
    expect(normalizeNct('NCT123')).toBeNull();
  });
  it('makeIdentifier rejects empty/invalid and builds URLs', () => {
    expect(makeIdentifier('doi', '')).toBeNull();
    expect(makeIdentifier('doi', 'xyz')).toBeNull();
    const p = makeIdentifier('pmid', '35521829')!;
    expect(identifierUrl({ type: p.type, normalized: p.normalized })).toBe('https://pubmed.ncbi.nlm.nih.gov/35521829/');
    // 模式データの架空の識別子は、存在しない原典へリンクしない（ADR-0016）
    expect(identifierUrl({ type: 'pmid', normalized: '99900001' })).toBeNull();
    expect(identifierUrl({ type: 'doi', normalized: '10.5555/gm-specimen.1' })).toBeNull();
  });
});

describe('partial dates keep precision (never invent a day)', () => {
  it.each([
    ['2022 May 6', { iso: '2022-05-06', precision: 'day' }],
    ['2024 Nov', { iso: '2024-11-01', precision: 'month' }],
    ['2021', { iso: '2021-01-01', precision: 'year' }],
    ['2025 Apr-Jun 01', { iso: '2025-04-01', precision: 'month' }],
    ['2023 Winter', { iso: '2023-12-01', precision: 'month' }],
  ])('%s', (input, expected) => {
    expect(parsePubmedDate(input)).toEqual(expected);
  });
  it('rejects garbage and formats in Japanese by precision', () => {
    expect(parsePubmedDate('')).toBeNull();
    expect(parsePubmedDate('May 2022')).toBeNull();
    expect(formatPartialDateJa({ iso: '2024-11-01', precision: 'month' })).toBe('2024年11月');
    expect(formatPartialDateJa({ iso: '2021-01-01', precision: 'year' })).toBe('2021年');
    expect(formatPartialDateJa(null)).toBe('日付不明');
  });
});

describe('design label from publication types is provisional', () => {
  it('maps types and always states the basis', () => {
    const d = designFromPublicationTypes(['Journal Article', 'Meta-Analysis', 'Systematic Review'])!;
    expect(d.code).toBe('systematic_review_meta_analysis');
    expect(d.basis).toContain('原文未照合');
    expect(designFromPublicationTypes(['Randomized Controlled Trial'], 'A cluster randomized trial')!.code).toBe('cluster_rct');
    expect(designFromPublicationTypes(['Systematic Review'], 'An umbrella review')!.code).toBe('umbrella_review');
    expect(designFromPublicationTypes(['Practice Guideline'])!.code).toBe('guideline');
  });
  it('returns null rather than guessing', () => {
    expect(designFromPublicationTypes(['Journal Article'])).toBeNull();
    expect(designFromPublicationTypes([])).toBeNull();
  });
});
