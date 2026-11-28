import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { backup, restore, tableCounts } from '../../pipeline/backup.ts';
import type { Db } from '../../pipeline/db.ts';
import { writeSnapshot } from '../../pipeline/snapshot.ts';
import { freshDb, TEST_URL } from './helpers.ts';

let db: Db;
const RESTORE_URL = TEST_URL.replace(/\/[^/]+$/, '/gm_restore_test');
beforeAll(async () => { db = await freshDb(); });
afterAll(async () => { await db.end(); });

describe('snapshot', () => {
  it('a second public snapshot with no content change reports changed=false (no redeploy)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gm-snap-'));
    const a = await writeSnapshot(db, 'public', dir);
    const b = await writeSnapshot(db, 'public', dir);
    expect(a.changed).toBe(true);
    expect(b.changed).toBe(false);
    expect(a.snapshot.evidence).toHaveLength(0);
    expect(a.snapshot.internal).toBeNull();
  });
});

describe('backup and restore', () => {
  it('round-trips into an empty database with identical counts', async () => {
    const admin = new pg.Client({ connectionString: TEST_URL });
    await admin.connect();
    await admin.query('DROP DATABASE IF EXISTS gm_restore_test');
    await admin.query('CREATE DATABASE gm_restore_test');
    await admin.end();
    const file = join(mkdtempSync(join(tmpdir(), 'gm-bak-')), 'db.dump');
    await backup(TEST_URL, file);
    await restore(RESTORE_URL, file);
    expect(await tableCounts(RESTORE_URL)).toEqual(await tableCounts(TEST_URL));
  });
});
