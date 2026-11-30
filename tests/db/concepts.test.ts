/**
 * 基本概念（ADR-0012）の正本モデル・取込・監修作業台・公開ゲートを実DBで確かめる。
 * データは医学的意味を持たない模式（tests/unit/reference-fixture.ts を拡張）。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { request } from 'node:http';
import type { Server } from 'node:http';
import type { Db } from '../../pipeline/db.ts';
import { importReferenceBundle } from '../../pipeline/reference/import.ts';
import { correctCriterion, decideRights, removeCriterion, unverifyCriterion, verifyCriterion, criteriaOf } from '../../pipeline/review/concepts.ts';
import { approveAsset, resolveIssue, submitAsset } from '../../pipeline/review/actions.ts';
import { assetDetail, reviewQueue } from '../../pipeline/review/model.ts';
import { publish, recordReview } from '../../pipeline/editorial.ts';
import { loadModel, selectForChannel } from '../../pipeline/snapshot.ts';
import { verifyPublicSnapshot } from '../../pipeline/published-snapshot.ts';
import { recordIntegrityCandidate, dismissIntegrity } from '../../pipeline/integrity.ts';
import { startReviewServer } from '../../scripts/review-server.ts';
import { referenceSpecimen } from '../fixtures/reference-specimen.ts';
import { addHumanReviewer, freshDb, TEST_PASSPHRASE } from './helpers.ts';
import { setPassphrase } from '../../pipeline/auth.ts';

let db: Db;
let rev: string;
const ASSET = 'reference-specimen-page';
const CONCEPT = 'specimen-page';
const ALL = { source_checked: true, numbers_checked: true, wording_checked: true, applicability_checked: true };

const bundle = referenceSpecimen;

async function crit(key: string) {
  return (await criteriaOf(db, CONCEPT)).find((c) => c.criterion_key === key)!;
}
async function assetState() {
  return (await db.query(`SELECT editorial_status, hold_reason FROM editorial_assets WHERE asset_id=$1`, [ASSET])).rows[0] as { editorial_status: string; hold_reason: string | null };
}
async function isLive() {
  return ((await db.query(`SELECT 1 FROM live_assets WHERE asset_id=$1`, [ASSET])).rowCount ?? 0) > 0;
}

beforeAll(async () => {
  db = await freshDb();
  rev = await addHumanReviewer(db);
}, 120_000);
afterAll(async () => { await db?.end(); });

describe('work-reference/1 import', () => {
  it('imports concepts, unverified AI criteria, pending rights and a draft reference page; never into outcomes', async () => {
    const outcomesBefore = (await db.query(`SELECT count(*)::int AS n FROM outcomes`)).rows[0].n;
    const r = await importReferenceBundle(db, bundle());
    expect(r).toMatchObject({ concepts: 1, versions: 1, criteria: { written: 3, keptHuman: 0 } });
    expect((await db.query(`SELECT count(*)::int AS n FROM outcomes`)).rows[0].n).toBe(outcomesBefore);
    const rows = await criteriaOf(db, CONCEPT);
    expect(rows.every((c) => c.data_status === 'not_verified' && c.extracted_by_kind === 'ai' && c.verified_by === null)).toBe(true);
    expect((await crit('specimen-criterion-b')).check_scope).toBe('official_summary');
    const rights = await db.query(`SELECT status, proposal FROM record_rights ORDER BY evidence_id`);
    expect(rights.rows.map((x) => x.status)).toEqual(['pending', 'pending']);
    expect(rights.rows[1].proposal.status).toBe('link_only'); // 見立ては proposal。判断ではない
    const a = await db.query(`SELECT a.asset_kind, a.editorial_status, v.created_by_kind, v.ai_run_id FROM editorial_assets a JOIN asset_versions v ON v.version_id=a.current_version_id WHERE a.asset_id=$1`, [ASSET]);
    expect(a.rows[0]).toMatchObject({ asset_kind: 'reference_page', editorial_status: 'draft', created_by_kind: 'ai' });
    expect(a.rows[0].ai_run_id).not.toBeNull();
    const q = await db.query(`SELECT severity FROM review_issues WHERE asset_id=$1 AND category='reference_review_question'`, [ASSET]);
    expect(q.rows).toEqual([{ severity: 'blocking' }]);
  });

  it('is idempotent and reuses records by identifier', async () => {
    const r = await importReferenceBundle(db, bundle());
    expect(r).toMatchObject({ concepts: 0, versions: 0, issues: 0, rightsProposals: 0, ingestion: { inserted: 0, duplicates: 2 } });
    expect((await criteriaOf(db, CONCEPT)).length).toBe(3);
  });

  it('rejects bundles that carry approvals or verifications', async () => {
    const b = bundle() as unknown as { pages: { criteria: Record<string, unknown>[] }[] };
    b.pages[0]!.criteria[0]!['verified_by'] = 'someone';
    await expect(importReferenceBundle(db, b)).rejects.toThrow(/cannot carry approval/);
  });
});

describe('approval gate for reference pages (enforced by the DB)', () => {
  it('blocks approval while criteria are unverified, rights are pending or review questions are open', async () => {
    await submitAsset(db, { actorId: rev, assetId: ASSET });
    // 作業台を通らない承認（CLI・SQL 相当）も DB が拒否する
    await expect(recordReview(db, { assetId: ASSET, reviewerId: rev, action: 'approve' })).rejects.toThrow(/criteria not human-verified[\s\S]*rights not decided|open blocking review issue/);
    const d = (await assetDetail(db, ASSET))!;
    expect(d.reference!.blockers.join(' ')).toMatch(/criteria not human-verified as reported: specimen-criterion, specimen-criterion-b, specimen-criterion-gap/);
    expect(d.reference!.blockers.join(' ')).toMatch(/rights not decided/);
  });

  it('refuses to verify a numeric criterion with a missing boundary; correction must supply it with a locator', async () => {
    const gap = await crit('specimen-criterion-gap');
    await expect(verifyCriterion(db, { reviewerId: rev, criterionId: gap.criterion_id, expectedHash: gap.row_hash })).rejects.toThrow(/未確認/);
    // DB の CHECK も同じ規則（作業台を通らない更新）
    await expect(db.query(`UPDATE concept_criteria SET verified_by=$1, verified_at=now(), data_status='reported' WHERE criterion_id=$2`, [rev, gap.criterion_id])).rejects.toThrow(/concept_criteria_verified_boundary/);
    await expect(correctCriterion(db, { reviewerId: rev, criterionId: gap.criterion_id, expectedHash: gap.row_hash, patch: { comparator: '>=', value: 3 }, sourceUrl: 'https://example.org/reference-specimen-b', locator: '模式表3' }))
      .rejects.toThrow(/単位/);
    const fixed = await correctCriterion(db, { reviewerId: rev, criterionId: gap.criterion_id, expectedHash: gap.row_hash, patch: { comparator: '>=', value: 3, unit: '模式単位' }, sourceUrl: 'https://example.org/reference-specimen-b', locator: '模式表3' });
    expect(fixed).toMatchObject({ verified_by: rev, data_status: 'reported', extracted_by_kind: 'human', comparator: '>=', value: 3 });
    const ev = await db.query(`SELECT action, locator FROM verification_events WHERE target_kind='criterion' AND criterion_id=$1`, [gap.criterion_id]);
    expect(ev.rows).toEqual([{ action: 'correct', locator: '模式表3' }]);
  });

  it('rejects stale forms and non-reviewers', async () => {
    const c = await crit('specimen-criterion');
    await expect(verifyCriterion(db, { reviewerId: rev, criterionId: c.criterion_id, expectedHash: 'stale' })).rejects.toThrow(/変更されています/);
    await expect(verifyCriterion(db, { reviewerId: 'ai-bot', criterionId: c.criterion_id, expectedHash: c.row_hash })).rejects.toThrow(/active human reviewer|violates foreign key/);
  });

  it('approves only after criteria, rights and review questions are settled', async () => {
    for (const key of ['specimen-criterion', 'specimen-criterion-b']) {
      const c = await crit(key);
      await verifyCriterion(db, { reviewerId: rev, criterionId: c.criterion_id, expectedHash: c.row_hash });
    }
    await expect(decideRights(db, { reviewerId: rev, evidenceId: (await crit('specimen-criterion')).evidence_id, status: 'cc_by', note: '' })).rejects.toThrow(/理由/);
    await expect(decideRights(db, { reviewerId: rev, evidenceId: (await crit('specimen-criterion')).evidence_id, status: 'cc_by', note: '模式' })).rejects.toThrow(/根拠の URL/);
    for (const key of ['specimen-criterion', 'specimen-criterion-b']) {
      await decideRights(db, { reviewerId: rev, evidenceId: (await crit(key)).evidence_id, status: 'link_only', note: '書誌とリンク・独自の説明だけを載せる（試験）' });
    }
    await expect(recordReview(db, { assetId: ASSET, reviewerId: rev, action: 'approve' })).rejects.toThrow(/open blocking review issue/);
    const q = (await db.query(`SELECT issue_id FROM review_issues WHERE asset_id=$1 AND category='reference_review_question'`, [ASSET])).rows[0].issue_id;
    await resolveIssue(db, { reviewerId: rev, issueId: Number(q), status: 'resolved', resolution: '原典へ移動できることを確認した（試験）' });
    expect((await assetDetail(db, ASSET))!.reference!.blockers).toEqual([]);
    const v = (await assetDetail(db, ASSET))!.header.version_no;
    await approveAsset(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: v, checklist: ALL });
    await publish(db, ASSET, rev);
    expect(await isLive()).toBe(true);
  });

  it('puts the live page and its verified criteria into the public snapshot', async () => {
    const snap = selectForChannel(await loadModel(db), 'public');
    expect(snap.concepts!.map((c) => c.concept_id)).toEqual([CONCEPT]);
    expect(snap.concepts![0]!.criteria.every((k) => k.human_verified)).toBe(true);
    expect(verifyPublicSnapshot(snap)).toEqual([]);
  });
});

describe('changes after approval hold the page', () => {
  it('invalidates the verification and holds the page when a verified value changes outside the workbench', async () => {
    const c = await crit('specimen-criterion-b');
    await db.query(`UPDATE concept_criteria SET value = 15 WHERE criterion_id=$1`, [c.criterion_id]);
    const after = await crit('specimen-criterion-b');
    expect(after).toMatchObject({ verified_by: null, data_status: 'not_verified' });
    expect(await assetState()).toMatchObject({ editorial_status: 'needs_recheck' });
    expect(await isLive()).toBe(false);
    const snap = selectForChannel(await loadModel(db), 'public');
    expect(snap.concepts ?? []).toEqual([]);
    const audit = await db.query(`SELECT count(*)::int AS n FROM audit_events WHERE action='verification_invalidated' AND target=$1`, [`criterion:${c.criterion_id}`]);
    expect(audit.rows[0].n).toBe(1);
  });

  it('requires re-verification and a fresh approval to go live again', async () => {
    const c = await crit('specimen-criterion-b');
    await correctCriterion(db, { reviewerId: rev, criterionId: c.criterion_id, expectedHash: c.row_hash, patch: { value: 14 }, sourceUrl: 'https://example.org/reference-specimen-b', locator: '模式表2' });
    await submitAsset(db, { actorId: rev, assetId: ASSET });
    await approveAsset(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: (await assetDetail(db, ASSET))!.header.version_no, checklist: ALL });
    await publish(db, ASSET, rev);
    expect(await isLive()).toBe(true);
  });

  it('holds the page when a cited source receives a correction notice, and blocks approval until it is adjudicated', async () => {
    const src = (await crit('specimen-criterion-b')).evidence_id;
    const id = await recordIntegrityCandidate(db, src, 'correction', 'manual', '模式の訂正通知（試験）');
    expect(await isLive()).toBe(false);
    expect(await assetState()).toMatchObject({ editorial_status: 'needs_recheck' });
    await submitAsset(db, { actorId: rev, assetId: ASSET });
    await expect(recordReview(db, { assetId: ASSET, reviewerId: rev, action: 'approve' })).rejects.toThrow(/open or confirmed correction\/retraction notice/);
    await dismissIntegrity(db, id, rev, '模式：この出典には当たらない（試験）');
    await approveAsset(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: (await assetDetail(db, ASSET))!.header.version_no, checklist: ALL });
    await publish(db, ASSET, rev);
    expect(await isLive()).toBe(true);
  });

  it('holds the page when a rights decision changes or a criterion is unverified or removed', async () => {
    const src = (await crit('specimen-criterion')).evidence_id;
    await decideRights(db, { reviewerId: rev, evidenceId: src, status: 'cc_by', basisUrl: 'https://example.org/reference-specimen', note: 'ライセンスを確認した（試験）' });
    expect(await isLive()).toBe(false);
    expect((await assetState()).hold_reason).toMatch(/rights changed/);

    const c = await crit('specimen-criterion');
    await unverifyCriterion(db, { reviewerId: rev, criterionId: c.criterion_id, expectedHash: c.row_hash, note: '再確認のため（試験）' });
    expect((await assetState()).hold_reason).toMatch(/criterion changed/);

    const gap = await crit('specimen-criterion-gap');
    await removeCriterion(db, { reviewerId: rev, criterionId: gap.criterion_id, expectedHash: gap.row_hash, note: '重複のため（試験）' });
    expect((await assetState()).hold_reason).toMatch(/criterion removed/);
    const ev = await db.query(`SELECT action, criterion_id, concept_id FROM verification_events WHERE action='remove'`);
    expect(ev.rows).toEqual([{ action: 'remove', criterion_id: null, concept_id: CONCEPT }]);
  });

  it('re-import keeps human-corrected rows and restores removed AI rows as unverified', async () => {
    const r = await importReferenceBundle(db, bundle());
    // specimen-criterion-gap は人が削除したので AI の行として戻る。specimen-criterion-b は人の修正なので上書きしない
    expect(r.criteria.keptHuman).toBe(1);
    expect(await crit('specimen-criterion-b')).toMatchObject({ extracted_by_kind: 'human', value: 14 });
    expect(await crit('specimen-criterion-gap')).toMatchObject({ extracted_by_kind: 'ai', verified_by: null, comparator: null });
  });
});

describe('DB constraints independent of the workbench', () => {
  it('rejects rights decisions without a reviewer or reason, and verifications by inactive reviewers', async () => {
    const src = (await crit('specimen-criterion')).evidence_id;
    await expect(db.query(`UPDATE record_rights SET status='link_only', decided_by=NULL, decided_at=NULL WHERE evidence_id=$1`, [src])).rejects.toThrow(/check constraint/);
    await db.query(`INSERT INTO reviewers (reviewer_id, display_name, active) VALUES ('rev-inactive','休止中',false)`);
    const c = await crit('specimen-criterion');
    await expect(db.query(`UPDATE concept_criteria SET verified_by='rev-inactive', verified_at=now(), data_status='reported' WHERE criterion_id=$1`, [c.criterion_id])).rejects.toThrow(/active human reviewer/);
  });

  it('does not allow a reference page without a concept, or two professional pages for one concept', async () => {
    await expect(db.query(`INSERT INTO editorial_assets (asset_id, asset_kind, audience, slug) VALUES ('x-ref','reference_page','professional','x-ref')`)).rejects.toThrow(/reference_page_concept/);
    await expect(db.query(`INSERT INTO editorial_assets (asset_id, asset_kind, audience, slug, concept_id) VALUES ('x-ref2','reference_page','professional','x-ref2',$1)`, [CONCEPT])).rejects.toThrow(/one_reference_page/);
  });
});

describe('review workbench pages', () => {
  let server: Server;
  let base: string;
  beforeAll(async () => {
    await setPassphrase(db, rev, TEST_PASSPHRASE);
    const s = await startReviewServer({ db, reviewerId: rev, passphrase: TEST_PASSPHRASE, port: 0 });
    server = s.server;
    base = s.url;
  });
  afterAll(async () => { await new Promise((r) => server.close(r)); });

  const get = (path: string) => new Promise<{ status: number; body: string }>((resolve, reject) => {
    const u = new URL(path, base);
    request({ host: u.hostname, port: u.port, path: u.pathname, headers: { host: u.host } }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
    }).on('error', reject).end();
  });

  it('lists the reference page and renders criteria, rights and blockers', async () => {
    const q = await reviewQueue(db);
    expect(q.assets.some((a) => a.asset_id === ASSET && a.asset_kind === 'reference_page')).toBe(true);
    const r = await get(`/asset/${ASSET}`);
    expect(r.status).toBe(200);
    expect(r.body).toContain('版別の基準');
    expect(r.body).toContain('引用文献の利用条件');
    expect(r.body).toContain('承認の前提（DB が確かめる）');
    expect(r.body).toContain('境界未確認');
    expect(r.body).toContain('≤ 14 模式単位'); // 人の修正は残り、削除後に再取込された行は境界未確認
  });
});
