import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { backup, backupWithState, compareRestore, restore, tableCounts, verifyRestore } from '../../pipeline/backup.ts';
import { createPool, withTx, type Db } from '../../pipeline/db.ts';
import { loadModel, selectForChannel, writeSnapshot } from '../../pipeline/snapshot.ts';
import { createVersion, publish, recordReview, submitForReview } from '../../pipeline/editorial.ts';
import { setPassphrase, authenticate } from '../../pipeline/auth.ts';
import { addHumanReviewer, freshDb, TEST_PASSPHRASE, TEST_URL } from './helpers.ts';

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

  it('restores approvals, publications, roles and credentials exactly, and the gates still work (O03)', async () => {
    const rev = await addHumanReviewer(db, 'rev-backup');
    await addHumanReviewer(db, 'rev-noroles', []);
    await setPassphrase(db, rev, TEST_PASSPHRASE);
    await db.query(`INSERT INTO editorial_assets (asset_id, asset_kind, audience, slug) VALUES ('backup-article','article','public','backup-article')`);
    await withTx(db, (tx) => createVersion(tx, { assetId: 'backup-article', title: '試験の記事', body: [{ heading: '', blocks: [{ type: 'paragraphs', text: ['試験の本文'] }] }], evidence: [], createdByKind: 'human' }));
    await submitForReview(db, 'backup-article', rev);
    await recordReview(db, { assetId: 'backup-article', reviewerId: rev, action: 'approve' });
    await publish(db, 'backup-article', rev);
    const before = selectForChannel(await loadModel(db), 'public', 'x');
    expect(before.articles.map((a) => a.asset_id)).toContain('backup-article');

    const admin = new pg.Client({ connectionString: TEST_URL });
    await admin.connect();
    await admin.query('DROP DATABASE IF EXISTS gm_restore_test');
    await admin.query('CREATE DATABASE gm_restore_test');
    await admin.end();
    const file = join(mkdtempSync(join(tmpdir(), 'gm-bak-')), 'db.dump');
    await backup(TEST_URL, file);
    await restore(RESTORE_URL, file);
    expect(await verifyRestore(TEST_URL, RESTORE_URL)).toEqual([]);

    const restored = createPool(RESTORE_URL);
    try {
      expect(selectForChannel(await loadModel(restored), 'public', 'x').meta.content_hash).toBe(before.meta.content_hash);
      await expect(authenticate(restored, rev, TEST_PASSPHRASE)).resolves.toMatchObject({ reviewerId: rev });
      await expect(restored.query(`INSERT INTO publication_events (asset_id, version_id, action, actor_id) SELECT asset_id, current_version_id, 'publish', 'rev-noroles' FROM editorial_assets WHERE asset_id='backup-article'`)).rejects.toThrow(/requires role publisher/);
    } finally {
      await restored.end();
    }
  });

  it('takes the comparison baseline from the same snapshot as the dump, so writes after the dump are not reported (drill on a live source)', async () => {
    const admin = new pg.Client({ connectionString: TEST_URL });
    await admin.connect();
    await admin.query('DROP DATABASE IF EXISTS gm_restore_test');
    await admin.query('CREATE DATABASE gm_restore_test');
    await admin.end();
    const file = join(mkdtempSync(join(tmpdir(), 'gm-bak-')), 'db.dump');
    const src = await backupWithState(TEST_URL, file, async (q) => selectForChannel(await loadModel(q as Db), 'public', 'x').meta.content_hash);
    // ダンプの後に正本でログインがあった（監査記録が増える）
    await authenticate(db, 'rev-backup', TEST_PASSPHRASE);
    await restore(RESTORE_URL, file);
    expect(await compareRestore(src, RESTORE_URL)).toEqual([]);
    expect(await verifyRestore(TEST_URL, RESTORE_URL)).toEqual(expect.arrayContaining([expect.stringMatching(/audit_events/)]));
    const restored = createPool(RESTORE_URL);
    try {
      expect(selectForChannel(await loadModel(restored), 'public', 'x').meta.content_hash).toBe(src.extra);
    } finally {
      await restored.end();
    }
  });
});
