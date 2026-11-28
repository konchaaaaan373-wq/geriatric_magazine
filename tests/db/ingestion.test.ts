import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../pipeline/db.ts';
import { AlreadyRunningError, PermissionError, recoverStaleRuns, runIngestion } from '../../pipeline/ingest.ts';
import { seedAll } from '../../pipeline/seed.ts';
import { FetchError, parseEsummaryDoc, type EsummaryDoc } from '../../pipeline/sources/pubmed.ts';
import { freshDb } from './helpers.ts';

let db: Db;
const file = JSON.parse(readFileSync(new URL('../../data/seed/pubmed-esummary-20261128.json', import.meta.url), 'utf8')) as { documents: { doc: EsummaryDoc }[] | EsummaryDoc[] };
const docs: EsummaryDoc[] = (file.documents as unknown[]).map((d) => ((d as { doc?: EsummaryDoc }).doc ?? d) as EsummaryDoc);
const win = { start: new Date('2026-11-20T00:00:00Z'), end: new Date('2026-11-27T00:00:00Z') };
const count = async (sql: string) => Number((await db.query(sql)).rows[0].n);

beforeAll(async () => { db = await freshDb(); });
afterAll(async () => { await db.end(); });

describe('ingestion', () => {
  it('seed is idempotent', async () => {
    const before = await count('SELECT count(*) n FROM records');
    await seedAll(db, { log: () => {} });
    expect(await count('SELECT count(*) n FROM records')).toBe(before);
    expect(before).toBe(21);
  });

  it('re-importing the same records creates no duplicates (DOI/PMID dedupe)', async () => {
    const r = await runIngestion(db, { sourceId: 'DB-PUBMED', queryVersion: 't', window: win, mode: 'manual_import', fetchRecords: async () => docs.map((d) => parseEsummaryDoc(d, '2026-11-28T00:00:00Z')) });
    expect(r.status).toBe('succeeded');
    expect(r.inserted).toBe(0);
    expect(await count('SELECT count(*) n FROM records')).toBe(21);
  });

  it('the same paper under a differently formatted DOI is still one record', async () => {
    const d = docs[0]!;
    const raw = parseEsummaryDoc({ ...d, articleids: (d.articleids ?? []).map((a) => (a.idtype === 'doi' ? { ...a, value: `https://doi.org/${a.value.toUpperCase()}` } : a)) }, 'x');
    const r = await runIngestion(db, { sourceId: 'DB-PUBMED', queryVersion: 't', window: win, mode: 'manual_import', fetchRecords: async () => [raw] });
    expect(r.inserted).toBe(0);
  });

  it('connector mode is refused while external fetch is disabled or the source is not enabled', async () => {
    const opt = { sourceId: 'DB-PUBMED', queryVersion: 't', window: win, mode: 'connector' as const, fetchRecords: async () => [] };
    await expect(runIngestion(db, opt, false)).rejects.toBeInstanceOf(PermissionError);
    await expect(runIngestion(db, opt, true)).rejects.toThrow(/not enabled/);
  });

  it('sources without metadata permission are refused', async () => {
    const id = (await db.query(`SELECT source_id FROM source_permissions WHERE data_kind='metadata' AND (acquire='denied' OR acquire='unknown') LIMIT 1`)).rows[0]?.source_id;
    expect(id).toBeTruthy();
    await expect(runIngestion(db, { sourceId: id, queryVersion: 't', window: win, mode: 'manual_import', fetchRecords: async () => [] })).rejects.toBeInstanceOf(PermissionError);
  });

  it('a failed fetch is recorded and does not advance the success window', async () => {
    const before = (await db.query(`SELECT last_success_window_end FROM source_state WHERE source_id='DB-PUBMED'`)).rows[0].last_success_window_end;
    const r = await runIngestion(db, { sourceId: 'DB-PUBMED', queryVersion: 't', window: { start: win.start, end: new Date('2030-01-01') }, mode: 'manual_import', fetchRecords: async () => { throw new FetchError('rate_limited', '429'); } });
    expect(r.status).toBe('failed');
    expect(r.error).toBe('rate_limited');
    const after = (await db.query(`SELECT last_success_window_end FROM source_state WHERE source_id='DB-PUBMED'`)).rows[0].last_success_window_end;
    expect(after.toISOString()).toBe(before.toISOString());
  });

  it('only one run per source at a time; stale runs can be recovered', async () => {
    await db.query(`INSERT INTO ingestion_runs (source_id, query_version, window_start, window_end, started_at) VALUES ('DB-PUBMED','t',now() - interval '1 day',now(), now() - interval '3 hours')`);
    await expect(runIngestion(db, { sourceId: 'DB-PUBMED', queryVersion: 't', window: win, mode: 'manual_import', fetchRecords: async () => [] })).rejects.toBeInstanceOf(AlreadyRunningError);
    expect(await recoverStaleRuns(db, 120)).toBe(1);
    const r = await runIngestion(db, { sourceId: 'DB-PUBMED', queryVersion: 't', window: win, mode: 'manual_import', fetchRecords: async () => [] });
    expect(r.status).toBe('succeeded');
  });

  it('a metadata change creates a new record version and an integrity candidate', async () => {
    const d = docs[1]!;
    const raw = parseEsummaryDoc({ ...d, title: `${d.title} [corrected title]` }, '2026-11-29T00:00:00Z');
    const r = await runIngestion(db, { sourceId: 'DB-PUBMED', queryVersion: 't', window: win, mode: 'manual_import', fetchRecords: async () => [raw] });
    expect(r.status).toBe('succeeded');
    expect(r.updated).toBe(1);
    expect(await count(`SELECT count(*) n FROM integrity_events WHERE kind='source_version_change' AND status='candidate'`)).toBeGreaterThanOrEqual(1);
  });
});
