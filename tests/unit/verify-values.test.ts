import { describe, expect, it } from 'vitest';
import { applyOutcomeValues, changedOutcomeKeys, formatLocator, formatValue, padDisplay, VerificationError } from '../../pipeline/verify.ts';

// 合成の入力（研究結果ではない）
const base = {
  name: '模式アウトカム', comparison: 'A / B', population: null, timepoint: '12週', measure: 'RR' as const,
  value: 0.98, ci_low: 0.92, ci_high: null, ci_level: 0.975, ci_sided: 'lower_one_sided' as const,
  ci_lower_unbounded: false, ci_upper_unbounded: true, unit: null,
};

describe('applyOutcomeValues (interval rules for human corrections)', () => {
  it('keeps a 97.5% one-sided interval as is when nothing is corrected', () => {
    const r = applyOutcomeValues(base, {}, true);
    expect(r).toMatchObject({ ci_level: 0.975, ci_sided: 'lower_one_sided', ci_low: 0.92, ci_high: null, ci_upper_unbounded: true });
    expect(changedOutcomeKeys(base, r)).toEqual([]);
  });

  it('rejects an upper bound on a lower one-sided interval (no 999 stand-ins)', () => {
    expect(() => applyOutcomeValues(base, { ciHigh: 999 }, true)).toThrow(VerificationError);
  });

  it('switching to two-sided requires both bounds', () => {
    expect(() => applyOutcomeValues(base, { ciSided: 'two_sided' }, true)).toThrow(/両方/);
    const r = applyOutcomeValues(base, { ciSided: 'two_sided', ciHigh: 1.05, ciLevel: 0.95 }, true);
    expect(r).toMatchObject({ ci_sided: 'two_sided', ci_low: 0.92, ci_high: 1.05, ci_lower_unbounded: false, ci_upper_unbounded: false });
    expect(changedOutcomeKeys(base, r).sort()).toEqual(['ci_high', 'ci_level', 'ci_sided', 'ci_upper_unbounded'].sort());
  });

  it('an upper one-sided interval drops the lower bound and marks it unbounded', () => {
    const r = applyOutcomeValues({ ...base, ci_sided: 'two_sided', ci_high: 1.05, ci_upper_unbounded: false }, { ciSided: 'upper_one_sided' }, true);
    expect(r).toMatchObject({ ci_low: null, ci_high: 1.05, ci_lower_unbounded: true, ci_upper_unbounded: false });
  });

  it('the level is a fraction, never a percentage, and is not rounded', () => {
    expect(() => applyOutcomeValues(base, { ciLevel: 97.5 }, true)).toThrow(/0〜1/);
    expect(applyOutcomeValues(base, { ciLevel: 0.975 }, true).ci_level).toBe(0.975);
  });

  it('rejects an inverted interval and unknown measures', () => {
    expect(() => applyOutcomeValues({ ...base, ci_sided: 'two_sided', ci_high: 1.05, ci_upper_unbounded: false }, { ciLow: 1.2 }, true)).toThrow(/下限/);
    expect(() => applyOutcomeValues(base, { measure: 'sHR' }, true)).toThrow(/指標/);
  });

  it('a not-reported result carries no numbers', () => {
    expect(() => applyOutcomeValues(base, { value: 1 }, false)).toThrow(VerificationError);
    expect(applyOutcomeValues(base, {}, false)).toMatchObject({ value: null, ci_low: null, ci_high: null, ci_sided: 'two_sided', ci_upper_unbounded: false });
  });

  it('a new outcome needs a name and an estimate', () => {
    expect(() => applyOutcomeValues(null, { value: 1 }, true)).toThrow(/名/);
    expect(() => applyOutcomeValues(null, { name: 'x' }, true)).toThrow(/推定値/);
  });
});

describe('sheet formatting', () => {
  it('formats values and locators for reading against the source', () => {
    expect(formatValue(['CH', 'NL'])).toBe('CH／NL');
    expect(formatValue({ code: 'rct', label_ja: 'ランダム化比較試験', basis: '人が原文と照合' })).toBe('ランダム化比較試験（rct・人が原文と照合）');
    expect(formatValue(null)).toBe('—');
    expect(formatLocator({ section: 'Results', table: 2, source_url: 'https://example.org/x' })).toBe('Results — {"table":2} — https://example.org/x');
    expect(formatLocator(null)).toBe('（根拠位置なし）');
  });

  it('pads by display width so Japanese columns line up', () => {
    expect(padDisplay('要約', 6)).toBe('要約  ');
    expect(padDisplay('GME', 6)).toBe('GME   ');
  });
});

describe('verifiedLabel (site)', () => {
  it('keeps "not reported" visible after verification', async () => {
    const { verifiedLabel } = await import('../../src/lib/labels.ts');
    expect(verifiedLabel({ human_verified: true, data_status: 'reported' })).toBe('人が原文と照合済み');
    expect(verifiedLabel({ human_verified: true, data_status: 'not_reported' })).toBe('原文に記載なし（人が原文と照合済み）');
    expect(verifiedLabel({ human_verified: false, data_status: 'not_verified' })).toBe('未照合');
  });
});
