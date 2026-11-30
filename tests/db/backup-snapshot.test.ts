import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { backup, restore, tableCounts, verifyRestore } from '../../pipeline/backup.ts';
import { createPool, type Db } from '../../pipeline/db.ts';
import { loadModel, selectForChannel, writeSnapshot } from '../../pipeline/snapshot.ts';
import { importReferenceBundle } from '../../pipeline/reference/import.ts';
import { criteriaOf, decideRights, verifyCriterion } from '../../pipeline/review/concepts.ts';
import { approveAsset, resolveIssue, submitAsset } from '../../pipeline/review/actions.ts';
import { publish, recordReview } from '../../pipeline/editorial.ts';
import { setPassphrase, authenticate } from '../../pipeline/auth.ts';
import { referenceSpecimen } from '../fixtures/reference-specimen.ts';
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

  it('restores approvals, publications, verifications, rights, roles and credentials exactly, and the gates still work (O03)', async () => {
    // 承認・公開まで進めた状態を作る（模式データ）
    const rev = await addHumanReviewer(db, 'rev-backup');
    await addHumanReviewer(db, 'rev-noroles', []);
    await setPassphrase(db, rev, TEST_PASSPHRASE);
    await importReferenceBundle(db, referenceSpecimen());
    for (const c of await criteriaOf(db, 'specimen-page')) {
      if (c.comparator == null || c.value == null || c.unit == null) {
        await db.query(`DELETE FROM concept_criteria WHERE criterion_id=$1`, [c.criterion_id]);
        continue;
      }
      await verifyCriterion(db, { reviewerId: rev, criterionId: c.criterion_id, expectedHash: c.row_hash });
    }
    for (const id of new Set((await criteriaOf(db, 'specimen-page')).map((c) => c.evidence_id))) {
      await decideRights(db, { reviewerId: rev, evidenceId: id, status: 'link_only', note: '試験' });
    }
    for (const r of (await db.query(`SELECT issue_id FROM review_issues WHERE asset_id='reference-specimen-page' AND status='open' AND severity='blocking'`)).rows) {
      await resolveIssue(db, { reviewerId: rev, issueId: Number(r.issue_id), status: 'resolved', resolution: '試験' });
    }
    await submitAsset(db, { actorId: rev, assetId: 'reference-specimen-page' });
    const v = (await db.query(`SELECT v.version_no FROM editorial_assets a JOIN asset_versions v ON v.version_id=a.current_version_id WHERE a.asset_id='reference-specimen-page'`)).rows[0].version_no;
    await approveAsset(db, { reviewerId: rev, assetId: 'reference-specimen-page', expectedVersionNo: Number(v), checklist: { source_checked: true, numbers_checked: true, wording_checked: true, applicability_checked: true } });
    await publish(db, 'reference-specimen-page', rev);
    const before = selectForChannel(await loadModel(db), 'public', 'x');
    expect(before.concepts).toHaveLength(1);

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
      // 公開用スナップショットが同じ（公開中の版・照合済みの基準行）
      expect(selectForChannel(await loadModel(restored), 'public', 'x').meta.content_hash).toBe(before.meta.content_hash);
      // 復元先でも本人確認と役割の強制が働く
      await expect(authenticate(restored, rev, TEST_PASSPHRASE)).resolves.toMatchObject({ reviewerId: rev });
      await expect(recordReview(restored, { assetId: 'reference-specimen-page', reviewerId: 'rev-noroles', action: 'approve' })).rejects.toThrow(/requires role medical_reviewer|approve requires in_review/);
      await expect(restored.query(`INSERT INTO publication_events (asset_id, version_id, action, actor_id) SELECT asset_id, current_version_id, 'publish', 'rev-noroles' FROM editorial_assets WHERE asset_id='reference-specimen-page'`)).rejects.toThrow(/requires role publisher|no valid human approval/);
    } finally {
      await restored.end();
    }
  });
});
