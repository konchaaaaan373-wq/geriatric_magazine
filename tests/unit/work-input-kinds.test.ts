import { describe, expect, it } from 'vitest';
import { LEGACY_INPUT_KINDS, manifestErrors, manifestInputKinds } from '../../pipeline/import/work-manifest.ts';
import { parseWorkArgs } from '../../pipeline/import/work-check.ts';

describe('import-manifest.json input kinds', () => {
  it('no manifest or no kinds → metadata/abstract (never full text)', () => {
    expect(manifestInputKinds(undefined)).toEqual(['metadata', 'abstract']);
    expect(manifestInputKinds({ producer: 'p', note: 'n' })).toEqual([...LEGACY_INPUT_KINDS]);
  });
  it('normalizes order, removes duplicates and always includes metadata', () => {
    expect(manifestInputKinds({ producer: 'p', note: 'n', input_source_kinds: ['fulltext', 'abstract', 'fulltext'] })).toEqual(['metadata', 'abstract', 'fulltext']);
    expect(manifestInputKinds({ producer: 'p', note: 'n', input_source_kinds: ['abstract'] })).toEqual(['metadata', 'abstract']);
  });
  it('rejects unknown, empty or non-list kinds and missing producer/note', () => {
    expect(manifestErrors({ producer: 'p', note: 'n', input_source_kinds: ['metadata', 'abstract', 'fulltext'] })).toEqual([]);
    expect(manifestErrors({ producer: 'p', note: 'n', input_source_kinds: ['pdf'] }).join()).toMatch(/unknown kind.*pdf/);
    expect(manifestErrors({ producer: 'p', note: 'n', input_source_kinds: ['identifier'] }).join()).toMatch(/unknown kind/);
    expect(manifestErrors({ producer: 'p', note: 'n', input_source_kinds: [] })).toHaveLength(1);
    expect(manifestErrors({ producer: 'p', note: 'n', input_source_kinds: 'fulltext' })).toHaveLength(1);
    expect(manifestErrors({ producer: 'p', note: 'n', input_source_kinds: [1] })).toHaveLength(1);
    expect(manifestErrors({ note: 'n' })).toHaveLength(1);
    expect(manifestErrors([])).toHaveLength(1);
    expect(manifestErrors(null)).toHaveLength(1);
  });
});

describe('import-work arguments', () => {
  it('accepts a folder or --specimen, with --check and one stale decision', () => {
    expect(parseWorkArgs(['/x', '--check'])).toEqual({ dir: '/x', specimen: false, check: true, stale: undefined });
    expect(parseWorkArgs(['--specimen'])).toEqual({ dir: undefined, specimen: true, check: false, stale: undefined });
    expect(parseWorkArgs([undefined])).toEqual({ dir: undefined, specimen: false, check: false, stale: undefined });
    expect(parseWorkArgs(['/x', '--keep-stale']).stale).toBe('keep');
    expect(parseWorkArgs(['/x', '--remove-stale']).stale).toBe('remove');
  });
  it('rejects unknown options (a typo must not run the real import), two folders and both stale decisions', () => {
    expect(() => parseWorkArgs(['/x', '--chek'])).toThrow(/unknown option --chek.*nothing was imported/);
    expect(() => parseWorkArgs(['/x', '/y'])).toThrow(/フォルダは1つ/);
    expect(() => parseWorkArgs(['--specimen', '/x'])).toThrow(/フォルダは1つ/);
    expect(() => parseWorkArgs(['/x', '--keep-stale', '--remove-stale'])).toThrow(/cannot be used together/);
  });
});
