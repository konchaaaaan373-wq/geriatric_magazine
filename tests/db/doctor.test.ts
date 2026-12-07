/**
 * 手元の点検（npm run doctor、優先①）。読み取り専用で、足りないものと次の手順を示す。
 */
import { createServer } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PoolClient } from 'pg';
import type { Db } from '../../pipeline/db.ts';
import { setPassphrase } from '../../pipeline/auth.ts';
import { parsePermissionArgs, recordSourcePermission } from '../../pipeline/permissions.ts';
import { importReferenceBundle } from '../../pipeline/import/reference.ts';
import { approveConcept, checkConceptItem, conceptDetail, decideSourceRights, submitConcept } from '../../pipeline/concept/review.ts';
import { resolveIssue } from '../../pipeline/review/actions.ts';
import { publishApproved } from '../../pipeline/evidence-card.ts';
import type { Runner } from '../../pipeline/review/publish-run.ts';
import {
  assetReport, dbChecks, format, type Check, localChecks, maskUrl, pgDumpCheck, portOpen, publishReadinessChecks, publishTargetChecks, workbenchCheck,
} from '../../scripts/doctor.ts';
import { referenceFixture } from '../unit/reference-fixture.ts';
import { addHumanReviewer, freshDb, TEST_PASSPHRASE } from './helpers.ts';

describe('npm run doctor (priority ①)', () => {
  let db: Db;
  let client: PoolClient;
  beforeAll(async () => {
    db = await freshDb();
    client = await db.connect();
  });
  afterAll(async () => {
    client?.release();
    await db?.end();
  });
  const byKey = async () => Object.fromEntries((await dbChecks(client)).map((c) => [c.key, c]));

  it('hides the password and refuses database names that tests would wipe', () => {
    expect(maskUrl('postgres://owner:s3cret@127.0.0.1:5432/gm_canonical')).toBe('postgres://owner:***@127.0.0.1:5432/gm_canonical');
    const checks = localChecks({ DATABASE_URL: 'postgres://u:p@127.0.0.1:5432/gm_test' }, process.cwd());
    const env = checks.find((c) => c.key === 'env')!;
    expect(env.level).toBe('fail');
    expect(JSON.stringify(checks)).not.toContain(':p@');
    expect(localChecks({}, process.cwd()).find((c) => c.key === 'env')!.next).toMatch(/cp \.env\.example \.env/);
    expect(localChecks({}, process.cwd()).find((c) => c.key === 'private')!.level).not.toBe('fail'); // private-reference/ は Git 管理外
  });

  it('on a fresh canonical DB, asks to register the reviewer and points to the next steps in order', async () => {
    const c = await byKey();
    expect(c['migrate']!.level).toBe('ok');
    expect(c['seed']!.level).toBe('ok');
    expect(c['reviewer']!.level).toBe('fail');
    expect(c['reviewer']!.next).toMatch(/add-reviewer/);
    expect(c['abstract']!.level).toBe('warn');
    const text = format(Object.values(c));
    expect(text.indexOf('add-reviewer')).toBeLessThan(text.indexOf('permit-source'));
  });

  it('turns green step by step as the owner registers, sets a passphrase and records the abstract permission', async () => {
    await addHumanReviewer(db, 'owner-test', ['verifier', 'medical_reviewer']);
    let c = await byKey();
    expect(c['roles']!.level).toBe('fail');
    expect(c['roles']!.title).toMatch(/利用条件・公開・裁定/);
    expect(c['passphrase']!.next).toMatch(/set-passphrase owner-test/);
    await db.query(`UPDATE reviewers SET roles = ARRAY['verifier','medical_reviewer','rights_reviewer','publisher','adjudicator'] WHERE reviewer_id='owner-test'`);
    await setPassphrase(db, 'owner-test', TEST_PASSPHRASE);
    const { values, evidenceUrl } = parsePermissionArgs(['acquire=conditional', 'store=conditional', 'ai_process=conditional', 'publish=denied', 'evidence_url=https://www.ncbi.nlm.nih.gov/home/about/policies/']);
    await recordSourcePermission(db, { sourceId: 'DB-PUBMED', dataKind: 'abstract', reviewerId: 'owner-test', values, evidenceUrl, note: '試験' });
    c = await byKey();
    for (const k of ['roles', 'passphrase', 'abstract']) expect(c[k]!.level).toBe('ok');
    expect(c['credit']!.level).toBe('info');
  });

  it('warns when pg_dump is missing or older than the server (backups would fail)', () => {
    expect(pgDumpCheck(99).level).toBe('warn');
  });

  it('writes nothing to the database', async () => {
    const before = (await db.query(`SELECT count(*) AS n FROM audit_events`)).rows[0].n;
    await dbChecks(client);
    expect((await db.query(`SELECT count(*) AS n FROM audit_events`)).rows[0].n).toBe(before);
  });
});

/** 公開の準備（一括公開が拾う内容・ページごとの状態・作業台・git の前提）。模式の本文だけを使う（医学的な意味はない） */
describe('npm run doctor: publish readiness (bulk publish)', () => {
  const ASSET = 'concept-sarcopenia-awgs-2025';
  const ALL = { items_checked: true, editions_checked: true, rights_checked: true, wording_checked: true };
  let db: Db;
  let client: PoolClient;
  let rev: string;
  const bundle = () => { const b = referenceFixture(); b.pages[0]!.id = 'sarcopenia-awgs-2025'; return b; };
  beforeAll(async () => {
    db = await freshDb({ seed: false });
    rev = await addHumanReviewer(db);
    await importReferenceBundle(db, bundle(), 'test');
    client = await db.connect();
  });
  afterAll(async () => {
    client?.release();
    await db?.end();
  });
  const waiting = async () => (await publishTargetChecks(client)).find((c) => c.key === 'publish_waiting')!;

  it('reports a page from the canonical DB records: version, unverified items, pending rights, no approval', async () => {
    const r = await assetReport(client, ASSET);
    const n = (await conceptDetail(db, ASSET))!.items.length;
    expect(r).toContain(`■ ${ASSET}（concept）：状態 draft`);
    expect(r).toContain('第1版（AIの版）・有効な承認 なし・公開中 なし');
    expect(r).toContain(`項目 ${n}・照合済み 0・未照合 ${n}`);
    expect(r).toMatch(/item_unverified \d+/);
    expect(r).toContain('rights_pending 1');
    expect(r).toContain('specimen-source=pending');
    expect(await assetReport(client, 'concept-no-such-page')).toMatch(/見つからない.*concept-<ページID>/);
    expect((await waiting()).title).toBe('承認済み・公開待ちはない');
  });

  it('names open blocking issues, which the DB requires to be resolved before approval', async () => {
    const id = (await db.query<{ issue_id: number }>(
      `INSERT INTO review_issues (issue_key, asset_id, severity, category, summary, origin, raised_by)
       VALUES ('doctor-test-1', $1, 'blocking', 'wording', '模式の確認事項', 'reviewer', $2) RETURNING issue_id`, [ASSET, rev])).rows[0]!.issue_id;
    expect(await assetReport(client, ASSET)).toContain('未解決の重大な確認事項 1（wording）');
    await resolveIssue(db, { reviewerId: rev, issueId: id, status: 'resolved', resolution: '模式の解決' });
    expect(await assetReport(client, ASSET)).toContain('未解決の重大な確認事項なし');
  });

  it('lists approved-but-unpublished pages as what the bulk publish will pick up, and nothing once published', async () => {
    const d = (await conceptDetail(db, ASSET))!;
    for (const i of d.items) await checkConceptItem(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: 1, itemId: i.id, action: 'verify', locator: '模式表' });
    for (const s of d.sources) await decideSourceRights(db, { reviewerId: rev, sourceKey: s.source_key, decision: 'approved_for_summary', note: '模式の確認' });
    expect(await assetReport(client, ASSET)).toContain('照合・原典の阻害事項なし');
    await submitConcept(db, { actorId: rev, assetId: ASSET });
    await approveConcept(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: 1, checklist: ALL });
    const w = await waiting();
    expect(w.title).toBe('承認済み・公開待ち 1 件（concept 1）');
    expect(w.detail).toBe(ASSET);
    expect(w.next).toMatch(/承認済みをまとめて公開し、公開用 PR を作る/);
    expect(await assetReport(client, ASSET)).toContain('状態 approved・現在 第1版（AIの版）・有効な承認 あり・公開中 なし');
    const res = await publishApproved(db, rev);
    expect(res.failed).toEqual([]);
    expect((await waiting()).title).toBe('承認済み・公開待ちはない');
    expect(await assetReport(client, ASSET)).toContain('状態 published・現在 第1版（AIの版）・有効な承認 あり・公開中 第1版');
  });

  it('shows pages held for recheck after a source identity change, and they are not picked up', async () => {
    const b = bundle();
    b.checked_on = '2026-12-06';
    b.sources[0]!.scope = 'official_summary';
    await importReferenceBundle(db, b, 'test');
    const held = (await publishTargetChecks(client)).find((c) => c.key === 'publish_held')!;
    expect(held.title).toBe('要再確認（保留）1 件（concept 1）');
    expect(held.detail).toContain(ASSET);
    expect((await waiting()).title).toBe('承認済み・公開待ちはない');
    const r = await assetReport(client, ASSET);
    expect(r).toContain('状態 needs_recheck');
    expect(r).toContain('有効な承認 なし');
    expect(r).toContain('specimen-source=pending');
  });

  it('writes nothing to the database', async () => {
    const before = (await db.query(`SELECT count(*) AS n FROM audit_events`)).rows[0].n;
    await publishTargetChecks(client);
    await assetReport(client, ASSET);
    expect((await db.query(`SELECT count(*) AS n FROM audit_events`)).rows[0].n).toBe(before);
  });
});

describe('npm run doctor: workbench and publish PR prerequisites', () => {
  it('says the workbench is not running when 127.0.0.1:4330 refuses, and how to start it', async () => {
    const srv = createServer().listen(0, '127.0.0.1');
    await new Promise((r) => srv.once('listening', r));
    const port = (srv.address() as { port: number }).port;
    expect(await portOpen(port)).toBe(true);
    await new Promise<void>((r) => srv.close(() => r()));
    expect(await portOpen(port)).toBe(false);
    expect(workbenchCheck(true).level).toBe('ok');
    const off = workbenchCheck(false);
    expect(off.title).toContain('127.0.0.1:4330 に接続できない');
    expect(off.next).toMatch(/npm run review:serve -- --reviewer .*開いたまま.*http:\/\/127\.0\.0\.1:4330\/publish/);
  });

  it('applies the same git preflight as the publish PR, and says when gh is not available', async () => {
    const fake = (o: { status?: string; branch?: string; local?: string; remote?: string; gh?: number }): Runner => async (cmd, args) => {
      if (cmd === 'gh') return { code: o.gh ?? 0, out: '' };
      const a = args.join(' ');
      if (a.startsWith('status')) return { code: 0, out: o.status ?? '' };
      if (a.includes('--abbrev-ref')) return { code: 0, out: o.branch ?? 'main' };
      if (a.startsWith('fetch')) return { code: 0, out: '' };
      if (a === 'rev-parse HEAD') return { code: 0, out: o.local ?? 'abc' };
      if (a === 'rev-parse origin/main') return { code: 0, out: o.remote ?? 'abc' };
      return { code: 0, out: '' };
    };
    const key = (cs: Check[], k: string) => cs.find((c) => c.key === k)!;
    let cs = await publishReadinessChecks(fake({}));
    expect(key(cs, 'publish_git').level).toBe('ok');
    expect(key(cs, 'gh').level).toBe('ok');
    cs = await publishReadinessChecks(fake({ status: ' M scripts/doctor.ts', gh: 1 }));
    expect(key(cs, 'publish_git').level).toBe('warn');
    expect(key(cs, 'publish_git').next).toMatch(/コミットしていない変更/);
    expect(key(cs, 'gh').level).toBe('info');
    cs = await publishReadinessChecks(fake({ branch: 'feature' }));
    expect(key(cs, 'publish_git').next).toMatch(/git switch main/);
    cs = await publishReadinessChecks(fake({ remote: 'def' }));
    expect(key(cs, 'publish_git').next).toMatch(/git pull --ff-only/);
  });
});
