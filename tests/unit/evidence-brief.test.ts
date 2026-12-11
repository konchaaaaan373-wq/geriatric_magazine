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
    expect(evidenceBrief(summary(true, extra), false)).toEqual({ lines: ['一行目', '二行目'], professions: ['physician'], approved: true });
    expect(evidenceBrief(summary(false, extra), true)?.approved).toBe(false);
    expect(evidenceBrief(null, true)).toBeNull();
  });
  it('keeps at most three lines and shows no empty box', () => {
    expect(evidenceBrief(summary(true, { bottom_line: ['a', ' ', 'b', 'c', 'd'] }), false)!.lines).toEqual(['a', 'b', 'c']);
    expect(evidenceBrief(summary(true, { bottom_line: '一言' }), false)!.lines).toEqual(['一言']);
    expect(evidenceBrief(summary(true, {}), false)).toBeNull();
  });
});
