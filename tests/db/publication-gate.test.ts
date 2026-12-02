import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../pipeline/db.ts';
import { withTx } from '../../pipeline/db.ts';
import { createVersion, emergencyUnpublish, publish, recordReview, submitForReview } from '../../pipeline/editorial.ts';
import { confirmIntegrity, recordIntegrityCandidate } from '../../pipeline/integrity.ts';
import { loadModel, selectForChannel } from '../../pipeline/snapshot.ts';
import { addHumanReviewer, addTestArticles, freshDb } from './helpers.ts';

let db: Db;
const ART = 'article-cga-what-happens';
const live = async (id: string) => (await db.query('SELECT version_id FROM live_assets WHERE asset_id=$1', [id])).rows[0]?.version_id ?? null;
const status = async (id: string) => (await db.query('SELECT editorial_status, hold_reason FROM editorial_assets WHERE asset_id=$1', [id])).rows[0];

beforeAll(async () => { db = await freshDb(); await addTestArticles(db); });
afterAll(async () => { await db.end(); });

describe('publication gate (enforced in the database)', () => {
  it('an AI cannot be registered as a reviewer', async () => {
    await expect(db.query(`INSERT INTO reviewers (reviewer_id, display_name, actor_kind) VALUES ('bot','AI','ai')`)).rejects.toThrow(/check/i);
  });

  it('seed contains no reviewers and nothing is live', async () => {
    expect((await db.query('SELECT count(*)::int n FROM reviewers')).rows[0].n).toBe(0);
    expect((await db.query('SELECT count(*)::int n FROM live_assets')).rows[0].n).toBe(0);
  });

  it('publishing without approval is rejected even by direct SQL', async () => {
    await expect(publish(db, ART, 'someone')).rejects.toThrow(/no valid human approval/);
    const v = (await db.query('SELECT current_version_id FROM editorial_assets WHERE asset_id=$1', [ART])).rows[0].current_version_id;
    await expect(db.query(`INSERT INTO publication_events (asset_id, version_id, action, actor_id) VALUES ($1,$2,'publish','x')`, [ART, v])).rejects.toThrow(/blocked/);
  });

  it('a review must match the stored content hash', async () => {
    const rev = await addHumanReviewer(db);
    const v = (await db.query('SELECT current_version_id FROM editorial_assets WHERE asset_id=$1', [ART])).rows[0].current_version_id;
    await expect(db.query(`INSERT INTO review_events (asset_id, version_id, content_hash, reviewer_id, action) VALUES ($1,$2,'forged',$3,'approve')`, [ART, v, rev])).rejects.toThrow(/hash mismatch/);
  });

  it('approve requires in_review; approved version can be published and becomes live', async () => {
    const rev = await addHumanReviewer(db);
    await expect(recordReview(db, { assetId: ART, reviewerId: rev, action: 'approve' })).rejects.toThrow(/in_review/);
    await submitForReview(db, ART, 'editor');
    await recordReview(db, { assetId: ART, reviewerId: rev, action: 'approve', checklist: { source_checked: true } });
    await publish(db, ART, rev);
    expect(await live(ART)).not.toBeNull();
    expect((await status(ART)).editorial_status).toBe('published');
  });

  it('a new version resets to draft and cannot be published on the old approval; the old version stays live', async () => {
    const before = await live(ART);
    await withTx(db, (tx) => createVersion(tx, { assetId: ART, title: '改訂版', body: [], evidence: [], createdByKind: 'ai' }));
    expect((await status(ART)).editorial_status).toBe('draft');
    await expect(publish(db, ART, 'rev-test')).rejects.toThrow(/no valid human approval/);
    expect(await live(ART)).toBe(before);
    const pub = selectForChannel(await loadModel(db), 'public');
    expect(JSON.stringify(pub)).not.toContain('改訂版');
    expect(pub.articles.map((a) => a.asset_id)).toContain(ART);
  });

  it('a retraction candidate already holds every dependent asset; confirming keeps it held', async () => {
    const rev = await addHumanReviewer(db);
    const evId = (await db.query(`SELECT evidence_id FROM asset_version_evidence e JOIN asset_versions v USING (version_id) WHERE v.asset_id=$1 LIMIT 1`, [ART])).rows[0]?.evidence_id;
    expect(evId).toBeTruthy();
    const iid = await recordIntegrityCandidate(db, evId, 'retraction', 'test');
    // 訂正・撤回・懸念表明は候補の段階で保留する（人が裁定し再承認するまで公開しない）
    expect(await live(ART)).toBeNull();
    expect((await status(ART)).hold_reason).toMatch(/retraction candidate/);
    const impacted = await confirmIntegrity(db, iid, rev);
    expect(impacted).toContain(ART);
    expect((await status(ART)).editorial_status).toBe('needs_recheck');
    expect(await live(ART)).toBeNull();
    const pub = selectForChannel(await loadModel(db), 'public');
    expect(pub.articles.map((a) => a.asset_id)).not.toContain(ART);
    expect((await db.query('SELECT 1 FROM retracted_evidence WHERE evidence_id=$1', [evId])).rowCount).toBe(1);
  });

  it('an approval made before a hold does not count after it', async () => {
    const A = 'article-frailty-meaning';
    const rev = await addHumanReviewer(db);
    await submitForReview(db, A, 'editor');
    await recordReview(db, { assetId: A, reviewerId: rev, action: 'approve' });
    await publish(db, A, rev);
    await emergencyUnpublish(db, A, rev, 'test emergency');
    expect(await live(A)).toBeNull();
    await expect(publish(db, A, rev)).rejects.toThrow(/no valid human approval/);
  });

  it('a later request_changes invalidates an earlier approval', async () => {
    const A = 'article-polypharmacy-consult';
    const rev = await addHumanReviewer(db);
    const s = (await status(A)).editorial_status;
    if (s !== 'in_review') await submitForReview(db, A, 'editor');
    await recordReview(db, { assetId: A, reviewerId: rev, action: 'approve' });
    await recordReview(db, { assetId: A, reviewerId: rev, action: 'request_changes', note: 'n' });
    await expect(publish(db, A, rev)).rejects.toThrow(/no valid human approval/);
  });
});
