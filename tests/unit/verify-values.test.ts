import { describe, expect, it } from 'vitest';
import { formatLocator, formatValue, padDisplay } from '../../pipeline/verify.ts';
import { intervalProblem } from '../../pipeline/review/actions.ts';

// 合成の入力（研究結果ではない）
const one = { ci_low: 0.92, ci_high: null, ci_level: 0.975, ci_sided: 'lower_one_sided', ci_lower_unbounded: false, ci_upper_unbounded: true };
const two = { ci_low: 0.8, ci_high: 1.1, ci_level: 0.95, ci_sided: 'two_sided', ci_lower_unbounded: false, ci_upper_unbounded: false };

describe('intervalProblem (interval rules for corrections in the workbench)', () => {
  it('accepts a 97.5% one-sided interval and an ordinary two-sided one', () => {
    expect(intervalProblem(one)).toBeNull();
    expect(intervalProblem(two)).toBeNull();
  });

  it('rejects a stand-in upper bound on a lower one-sided interval (no 999)', () => {
    expect(intervalProblem({ ...one, ci_high: 999 })).toMatch(/上限を空欄/);
    expect(intervalProblem({ ...one, ci_upper_unbounded: false })).toMatch(/上限を空欄/);
    expect(intervalProblem({ ...one, ci_low: null })).toMatch(/下限が必要/);
  });

  it('an upper one-sided interval has no lower bound', () => {
    expect(intervalProblem({ ...two, ci_sided: 'upper_one_sided', ci_low: null, ci_lower_unbounded: true })).toBeNull();
    expect(intervalProblem({ ...two, ci_sided: 'upper_one_sided', ci_lower_unbounded: true })).toMatch(/下限を空欄/);
  });

  it('two-sided intervals need both bounds or neither, and no infinite ends', () => {
    expect(intervalProblem({ ...two, ci_high: null })).toMatch(/両方/);
    expect(intervalProblem({ ...two, ci_low: null, ci_high: null })).toBeNull();
    expect(intervalProblem({ ...two, ci_upper_unbounded: true })).toMatch(/無限/);
  });

  it('the level is a fraction, never a percentage; inverted intervals are rejected', () => {
    expect(intervalProblem({ ...two, ci_level: 95 })).toMatch(/0〜1/);
    expect(intervalProblem({ ...two, ci_low: 1.2 })).toMatch(/下限が上限/);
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
