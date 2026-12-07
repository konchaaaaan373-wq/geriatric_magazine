import { describe, expect, it } from 'vitest';
import { compareRows, fieldText } from '../../src/lib/evidence-compare.ts';
import type { EvidenceView, FieldView, OutcomeView } from '../../pipeline/snapshot-types.ts';

const f = (value: unknown, human_verified = true): FieldView => ({ value, data_status: 'reported', statement_kind: 'fact', derived_from: null, human_verified });
const o = (name: string, value: number | null, human_verified = true): OutcomeView => ({
  name, comparison: null, population: null, timepoint: null, measure: 'HR', value, ci_low: value == null ? null : 0.7, ci_high: value == null ? null : 0.9, ci_level: 0.95, ci_sided: 'two_sided',
  ci_lower_unbounded: false, ci_upper_unbounded: false, unit: null, absolute_effect: null, adjusted: null, data_status: 'reported', human_verified, locator: null,
});
const ev = (id: string, fields: Record<string, FieldView> = {}, outcomes: OutcomeView[] = []) => ({ evidence_id: id, fields, outcomes }) as unknown as EvidenceView;

describe('fieldText', () => {
  it('turns stored values into one line, as on the study page', () => {
    expect(fieldText(f('  '))).toBeNull();
    expect(fieldText(f(['A', 'B']))).toBe('A／B');
    expect(fieldText(f({ label_ja: 'ラベル' }))).toBe('ラベル');
    expect(fieldText(f(120))).toBe('120');
    expect(fieldText(undefined)).toBeNull();
  });
});

describe('compareRows', () => {
  it('lists only studies with something to line up, and needs at least two', () => {
    expect(compareRows([ev('A', { sample_size: f(100) }), ev('B')]).rows).toEqual([]);
    const r = compareRows([ev('A', { sample_size: f(100) }), ev('B'), ev('C', { followup: f('2年') })]);
    expect(r.rows.map((x) => x.e.evidence_id)).toEqual(['A', 'C']);
    expect(r.total).toBe(2);
  });
  it('takes the first result with an estimate, preferring checked ones, and counts the rest', () => {
    const [row] = compareRows([ev('A', {}, [o('なし', null), o('未照合', 0.5, false), o('照合済み', 0.8)]), ev('B', { sample_size: f(1) })]).rows;
    expect(row!.result).toMatchObject({ name: '照合済み', verified: true, more: 2 });
    expect(row!.result!.text).toBe('HR 0.8（95%CI 0.7〜0.9）');
  });
  it('keeps whether each value was checked by a person, and caps the rows in the given order', () => {
    const list = Array.from({ length: 15 }, (_, i) => ev(`E${i}`, { sample_size: f(i, i % 2 === 0) }));
    const r = compareRows(list, 12);
    expect(r.rows).toHaveLength(12);
    expect(r.total).toBe(15);
    expect(r.rows[1]!.n).toEqual({ text: '1', verified: false });
  });
});
