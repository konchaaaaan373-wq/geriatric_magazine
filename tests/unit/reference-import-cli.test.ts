import { afterEach, describe, expect, it } from 'vitest';
import { parseReferenceArgs } from '../../pipeline/import/reference.ts';
import { sqlDateOnly } from '../../pipeline/dates.ts';

describe('import-reference arguments', () => {
  it('accepts --check before or after the file', () => {
    expect(parseReferenceArgs(['b.json', '--check'])).toEqual({ file: 'b.json', check: true });
    expect(parseReferenceArgs(['--check', 'b.json'])).toEqual({ file: 'b.json', check: true });
    expect(parseReferenceArgs(['b.json', undefined])).toEqual({ file: 'b.json', check: false });
  });
  it('refuses a mistyped option instead of running the real import', () => {
    expect(() => parseReferenceArgs(['b.json', '--chek'])).toThrow(/unknown option --chek/);
    expect(() => parseReferenceArgs(['b.json', '-check'])).toThrow(/unknown option/);
  });
  it('refuses no file or more than one file', () => {
    expect(() => parseReferenceArgs([undefined])).toThrow(/ファイルは1つ/);
    expect(() => parseReferenceArgs(['--check'])).toThrow(/ファイルは1つ/);
    expect(() => parseReferenceArgs(['a.json', 'b.json'])).toThrow(/ファイルは1つ/);
  });
});

describe('sqlDateOnly (PostgreSQL date column)', () => {
  const tz = process.env['TZ'];
  afterEach(() => { if (tz === undefined) delete process.env['TZ']; else process.env['TZ'] = tz; });
  it('keeps the calendar day east of UTC, where toISOString() gives the previous day', () => {
    process.env['TZ'] = 'Asia/Tokyo';
    const d = new Date(2026, 10, 30); // node-pg returns a date column as local midnight
    expect(d.toISOString().slice(0, 10)).toBe('2026-11-29');
    expect(sqlDateOnly(d)).toBe('2026-11-30');
  });
  it('passes strings through and keeps null', () => {
    expect(sqlDateOnly('2026-12-05')).toBe('2026-12-05');
    expect(sqlDateOnly(null)).toBeNull();
  });
});
