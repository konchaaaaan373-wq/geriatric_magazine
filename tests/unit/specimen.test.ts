/**
 * 模式データ（架空の研究。ADR-0016）の識別子の判定と、正本DBへの取込の拒否。
 */
import { describe, expect, it } from 'vitest';
import type { Db } from '../../pipeline/db.ts';
import { isSpecimenIdentifier, isSpecimenPmid, specimenTargetAllowed } from '../../pipeline/specimen.ts';
import { importWorkClinical, SpecimenTargetError } from '../../pipeline/import/work-clinical.ts';

describe('specimen identifiers', () => {
  it('fictitious PMIDs start at 99,000,000 and fictitious DOIs use the test prefix 10.5555', () => {
    expect(isSpecimenPmid('99900001')).toBe(true);
    expect(isSpecimenPmid('32453368')).toBe(false);
    expect(isSpecimenPmid('')).toBe(false);
    expect(isSpecimenPmid(null)).toBe(false);
    expect(isSpecimenIdentifier('doi', '10.5555/gm-specimen.1')).toBe(true);
    expect(isSpecimenIdentifier('doi', '10.1001/jama.2020.4871')).toBe(false);
    expect(isSpecimenIdentifier('isrctn', '99900001')).toBe(false);
  });
});

describe('specimen data never goes into the canonical database', () => {
  const PG = 'PostgreSQL 16.4 on x86_64-pc-linux-gnu';
  it('allows test, development and preview databases and the embedded snapshot database only', () => {
    for (const d of ['gm_test', 'gm_dev', 'gm_restore_check', 'gm_ci', 'gm_preview']) expect(specimenTargetAllowed(d, PG, undefined), d).toBe(true);
    expect(specimenTargetAllowed('postgres', 'PostgreSQL 18.6 (PGlite 0.5.15) on wasm32', undefined)).toBe(true);
    for (const d of ['gm_canonical', 'postgres', 'magazine']) expect(specimenTargetAllowed(d, PG, undefined), d).toBe(false);
    expect(specimenTargetAllowed('magazine', PG, 'true')).toBe(true); // 名前で判断できない試験用 DB は明示する
  });
  it('the importer refuses the specimen set (its default input) before writing anything to a canonical database', async () => {
    const queries: string[] = [];
    const canonical = { query: async (sql: string) => { queries.push(sql); return { rows: [{ d: 'gm_canonical', v: PG }], rowCount: 1 }; } } as unknown as Db;
    await expect(importWorkClinical(canonical)).rejects.toBeInstanceOf(SpecimenTargetError);
    expect(queries).toEqual(['SELECT current_database() AS d, version() AS v']);
  });
});
