/**
 * 監修者の役割（最小権限）と本人確認（ADR-0014）。役割の強制は DB のトリガで、作業台・CLI・SQL のどこから操作しても同じ。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../pipeline/db.ts';
import { addReviewer, AuthError, authenticate, grantRoles, revokeRoles, setPassphrase } from '../../pipeline/auth.ts';
import { createVersion, publish, recordReview, submitForReview, emergencyUnpublish } from '../../pipeline/editorial.ts';
import { recordIntegrityCandidate, confirmIntegrity } from '../../pipeline/integrity.ts';
import { withTx } from '../../pipeline/db.ts';
import { startReviewServer } from '../../scripts/review-server.ts';
import { addHumanReviewer, freshDb, TEST_PASSPHRASE } from './helpers.ts';

let db: Db;
const ASSET = 'auth-test-asset';

beforeAll(async () => {
  db = await freshDb();
  await addHumanReviewer(db, 'verifier-only', ['verifier']);
  await addHumanReviewer(db, 'reviewer-only', ['medical_reviewer']);
  await addHumanReviewer(db, 'publisher-only', ['publisher']);
  await addHumanReviewer(db, 'no-roles', []);
  await db.query(`INSERT INTO editorial_assets (asset_id, asset_kind, audience, slug) VALUES ($1,'article','public',$1)`, [ASSET]);
  await withTx(db, (tx) => createVersion(tx, { assetId: ASSET, title: '試験', body: [{ heading: '', blocks: [{ type: 'paragraphs', text: ['試験の本文'] }] }], evidence: [], createdByKind: 'human' }));
  await submitForReview(db, ASSET, 'test');
}, 120_000);
afterAll(async () => { await db?.end(); });

describe('roles are enforced by the database', () => {
  it('rejects unknown roles', async () => {
    await expect(db.query(`INSERT INTO reviewers (reviewer_id, display_name, roles) VALUES ('x','x','{superuser}')`)).rejects.toThrow(/reviewers_roles_known/);
    await expect(grantRoles(db, 'no-roles', ['superuser'])).rejects.toThrow(AuthError);
  });

  it('approval needs medical_reviewer; publishing needs publisher; emergency unpublish is open to any active reviewer', async () => {
    await expect(recordReview(db, { assetId: ASSET, reviewerId: 'verifier-only', action: 'approve' })).rejects.toThrow(/requires role medical_reviewer/);
    await expect(recordReview(db, { assetId: ASSET, reviewerId: 'no-roles', action: 'approve' })).rejects.toThrow(/no roles/);
    await recordReview(db, { assetId: ASSET, reviewerId: 'reviewer-only', action: 'approve' });
    await expect(publish(db, ASSET, 'reviewer-only')).rejects.toThrow(/requires role publisher/);
    await publish(db, ASSET, 'publisher-only');
    expect((await db.query(`SELECT 1 FROM live_assets WHERE asset_id=$1`, [ASSET])).rowCount).toBe(1);
    await emergencyUnpublish(db, ASSET, 'no-roles', '試験：止める方向は誰でもできる');
    expect((await db.query(`SELECT 1 FROM live_assets WHERE asset_id=$1`, [ASSET])).rowCount).toBe(0);
  });

  it('verification needs verifier, even through raw SQL', async () => {
    const o = (await db.query(`INSERT INTO records (document_type, title_original) VALUES ('journal_article','試験') RETURNING evidence_id`)).rows[0].evidence_id;
    const out = (await db.query(`INSERT INTO outcomes (evidence_id, name, value, data_status, locator, extracted_by_kind) VALUES ($1,'試験',1,'not_verified','{"section":"表1"}','ai') RETURNING outcome_id`, [o])).rows[0].outcome_id;
    await expect(db.query(`UPDATE outcomes SET verified_by='reviewer-only', verified_at=now(), data_status='reported' WHERE outcome_id=$1`, [out])).rejects.toThrow(/requires role verifier/);
    await db.query(`UPDATE outcomes SET verified_by='verifier-only', verified_at=now(), data_status='reported' WHERE outcome_id=$1`, [out]);
  });

  it('adjudication needs adjudicator; revoking a role takes effect immediately', async () => {
    const ev = (await db.query(`SELECT evidence_id FROM records LIMIT 1`)).rows[0].evidence_id;
    const id = await recordIntegrityCandidate(db, ev, 'correction', 'manual', '試験');
    await expect(confirmIntegrity(db, id, 'reviewer-only')).rejects.toThrow(/requires role adjudicator/);
    await grantRoles(db, 'reviewer-only', ['adjudicator']);
    await confirmIntegrity(db, id, 'reviewer-only');
    await revokeRoles(db, 'reviewer-only', ['adjudicator', 'medical_reviewer']);
    expect((await db.query(`SELECT roles FROM reviewers WHERE reviewer_id='reviewer-only'`)).rows[0].roles).toEqual([]);
    await expect(recordReview(db, { assetId: ASSET, reviewerId: 'reviewer-only', action: 'comment' })).resolves.toBeUndefined();
  });
});

describe('registering reviewers', () => {
  it('validates roles before inserting, so a typo leaves no role-less reviewer behind', async () => {
    await expect(addReviewer(db, 'typo-reviewer', '試験', ['verifer'])).rejects.toThrow(/不明な役割：verifer/);
    expect((await db.query(`SELECT 1 FROM reviewers WHERE reviewer_id='typo-reviewer'`)).rowCount).toBe(0);
    expect(await addReviewer(db, 'typo-reviewer', '試験', ['verifier', 'medical_reviewer'])).toEqual(['medical_reviewer', 'verifier']);
    await expect(addReviewer(db, 'typo-reviewer', '試験', [])).rejects.toThrow(/すでに登録/);
    await expect(revokeRoles(db, 'typo-reviewer', ['verifer'])).rejects.toThrow(/不明な役割/);
  });
});

describe('passphrase sign-in', () => {
  it('stores only a scrypt hash and signs in with the right passphrase', async () => {
    await setPassphrase(db, 'verifier-only', TEST_PASSPHRASE);
    const c = (await db.query(`SELECT algorithm, salt, hash FROM reviewer_credentials WHERE reviewer_id='verifier-only'`)).rows[0];
    expect(c.algorithm).toBe('scrypt');
    expect(JSON.stringify(c)).not.toContain(TEST_PASSPHRASE);
    expect(await authenticate(db, 'verifier-only', TEST_PASSPHRASE)).toMatchObject({ reviewerId: 'verifier-only', roles: ['verifier'] });
    const audit = await db.query(`SELECT action, detail FROM audit_events WHERE actor='verifier-only' AND action LIKE 'login%' ORDER BY audit_id`);
    expect(audit.rows.at(-1)!.action).toBe('login');
    expect(JSON.stringify(audit.rows)).not.toContain(TEST_PASSPHRASE);
  });

  it('rejects short passphrases, unknown reviewers and reviewers without a passphrase', async () => {
    await expect(setPassphrase(db, 'verifier-only', 'short')).rejects.toThrow(/12 文字以上/);
    // ID がない場合と、登録はあるが未設定の場合で、利用者に見せる文言を変えない（ID の有無を漏らさない）。理由は監査記録に残る
    const unknown = await authenticate(db, 'nobody', TEST_PASSPHRASE).catch((e: Error) => e.message);
    const unset = await authenticate(db, 'publisher-only', TEST_PASSPHRASE).catch((e: Error) => e.message);
    expect(unknown).toMatch(/本人確認できませんでした/);
    expect(unset).toBe(unknown);
    const reasons = await db.query(`SELECT actor, detail->>'reason' AS reason FROM audit_events WHERE action='login_failed' AND actor IN ('nobody','publisher-only') ORDER BY audit_id DESC LIMIT 2`);
    expect(reasons.rows.map((x) => `${x.actor}:${x.reason}`).sort()).toEqual(['nobody:unknown', 'publisher-only:no_credential']);
  });

  it('counts concurrent failures without losing any, and refuses a correct passphrase while locked', async () => {
    await setPassphrase(db, 'verifier-only', TEST_PASSPHRASE);
    await Promise.allSettled(Array.from({ length: 8 }, () => authenticate(db, 'verifier-only', 'wrong-passphrase-xx')));
    const c = (await db.query(`SELECT failed_attempts, locked_until > now() AS locked FROM reviewer_credentials WHERE reviewer_id='verifier-only'`)).rows[0];
    expect(c.locked).toBe(true);
    expect(c.failed_attempts).toBeGreaterThanOrEqual(5);
    await expect(authenticate(db, 'verifier-only', TEST_PASSPHRASE)).rejects.toThrow(AuthError);
    await setPassphrase(db, 'verifier-only', TEST_PASSPHRASE); // 管理者が設定し直して解く
  });

  it('locks after five failures and records the attempts', async () => {
    await setPassphrase(db, 'publisher-only', TEST_PASSPHRASE);
    const count = async () => (await db.query(`SELECT count(*)::int AS n FROM audit_events WHERE actor='publisher-only' AND action IN ('login_failed','login_locked')`)).rows[0].n as number;
    const before = await count();
    for (let i = 0; i < 5; i++) await expect(authenticate(db, 'publisher-only', 'wrong-passphrase-xx')).rejects.toThrow(AuthError);
    await expect(authenticate(db, 'publisher-only', TEST_PASSPHRASE)).rejects.toThrow(/ロック/);
    expect((await db.query(`SELECT detail->>'reason' AS r FROM audit_events WHERE actor='publisher-only' ORDER BY audit_id DESC LIMIT 1`)).rows[0].r).toBe('locked');
    expect((await count()) - before).toBe(6); // 5回の失敗（5回目でロック）とロック中の1回
    // 管理者がパスフレーズを設定し直すとロックは解ける
    await setPassphrase(db, 'publisher-only', TEST_PASSPHRASE);
    await expect(authenticate(db, 'publisher-only', TEST_PASSPHRASE)).resolves.toMatchObject({ roles: ['publisher'] });
  });

  it('the workbench refuses to start without a valid passphrase and shows only permitted actions', async () => {
    await expect(startReviewServer({ db, reviewerId: 'verifier-only', passphrase: 'wrong-passphrase-xx', port: 0 })).rejects.toThrow(AuthError);
    const s = await startReviewServer({ db, reviewerId: 'verifier-only', passphrase: TEST_PASSPHRASE, port: 0 });
    try {
      const u = new URL(`/asset/${ASSET}`, s.url);
      const res = await fetch(u, { headers: { host: u.host } });
      const html = await res.text();
      expect(html).toContain('役割：原文照合');
      expect(html).not.toContain('この版を承認する');
    } finally {
      await new Promise((r) => s.server.close(r));
    }
  });

  it('the workbench re-reads roles on every request and stops when the reviewer is deactivated', async () => {
    await setPassphrase(db, 'verifier-only', TEST_PASSPHRASE);
    const s = await startReviewServer({ db, reviewerId: 'verifier-only', passphrase: TEST_PASSPHRASE, port: 0 });
    const page = async () => {
      const u = new URL(`/asset/${ASSET}`, s.url);
      const res = await fetch(u, { headers: { host: u.host } });
      return { status: res.status, html: await res.text() };
    };
    try {
      expect((await page()).html).toContain('未確認事項を起票する');
      await revokeRoles(db, 'verifier-only', ['verifier']);
      const after = await page();
      expect(after.html).toContain('役割：なし');
      expect(after.html).not.toContain('未確認事項を起票する');
      await db.query(`UPDATE reviewers SET active=false WHERE reviewer_id='verifier-only'`);
      expect((await page()).status).toBe(403);
    } finally {
      await db.query(`UPDATE reviewers SET active=true WHERE reviewer_id='verifier-only'`);
      await grantRoles(db, 'verifier-only', ['verifier']);
      await new Promise((r) => s.server.close(r));
    }
  });
});
