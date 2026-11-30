import { describe, expect, it } from 'vitest';
import { extractNumbers, matchNumbers, sameNumber, type NumberSource } from '../../pipeline/review/numbers.ts';

describe('extractNumbers', () => {
  it('classifies claims, CI levels, references and years', () => {
    const t = extractNumbers('調整HRは0.93（95%CI 0.76–1.12）だった。[2] 2024年の報告。97.5%片側CI 0.92～∞');
    const roles = Object.fromEntries(t.map((x) => [x.raw, x.role]));
    expect(roles).toMatchObject({ '0.93': 'claim', '95': 'ci_level', '0.76': 'claim', '1.12': 'claim', '2': 'reference', '2024': 'year', '97.5': 'ci_level', '0.92': 'claim' });
  });
  it('treats table and figure numbers as references', () => {
    expect(extractNumbers('Table 1には前フレイル35人、表3、Figure 2').map((t) => [t.raw, t.role])).toEqual([['1', 'reference'], ['35', 'claim'], ['3', 'reference'], ['2', 'reference']]);
  });
  it('ignores digits inside URLs and list ordinals', () => {
    expect(extractNumbers('1. 試験（https://pubmed.ncbi.nlm.nih.gov/30422193/）、569人').filter((t) => t.role === 'claim').map((t) => t.raw)).toEqual(['569']);
  });
  it('keeps minus signs on negative values but not on ranges or hyphenated names', () => {
    const t = extractNumbers('差は−2.02秒（95%CI −3.82〜−0.23）、-1.5点。3-6か月、COVID-19、1−2回').filter((x) => x.role === 'claim');
    expect(t.map((x) => x.value)).toEqual([-2.02, -3.82, -0.23, -1.5, 3, 6, 19, 1, 2]);
  });
  it('reads thousands separators', () => {
    expect(extractNumbers('10,023人')[0]).toMatchObject({ value: 10023, role: 'claim' });
  });
});

describe('sameNumber', () => {
  const tok = (raw: string) => extractNumbers(raw)[0]!;
  it('rounds to the precision written in the text', () => {
    expect(sameNumber(tok('0.98'), 0.981)).toBe(true);
    expect(sameNumber(tok('4'), 4.04)).toBe(false);
    expect(sameNumber(tok('1'), 0.98)).toBe(false);
    expect(sameNumber(tok('4.0'), 4.04)).toBe(true);
    expect(sameNumber(tok('4.1'), 4.04)).toBe(false);
    expect(sameNumber(tok('43'), 0.43)).toBe(true);
  });
  it('distinguishes the sign', () => {
    expect(sameNumber(tok('−2.02'), -2.02)).toBe(true);
    expect(sameNumber(tok('−2.02'), 2.02)).toBe(false);
    expect(sameNumber(tok('2.02'), -2.02)).toBe(false);
    expect(sameNumber(tok('−2.03'), -2.025)).toBe(true);
    expect(sameNumber(tok('-5'), -0.05)).toBe(true);
  });
});

describe('matchNumbers', () => {
  const src = (value: number, verified: boolean): NumberSource => ({ value, verified, label: 'x', evidenceId: 'GME-000001' });
  it('marks verified, unverified and unmatched numbers', () => {
    const r = matchNumbers('HRは0.93（95%CI 0.76–1.12）、564人', [src(0.93, true), src(0.76, false), src(1.12, false)]);
    expect(r.map((m) => [m.token.raw, m.status])).toEqual([['0.93', 'verified'], ['0.76', 'unverified'], ['1.12', 'unverified'], ['564', 'unmatched']]);
  });
});
