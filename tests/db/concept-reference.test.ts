import { request } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startReviewServer } from '../../scripts/review-server.ts';
import type { Db } from '../../pipeline/db.ts';
import { publish } from '../../pipeline/editorial.ts';
import { importReferenceBundle, assertPrivateInput } from '../../pipeline/import/reference.ts';
import {
  approveConcept, checkConceptItem, conceptDetail, conceptQueue, decideSourceRights, reviseConceptText, reviseCriterion, submitConcept,
} from '../../pipeline/concept/review.ts';
import { loadModel, selectForChannel } from '../../pipeline/snapshot.ts';
import { verifyPublicSnapshot } from '../../pipeline/published-snapshot.ts';
import { referenceFixture } from '../unit/reference-fixture.ts';
import { addHumanReviewer, freshDb, TEST_PASSPHRASE } from './helpers.ts';
import { setPassphrase } from '../../pipeline/auth.ts';

const ASSET = 'concept-specimen-page';
const ALL = { items_checked: true, editions_checked: true, rights_checked: true, wording_checked: true };

async function verifyAll(db: Db, reviewerId: string) {
  const d = (await conceptDetail(db, ASSET))!;
  for (const i of d.items) if (!i.verified) await checkConceptItem(db, { reviewerId, assetId: ASSET, expectedVersionNo: d.header.version_no, itemId: i.id, action: 'verify', locator: '模式表' });
}

describe('concept reference (ADR-0012)', () => {
  let db: Db;
  let rev: string;
  beforeAll(async () => {
    db = await freshDb({ seed: false });
    rev = await addHumanReviewer(db);
    await db.query(`INSERT INTO reviewers (reviewer_id, display_name) VALUES ('rev-other', '別のレビュアー')`);
  });
  afterAll(async () => { await db.end(); });

  it('refuses bundles inside tracked directories', () => {
    expect(() => assertPrivateInput('data/reference.json')).toThrow(/outside the repository/);
    expect(() => assertPrivateInput('private-reference/x.json')).not.toThrow();
    expect(() => assertPrivateInput('/tmp/elsewhere/x.json')).not.toThrow();
  });

  it('imports as an AI draft with sources pending a human rights decision', async () => {
    const r = await importReferenceBundle(db, referenceFixture(), 'test');
    expect(r).toMatchObject({ sources: 1, concepts: 1, versions: 1 });
    const again = await importReferenceBundle(db, referenceFixture(), 'test');
    expect(again.versions).toBe(0);
    const d = (await conceptDetail(db, ASSET))!;
    expect(d.header).toMatchObject({ created_by_kind: 'ai', version_no: 1, editorial_status: 'draft' });
    expect(d.items.map((i) => i.kind)).toEqual(['definition', 'paragraph', 'timeline', 'criterion']);
    expect(d.sources[0]!.rights_decision).toBe('pending');
    expect(d.blockers.some((b) => b.kind === 'rights_pending')).toBe(true);
    const q = await conceptQueue(db);
    expect(q[0]).toMatchObject({ asset_id: ASSET, items: 4, verified: 0 });
  });

  it('cannot approve or publish before every item is checked and rights are decided', async () => {
    await submitConcept(db, { actorId: rev, assetId: ASSET });
    await expect(approveConcept(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: 1, checklist: ALL })).rejects.toThrow(/承認できません/);
    // アプリを迂回しても DB が拒否する
    const v = (await db.query(`SELECT current_version_id, (SELECT content_hash FROM asset_versions WHERE version_id=current_version_id) h FROM editorial_assets WHERE asset_id=$1`, [ASSET])).rows[0];
    await expect(db.query(`INSERT INTO review_events (asset_id, version_id, content_hash, reviewer_id, action) VALUES ($1,$2,$3,$4,'approve')`, [ASSET, v.current_version_id, v.h, rev]))
      .rejects.toThrow(/cannot approve concept/);
  });

  it('requires a locator to verify and a reason otherwise; checks are append-only', async () => {
    await expect(checkConceptItem(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: 1, itemId: 'specimen-criterion', action: 'verify', locator: ' ' })).rejects.toThrow(/該当箇所/);
    await expect(checkConceptItem(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: 1, itemId: 'nope', action: 'verify', locator: 'x' })).rejects.toThrow(/not in version/);
    await checkConceptItem(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: 1, itemId: 'specimen-criterion', action: 'verify', locator: '模式表' });
    await expect(db.query(`UPDATE concept_item_checks SET locator='x'`)).rejects.toThrow(/append-only/);
    await expect(db.query(`INSERT INTO concept_item_checks (asset_id, version_id, item_id, item_hash, action, reviewer_id, locator)
      SELECT $1, current_version_id, 'specimen-definition', '', 'verify', 'ai-bot', 'x' FROM editorial_assets WHERE asset_id=$1`, [ASSET])).rejects.toThrow();
  });

  it('approves only after all items are verified and rights approved, then publishes into the public snapshot', async () => {
    await verifyAll(db, rev);
    await expect(approveConcept(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: 1, checklist: ALL })).rejects.toThrow(/利用判断のない原典 1/);
    await expect(decideSourceRights(db, { reviewerId: rev, sourceKey: 'specimen-source', decision: 'approved_for_summary', note: ' ' })).rejects.toThrow(/根拠/);
    await decideSourceRights(db, { reviewerId: rev, sourceKey: 'specimen-source', decision: 'approved_for_summary', note: '模式。CC BY の確認' });
    await expect(approveConcept(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: 1, checklist: { ...ALL, rights_checked: false } })).rejects.toThrow(/承認の前に/);
    await approveConcept(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: 1, checklist: ALL });
    await publish(db, ASSET, rev);
    const pub = selectForChannel(await loadModel(db), 'public');
    expect(pub.concepts.map((c) => c.asset_id)).toEqual([ASSET]);
    expect(pub.concepts[0]!.human_approved).toBe(true);
    expect(pub.concept_sources.map((s) => s.source_key)).toEqual(['specimen-source']);
    expect(verifyPublicSnapshot(pub)).toEqual([]);
  });

  it('revoking a verification on a published concept holds it and removes it from the public snapshot', async () => {
    // 公開中の第1版に対して、照合を取り消す → 保留・公開から外れる → 照合し直して再承認・再公開
    await checkConceptItem(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: 1, itemId: 'specimen-criterion', action: 'mismatch', note: '模式：表の値と違う' });
    let a = (await db.query(`SELECT editorial_status, hold_reason FROM editorial_assets WHERE asset_id=$1`, [ASSET])).rows[0];
    expect(a.editorial_status).toBe('needs_recheck');
    expect(a.hold_reason).toMatch(/specimen-criterion mismatch/);
    expect(selectForChannel(await loadModel(db), 'public').concepts).toEqual([]);
    await expect(publish(db, ASSET, rev)).rejects.toThrow();
    await db.query(`UPDATE review_issues SET status='resolved', resolved_by=$2, resolved_at=now(), resolution='模式：照合し直した' WHERE asset_id=$1 AND status='open' AND severity='blocking'`, [ASSET, rev]);
    await checkConceptItem(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: 1, itemId: 'specimen-criterion', action: 'verify', locator: '模式表' });
    await submitConcept(db, { actorId: rev, assetId: ASSET });
    await approveConcept(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: 1, checklist: ALL });
    await publish(db, ASSET, rev);
    a = (await db.query(`SELECT editorial_status, hold_reason FROM editorial_assets WHERE asset_id=$1`, [ASSET])).rows[0];
    expect(a).toEqual({ editorial_status: 'published', hold_reason: null });
    expect(selectForChannel(await loadModel(db), 'public').concepts.map((c) => c.asset_id)).toEqual([ASSET]);
  });

  it('refuses to link a source whose PMID matches a record but whose DOI contradicts it', async () => {
    await db.query(`INSERT INTO records (evidence_id, document_type, title_original) VALUES ('GME-999901','journal_article','identifier conflict fixture')`);
    await db.query(`INSERT INTO identifiers (evidence_id, id_type, value_normalized, value_raw) VALUES
      ('GME-999901','pmid','99999901','99999901'), ('GME-999901','doi','10.9999/fixture.a','10.9999/fixture.a')`);
    try {
      const b = referenceFixture();
      b.sources[0]!.pmid = '99999901';
      b.sources[0]!.doi = '10.9999/fixture.b';
      await expect(importReferenceBundle(db, b)).rejects.toThrow(/DOI 10\.9999\/fixture\.b conflicts with GME-999901/);
      // 逆向き（DOI 一致・PMID 不一致）も拒む
      b.sources[0]!.pmid = '99999902';
      b.sources[0]!.doi = '10.9999/fixture.a';
      await expect(importReferenceBundle(db, b)).rejects.toThrow(/PMID 99999902 conflicts with GME-999901/);
      // 取込は全体が取り消され、原典は元のまま
      const src = (await db.query(`SELECT evidence_id FROM reference_sources WHERE source_key=$1`, [b.sources[0]!.id])).rows[0];
      expect(src?.evidence_id ?? null).toBeNull();
    } finally {
      await db.query(`DELETE FROM identifiers WHERE evidence_id='GME-999901'`);
      await db.query(`DELETE FROM records WHERE evidence_id='GME-999901'`);
    }
  });

  it('editing a criterion creates a human version, invalidates approval and carries over unchanged checks only', async () => {
    const v = await reviseCriterion(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: 1, itemId: 'specimen-criterion', patch: { value: 13 } });
    expect(v?.versionNo).toBe(2);
    const d = (await conceptDetail(db, ASSET))!;
    expect(d.header).toMatchObject({ created_by_kind: 'human', editorial_status: 'draft' });
    expect(d.items.filter((i) => i.verified).map((i) => i.id).sort()).toEqual(['specimen-definition', 'specimen-page-timeline-1', 'specimen-paragraph']);
    expect(d.versions[0]!.diff.changed).toEqual(['specimen-criterion']);
    expect(d.previous.get('specimen-criterion')).toBeTruthy();
    // 公開中の版（第1版）は承認が有効なまま残る。新しい版は承認されるまで公開に出ない
    const pub = selectForChannel(await loadModel(db), 'public');
    expect(pub.concepts[0]!.version_no).toBe(1);
    // 古い版の番号での操作は衝突
    await expect(reviseConceptText(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: 1, itemId: 'specimen-paragraph', text: 'x' })).rejects.toThrow(/更新されています/);
  });

  it('a change of source edition invalidates verifications, resets the rights decision and holds the concept', async () => {
    await verifyAll(db, rev);
    expect((await conceptDetail(db, ASSET))!.blockers).toEqual([]);
    const b = referenceFixture();
    b.sources[0]!.edition = '模式版 第2版';
    await importReferenceBundle(db, b, 'test');
    const d = (await conceptDetail(db, ASSET))!;
    expect(d.header.version_no).toBe(2); // 人の版は上書きしない
    expect(d.header.editorial_status).toBe('needs_recheck');
    expect(d.sources[0]!.rights_decision).toBe('pending');
    expect(d.items.every((i) => !i.verified)).toBe(true);
    const pub = selectForChannel(await loadModel(db), 'public');
    expect(pub.concepts).toEqual([]);
  });

  it('only active humans can decide rights', async () => {
    await expect(decideSourceRights(db, { reviewerId: 'rev-missing', sourceKey: 'specimen-source', decision: 'approved_for_summary', note: 'x' })).rejects.toThrow();
  });

  it('the workbench renders the concept page and records checks through the form', async () => {
    await setPassphrase(db, rev, TEST_PASSPHRASE);
    const s = await startReviewServer({ db, reviewerId: rev, passphrase: TEST_PASSPHRASE, port: 0 });
    const base = new URL(s.url);
    const http = (method: string, path: string, body?: Record<string, string>) => new Promise<{ status: number; body: string; headers: Record<string, unknown> }>((resolve, reject) => {
      const b = body ? new URLSearchParams(body).toString() : undefined;
      const req = request({ host: '127.0.0.1', port: base.port, path, method, headers: { host: base.host, ...(b ? { origin: `http://${base.host}`, 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(b) } : {}) } }, (res) => {
        let data = ''; res.on('data', (c) => (data += c)); res.on('end', () => resolve({ status: res.statusCode!, body: data, headers: res.headers }));
      });
      req.on('error', reject); if (b) req.write(b); req.end();
    });
    try {
      const q = await http('GET', '/');
      expect(q.body).toContain('基本概念（定義・診断基準）');
      // ブラウザがフォーム送信に Origin を付けるよう、no-referrer にしない（no-referrer では Origin: null になり送信が拒否される）
      expect(q.headers['referrer-policy']).toBe('same-origin');
      const page = await http('GET', `/concept/${ASSET}`);
      expect(page.status).toBe(200);
      expect(page.body).toContain('項目と原典の照合');
      expect(page.body).toContain('原典と利用判断');
      // 項目の位置で、確認範囲と確認日（以前の確認の継承か当日の確認か）を区別できる
      expect(page.body).toContain('AI の確認範囲：公式文書・確認日 2026-11-30');
      expect(page.body).not.toMatch(/<script/i);
      const d = (await conceptDetail(db, ASSET))!;
      const r = await http('POST', '/action', { csrf: s.csrf, op: 'concept_check', action: 'verify', asset_id: ASSET, version_no: String(d.header.version_no), item_id: 'specimen-definition', locator: '模式位置', back: `/concept/${ASSET}` });
      expect(r.status).toBe(303);
      expect((await conceptDetail(db, ASSET))!.items.find((i) => i.id === 'specimen-definition')!.verified).toBe(true);
      const stale = await http('POST', '/action', { csrf: s.csrf, op: 'concept_check', action: 'verify', asset_id: ASSET, version_no: '1', item_id: 'specimen-definition', locator: 'x', back: `/concept/${ASSET}` });
      expect(decodeURIComponent(String(stale.headers['location']))).toMatch(/err=.*更新されています/);
    } finally {
      await new Promise<void>((done) => s.server.close(() => done()));
    }
  });

  it('does not carry checks of a reviewer who lost the verifier role; the edit still succeeds (ADR-0014)', async () => {
    const { revokeRoles, grantRoles } = await import('../../pipeline/auth.ts');
    const before = (await conceptDetail(db, ASSET))!;
    const verifiedBefore = before.items.filter((i) => i.verified).map((i) => i.id);
    expect(verifiedBefore.length).toBeGreaterThan(0);
    await revokeRoles(db, rev, ['verifier'], 'test');
    try {
      // 照合した人が役割を失っていても、別の項目の改稿は失敗しない（引き継ぎの INSERT が役割の強制で止まらない）
      const v = await reviseConceptText(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: before.header.version_no, itemId: 'specimen-paragraph', text: '役割の取り消し後の改稿（試験）' });
      expect(v?.versionNo).toBe(before.header.version_no + 1);
      const after = (await conceptDetail(db, ASSET))!;
      expect(after.items.filter((i) => i.verified)).toEqual([]);
    } finally {
      await grantRoles(db, rev, ['verifier'], 'test');
    }
  });

  it('the version diff compares concept items (body.extra.concept), not the empty body sections', async () => {
    const { versionDiff } = await import('../../pipeline/review/model.ts');
    const { renderDiff } = await import('../../pipeline/review/render.ts');
    const cur = (await conceptDetail(db, ASSET))!.header.version_no;
    const d = (await versionDiff(db, ASSET, cur - 1, cur))!;
    expect(d.kind).toBe('concept');
    const changed = d.ops.filter((o) => o.op === 'change');
    expect(changed).toHaveLength(1);
    expect(changed[0]!.op === 'change' && changed[0]!.to.text).toContain('specimen-paragraph');
    expect(changed[0]!.op === 'change' && changed[0]!.to.text).toContain('役割の取り消し後の改稿');
    const html = renderDiff({ reviewerId: rev, reviewerName: 'x', csrf: 'x' }, d);
    expect(html).toContain(`href="/concept/${ASSET}"`);
  });
});
