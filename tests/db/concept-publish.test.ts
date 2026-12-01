import { request } from 'node:http';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../pipeline/db.ts';
import { importReferenceBundle } from '../../pipeline/import/reference.ts';
import {
  approveConcept, checkConceptItem, conceptDetail, conceptQueue, decideSourceRights, emergencyUnpublishConcept, publishConcept, submitConcept, ConceptConflict,
} from '../../pipeline/concept/review.ts';
import { loadModel, selectForChannel } from '../../pipeline/snapshot.ts';
import { setPassphrase } from '../../pipeline/auth.ts';
import { startReviewServer } from '../../scripts/review-server.ts';
import { referenceFixture } from '../unit/reference-fixture.ts';
import { addHumanReviewer, freshDb, TEST_PASSPHRASE } from './helpers.ts';

/** 目録にあるページIDに模式の本文を入れる（試験用の使い捨てDBだけ。医学的な意味はない） */
const ASSET = 'concept-sarcopenia-awgs-2025';
const ALL = { items_checked: true, editions_checked: true, rights_checked: true, wording_checked: true };

describe('concept publish from the workbench (ADR-0012・0013)', () => {
  let db: Db;
  let rev: string;
  let server: Server;
  let port: string;
  let csrf: string;

  beforeAll(async () => {
    db = await freshDb({ seed: false });
    rev = await addHumanReviewer(db);
    await addHumanReviewer(db, 'no-publisher', ['verifier', 'medical_reviewer', 'rights_reviewer']);
    const b = referenceFixture();
    b.pages[0]!.id = 'sarcopenia-awgs-2025';
    await importReferenceBundle(db, b, 'test');
    const d = (await conceptDetail(db, ASSET))!;
    for (const i of d.items) await checkConceptItem(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: 1, itemId: i.id, action: 'verify', locator: '模式表' });
    for (const s of d.sources) await decideSourceRights(db, { reviewerId: rev, sourceKey: s.source_key, decision: 'approved_for_summary', note: '模式の確認' });
    await setPassphrase(db, rev, TEST_PASSPHRASE);
    const s = await startReviewServer({ db, reviewerId: rev, passphrase: TEST_PASSPHRASE, port: 0 });
    server = s.server; port = new URL(s.url).port; csrf = s.csrf;
  });
  afterAll(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    await db.end();
  });

  function http(method: string, path: string, body?: Record<string, string>): Promise<{ status: number; body: string; location?: string | undefined }> {
    const data = body ? new URLSearchParams({ csrf, back: `/concept/${ASSET}`, ...body }).toString() : undefined;
    return new Promise((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, path, method, headers: {
        host: `127.0.0.1:${port}`, ...(data ? { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(data) } : {}) } }, (res) => {
        let out = '';
        res.on('data', (c) => (out += c));
        res.on('end', () => resolve({ status: res.statusCode!, body: out, location: res.headers.location }));
      });
      req.on('error', reject);
      if (data) req.write(data);
      req.end();
    });
  }
  const flash = (r: { location?: string | undefined }) => decodeURIComponent(r.location ?? '');

  it('offers no publish form before approval and refuses to publish an unapproved version', async () => {
    const page = await http('GET', `/concept/${ASSET}`);
    expect(page.body).toContain('id="publish"');
    expect(page.body).toContain('公開していません');
    expect(page.body).not.toContain('value="concept_publish"');
    await expect(publishConcept(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: 1 })).rejects.toThrow(/承認済みの版だけ/);
  });

  it('publishes the approved version only for a publisher, for the version on screen, after confirmation', async () => {
    await submitConcept(db, { actorId: rev, assetId: ASSET });
    await approveConcept(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: 1, checklist: ALL });
    const page = await http('GET', `/concept/${ASSET}`);
    expect(page.body).toContain('value="concept_publish"');
    expect(page.body).toContain('/reference/sarcopenia/awgs-2025/');
    // 役割がなければ DB が拒否する（画面を迂回しても）
    await expect(publishConcept(db, { reviewerId: 'no-publisher', assetId: ASSET, expectedVersionNo: 1 })).rejects.toThrow(/publisher/);
    await expect(publishConcept(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: 2 })).rejects.toBeInstanceOf(ConceptConflict);
    const noConfirm = await http('POST', '/action', { op: 'concept_publish', asset_id: ASSET, version_no: '1' });
    expect(flash(noConfirm)).toMatch(/err=.*チェック/);
    const ok = await http('POST', '/action', { op: 'concept_publish', asset_id: ASSET, version_no: '1', confirm: '1' });
    expect(flash(ok)).toMatch(/ok=第1版の公開を記録しました.*snapshot:publish/);
    const d = (await conceptDetail(db, ASSET))!;
    expect(d.header).toMatchObject({ editorial_status: 'published', live_version_no: 1 });
    expect((await conceptQueue(db))[0]).toMatchObject({ asset_id: ASSET, live_version_no: 1 });
    expect((await db.query(`SELECT detail->>'via' AS via FROM audit_events WHERE action='publish' AND target=$1`, [ASSET])).rows[0].via).toBe('workbench');
    const after = await http('GET', `/concept/${ASSET}`);
    expect(after.body).toContain('公開中 第1版（現行の版）');
    expect(after.body).toContain('npm run snapshot:publish -- --source db');
    expect(after.body).not.toContain('value="concept_publish"');
    await expect(publishConcept(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: 1 })).rejects.toThrow(/すでに公開/);
    expect(selectForChannel(await loadModel(db), 'public').concepts.map((c) => c.asset_id)).toEqual([ASSET]);
  });

  it('stops publication with a reason; republishing needs a new approval', async () => {
    const noReason = await http('POST', '/action', { op: 'concept_unpublish', asset_id: ASSET, reason: ' ' });
    expect(flash(noReason)).toMatch(/err=.*理由/);
    const ok = await http('POST', '/action', { op: 'concept_unpublish', asset_id: ASSET, reason: '試験：原典の訂正を確認するまで止める' });
    expect(flash(ok)).toMatch(/ok=公開を止めました/);
    const d = (await conceptDetail(db, ASSET))!;
    expect(d.header.live_version_no).toBeNull();
    expect(d.header.hold_reason).toMatch(/emergency_unpublish/);
    expect(selectForChannel(await loadModel(db), 'public').concepts).toEqual([]);
    await expect(emergencyUnpublishConcept(db, { reviewerId: rev, assetId: ASSET, reason: 'もう一度' })).rejects.toThrow(/公開されていません/);
    // 止める前の承認では公開し直せない（DB の has_valid_approval は保留より後の承認だけを数える）
    await expect(publishConcept(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: 1 })).rejects.toThrow(/no valid human approval/);
  });
});
