import { describe, expect, it } from 'vitest';
import { evidenceBrief, professionsOf } from '../../src/lib/evidence-brief.ts';
import type { AssetView } from '../../pipeline/snapshot-types.ts';

const summary = (approved: boolean, extra: Record<string, unknown>) => ({ human_approved: approved, extra }) as unknown as AssetView;

describe('30-second summary and role tags on research pages', () => {
  it('orders known professions and drops unknown codes and duplicates', () => {
    expect(professionsOf(['care', 'physician', 'surgeon', 'care', 'nursing'])).toEqual(['physician', 'nursing', 'care']);
    expect(professionsOf('pharmacy')).toEqual(['pharmacy']);
    expect(professionsOf(undefined)).toEqual([]);
  });
  it('shows nothing in the public build unless the summary is human-approved', () => {
    const extra = { bottom_line: ['一行目', '二行目'], professions: ['physician'] };
    expect(evidenceBrief(summary(false, extra), false)).toBeNull();
    expect(evidenceBrief(summary(true, extra), false)).toEqual({ lines: ['一行目', '二行目'], professions: ['physician'], approved: true, overLimit: false });
    expect(evidenceBrief(summary(false, extra), true)?.approved).toBe(false);
    expect(evidenceBrief(null, true)).toBeNull();
  });
  it('shows nothing for a retracted study (the page says not to use it as evidence)', () => {
    const extra = { bottom_line: ['一言'], professions: ['physician'] };
    expect(evidenceBrief(summary(true, extra), false, true)).toBeNull();
    expect(evidenceBrief(summary(false, extra), true, true)).toBeNull();
  });
  it('never cuts approved lines; marks more than three lines instead', () => {
    const long = evidenceBrief(summary(true, { bottom_line: ['a', ' ', 'b', 'c', 'd'] }), false)!;
    expect(long.lines).toEqual(['a', 'b', 'c', 'd']);
    expect(long.overLimit).toBe(true);
    expect(evidenceBrief(summary(true, { bottom_line: '一言' }), false)!.lines).toEqual(['一言']);
  });
  it('shows no box without a line, even when professions are set', () => {
    expect(evidenceBrief(summary(true, {}), false)).toBeNull();
    expect(evidenceBrief(summary(true, { professions: ['nursing'] }), false)).toBeNull();
  });
});
