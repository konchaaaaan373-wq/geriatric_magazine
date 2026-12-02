/**
 * 書誌カード（ADR-0015）：要約の承認を待たずに、人が原典と照合した書誌を公開版に出す。
 * カードは書誌から機械的に作り（system）、AI・人の文章を持たない。承認は中身に結びつき、書誌が変われば公開版から外れる。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../pipeline/db.ts';
import { withTx } from '../../pipeline/db.ts';
import { importWorkClinical } from '../../pipeline/import/work-clinical.ts';
import { createVersion } from '../../pipeline/editorial.ts';
import { approveCards, cardQueue, publishApproved, syncEvidenceCards } from '../../pipeline/evidence-card.ts';
import { CARD_CHECKLIST, cardAssetId } from '../../pipeline/evidence-card-content.ts';
import { recordIntegrityCandidate } from '../../pipeline/integrity.ts';
import { parsePermissionArgs, recordSourcePermission } from '../../pipeline/permissions.ts';
import { pubmedAbstractAcquisitionPermitted } from '../../pipeline/daily.ts';
import { seedAll } from '../../pipeline/seed.ts';
import { loadModel, selectForChannel } from '../../pipeline/snapshot.ts';
import { verifyPublicSnapshot } from '../../pipeline/published-snapshot.ts';
import { setPassphrase } from '../../pipeline/auth.ts';
import { startReviewServer } from '../../scripts/review-server.ts';
import { addHumanReviewer, addTestArticles, freshDb, TEST_PASSPHRASE } from './helpers.ts';

let db: Db;
let rev: string;
let target: string; // 通知のない、書誌の公開が認められた研究
const ALL_CHECKED = Object.fromEntries(CARD_CHECKLIST.map(([k]) => [k, true]));
const publicSnap = async () => selectForChannel(await loadModel(db), 'public', 'test');
const versionOf = async (assetId: string) =>
  String((await db.query(`SELECT current_version_id FROM editorial_assets WHERE asset_id=$1`, [assetId])).rows[0].current_version_id);

beforeAll(async () => {
  db = await freshDb();
  await addTestArticles(db);
  await importWorkClinical(db);
  rev = await addHumanReviewer(db);
  const m = await loadModel(db);
  target = m.evidence.find((e) => !e.retracted && !e.notice_open && m.metadataPublishable[e.source_id])!.evidence_id;
}, 60_000);
afterAll(async () => { await db.end(); });

describe('syncing cards from bibliographic data', () => {
  it('creates one system-generated card per publishable study, waiting for review, with no prose', async () => {
    const r = await syncEvidenceCards(db, 'test');
    expect(r.created.length).toBeGreaterThan(0);
    expect(r.created).toContain(cardAssetId(target));
    const v = (await db.query(`SELECT a.editorial_status, v.created_by_kind, v.body FROM editorial_assets a JOIN asset_versions v ON v.version_id=a.current_version_id WHERE a.asset_id=$1`, [cardAssetId(target)])).rows[0];
    expect(v.editorial_status).toBe('in_review');
    expect(v.created_by_kind).toBe('system');
    expect(v.body.sections).toEqual([]);
    expect(v.body.extra.card.evidence_id).toBe(target);
    expect(Object.keys(v.body.extra.card)).not.toContain('summary');
    // 2回目は何も変えない
    const again = await syncEvidenceCards(db, 'test');
    expect(again.created).toEqual([]);
    expect(again.updated).toEqual([]);
  });

  it('the database refuses AI or human prose on a card, and system versions on anything else', async () => {
    const id = cardAssetId(target);
    const card = { evidence_id: target };
    await expect(withTx(db, (tx) => createVersion(tx, { assetId: id, title: 'x', body: [], extra: { card }, evidence: [], createdByKind: 'ai' })))
      .rejects.toThrow(/created_by_kind system/);
    await expect(withTx(db, (tx) => createVersion(tx, { assetId: id, title: 'x', body: [{ heading: '', blocks: [{ type: 'paragraphs', text: ['AI の要約'] }] }], extra: { card }, evidence: [], createdByKind: 'system' })))
      .rejects.toThrow(/no prose sections/);
    const art = (await db.query(`SELECT asset_id FROM editorial_assets WHERE asset_kind='article' LIMIT 1`)).rows[0].asset_id;
    await expect(withTx(db, (tx) => createVersion(tx, { assetId: art, title: 'x', body: [], evidence: [], createdByKind: 'system' })))
      .rejects.toThrow(/only evidence cards may be system-generated/);
  });
});

describe('approving and publishing cards', () => {
  it('needs every checklist item and the version the reviewer saw; a reviewer without the role is refused by the DB', async () => {
    const id = cardAssetId(target);
    const v = await versionOf(id);
    await expect(approveCards(db, rev, [{ assetId: id, expectedVersionId: v }], { ...ALL_CHECKED, topics_appropriate: false })).rejects.toThrow(/すべての確認/);
    const stale = await approveCards(db, rev, [{ assetId: id, expectedVersionId: '0' }], ALL_CHECKED);
    expect(stale.failed[0]!.error).toMatch(/開き直して/);
    await addHumanReviewer(db, 'card-publisher-only', ['publisher']);
    const norole = await approveCards(db, 'card-publisher-only', [{ assetId: id, expectedVersionId: v }], ALL_CHECKED);
    expect(norole.failed[0]!.error).toMatch(/medical_reviewer/);
  });

  it('an approved and published card puts the study in the public snapshot with bibliographic data only', async () => {
    expect((await publicSnap()).evidence.map((e) => e.evidence_id)).not.toContain(target);
    const id = cardAssetId(target);
    const r = await approveCards(db, rev, [{ assetId: id, expectedVersionId: await versionOf(id) }], ALL_CHECKED);
    expect(r).toEqual({ ok: [id], failed: [] });
    const q = await cardQueue(db);
    expect(q.find((x) => x.asset_id === id)?.editorial_status).toBe('approved');
    const pub = await publishApproved(db, rev, { kinds: ['evidence_card'] });
    expect(pub.ok).toEqual([id]);
    const snap = await publicSnap();
    const e = snap.evidence.find((x) => x.evidence_id === target)!;
    expect(e).toBeDefined();
    expect(e.card).toMatchObject({ human_approved: true });
    expect(e.summary).toBeNull();
    expect(Object.values(e.fields).every((f) => f.human_verified)).toBe(true);
    expect(e.outcomes.every((o) => o.human_verified)).toBe(true);
    expect(e.title_ja).toBeNull(); // 訳題は人が確認したものだけ
    expect(verifyPublicSnapshot(snap)).toEqual([]);
    // 他の研究（カード未承認）は出ない
    expect(snap.evidence.map((x) => x.evidence_id)).toEqual([target]);
  });

  it('when the bibliographic data changes, the study leaves the public snapshot until the new card is approved', async () => {
    const id = cardAssetId(target);
    await db.query(`UPDATE records SET title_original = title_original || ' [corrected]' WHERE evidence_id=$1`, [target]);
    expect((await publicSnap()).evidence.map((e) => e.evidence_id)).not.toContain(target);
    const r = await syncEvidenceCards(db, 'test');
    expect(r.updated).toEqual([id]);
    const item = (await cardQueue(db)).find((x) => x.asset_id === id)!;
    expect(item.editorial_status).toBe('in_review');
    expect(item.live_differs).toBe(true);
    expect(item.card.title_original).toMatch(/\[corrected\]$/);
    await approveCards(db, rev, [{ assetId: id, expectedVersionId: item.version_id }], ALL_CHECKED);
    await publishApproved(db, rev, { assetIds: [id] });
    const e = (await publicSnap()).evidence.find((x) => x.evidence_id === target)!;
    expect(e.title_original).toMatch(/\[corrected\]$/);
    expect(e.card?.version_no).toBe(2);
  });

  it('a correction notice holds the card and keeps the study out of the public snapshot', async () => {
    await recordIntegrityCandidate(db, target, 'correction', 'test', '合成の訂正通知');
    expect((await publicSnap()).evidence.map((e) => e.evidence_id)).not.toContain(target);
    const st = (await db.query(`SELECT editorial_status FROM editorial_assets WHERE asset_id=$1`, [cardAssetId(target)])).rows[0].editorial_status;
    expect(st).toBe('needs_recheck');
    // 承認し直しても、通知を裁定するまでは公開できない（DB）
    const id = cardAssetId(target);
    await approveCards(db, rev, [{ assetId: id, expectedVersionId: await versionOf(id) }], ALL_CHECKED);
    const pub = await publishApproved(db, rev, { assetIds: [id] });
    expect(pub.failed[0]!.error).toMatch(/unresolved correction/);
  });
});

describe('the workbench card screen', () => {
  it('lists cards with links to the source, and approves and publishes the selected ones', async () => {
    await setPassphrase(db, rev, TEST_PASSPHRASE);
    const s = await startReviewServer({ db, reviewerId: rev, passphrase: TEST_PASSPHRASE, port: 0 });
    const u = new URL(s.url);
    const call = async (method: 'GET' | 'POST', path: string, body?: URLSearchParams) => {
      const res = await fetch(new URL(path, s.url), { method, redirect: 'manual', headers: { host: u.host, ...(body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) }, ...(body ? { body: body.toString() } : {}) });
      return { status: res.status, body: await res.text(), location: decodeURIComponent(res.headers.get('location') ?? '') };
    };
    try {
      const waiting = (await cardQueue(db)).filter((x) => x.editorial_status === 'in_review').slice(0, 2);
      expect(waiting).toHaveLength(2);
      const page = await call('GET', '/cards');
      expect(page.status).toBe(200);
      for (const w of waiting) expect(page.body).toContain(`value="${w.asset_id}:${w.version_id}"`);
      expect(page.body).toContain('https://pubmed.ncbi.nlm.nih.gov/');
      expect((await call('GET', '/')).body).toContain('書誌カードを確認する');

      const approve = new URLSearchParams({ csrf: s.csrf, op: 'cards_approve', back: '/cards' });
      for (const w of waiting) approve.append('card', `${w.asset_id}:${w.version_id}`);
      for (const [k] of CARD_CHECKLIST) approve.append(k, '1');
      const a = await call('POST', '/action', approve);
      expect(a.status).toBe(303);
      expect(a.location).toContain('承認 2 件');

      const publish = new URLSearchParams({ csrf: s.csrf, op: 'cards_publish', back: '/cards' });
      for (const w of waiting) publish.append('card', `${w.asset_id}:${w.version_id}`);
      const p = await call('POST', '/action', publish);
      expect(p.location).toContain('公開 2 件');
      const ids = (await publicSnap()).evidence.map((e) => e.evidence_id);
      for (const w of waiting) expect(ids).toContain(w.evidence_id);
    } finally {
      await new Promise((r) => s.server.close(r));
    }
  });
});

describe('recording a source permission (abstract use decided by the owner, 2026-12-01)', () => {
  it('records the decision with the reviewer and a reason; needs the rights role; rejects unknown values', async () => {
    expect(await pubmedAbstractAcquisitionPermitted(db)).toBe(false);
    expect(() => parsePermissionArgs(['acquire=maybe'])).toThrow(/不明な値/);
    expect(() => parsePermissionArgs(['color=red'])).toThrow(/不明な項目/);
    const { values, evidenceUrl } = parsePermissionArgs(['acquire=conditional', 'store=conditional', 'ai_process=conditional', 'publish=denied', 'evidence_url=https://www.ncbi.nlm.nih.gov/home/about/policies/']);
    await expect(recordSourcePermission(db, { sourceId: 'DB-PUBMED', dataKind: 'abstract', reviewerId: 'card-publisher-only', values, evidenceUrl, note: '試験' }))
      .rejects.toThrow(/rights_reviewer/);
    await expect(recordSourcePermission(db, { sourceId: 'DB-PUBMED', dataKind: 'abstract', reviewerId: rev, values, evidenceUrl, note: ' ' })).rejects.toThrow(/理由/);
    const r = await recordSourcePermission(db, { sourceId: 'DB-PUBMED', dataKind: 'abstract', reviewerId: rev, values, evidenceUrl, note: '内部保存と AI 下書きのみ。公開しない' });
    expect(r).toMatchObject({ acquire: 'conditional', store: 'conditional', ai_process: 'conditional', publish: 'denied', approved_by: rev });
    expect(await pubmedAbstractAcquisitionPermitted(db)).toBe(true);
    const a = (await db.query(`SELECT detail FROM audit_events WHERE action='record_source_permission' ORDER BY audit_id DESC LIMIT 1`)).rows[0].detail;
    expect(a.note).toMatch(/公開しない/);
  });
});

describe('re-running the seed (db:seed / setup:local) keeps human decisions on source permissions', () => {
  it('does not reset a recorded decision to the seed defaults', async () => {
    const perm = async (src: string, kind: string) => (await db.query(`SELECT acquire, store, publish, approved_by FROM source_permissions WHERE source_id=$1 AND data_kind=$2`, [src, kind])).rows[0];
    // 人が PubMed の書誌の公開を止め、J-STAGE を許可したとする
    await recordSourcePermission(db, { sourceId: 'DB-PUBMED', dataKind: 'metadata', reviewerId: rev, values: { publish: 'denied' }, note: '試験：公開を止める' });
    await recordSourcePermission(db, { sourceId: 'GL-NICE', dataKind: 'metadata', reviewerId: rev, values: { acquire: 'allowed', store: 'allowed' }, note: '試験：取得を許可' });
    await seedAll(db, { log: () => {} });
    await seedAll(db, { log: () => {} });
    expect(await perm('DB-PUBMED', 'metadata')).toMatchObject({ publish: 'denied', approved_by: rev });
    expect(await perm('GL-NICE', 'metadata')).toMatchObject({ acquire: 'allowed', store: 'allowed', approved_by: rev });
    expect(await perm('DB-PUBMED', 'abstract')).toMatchObject({ acquire: 'conditional', approved_by: rev }); // 先の試験で記録した判断
    // 判断のない行には初期値が入る
    expect(await perm('GL-MINDS', 'metadata')).toMatchObject({ acquire: 'denied', approved_by: null });
  });
});

describe('approve and publish in one step (one reviewer holds both roles)', () => {
  it('publishes the approved cards right away when asked', async () => {
    const s = await startReviewServer({ db, reviewerId: rev, passphrase: TEST_PASSPHRASE, port: 0 });
    const u = new URL(s.url);
    try {
      const w = (await cardQueue(db)).find((x) => x.editorial_status === 'in_review')!;
      expect((await (await fetch(new URL('/cards', s.url), { headers: { host: u.host } })).text())).toContain('name="publish_now"');
      const body = new URLSearchParams({ csrf: s.csrf, op: 'cards_approve', back: '/cards', card: `${w.asset_id}:${w.version_id}`, publish_now: '1' });
      for (const [k] of CARD_CHECKLIST) body.append(k, '1');
      const res = await fetch(new URL('/action', s.url), { method: 'POST', redirect: 'manual', headers: { host: u.host, 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString() });
      expect(decodeURIComponent(res.headers.get('location') ?? '')).toContain('公開 1 件');
      // 公開の記録ができた（直前の試験で PubMed の書誌の公開を止めたため、公開版のスナップショットには出ない＝利用条件のゲートどおり）
      expect((await db.query(`SELECT 1 FROM live_assets WHERE asset_id=$1`, [w.asset_id])).rowCount).toBe(1);
    } finally {
      await new Promise((r) => s.server.close(r));
    }
  });
});
