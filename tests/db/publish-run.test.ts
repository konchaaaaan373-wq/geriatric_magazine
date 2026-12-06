/**
 * 作業台の「公開版のデータを更新」（優先①②）。snapshot:publish と build を順に実行し、失敗したら止める。
 * 試験ではコマンドの実行を差し替え、実際のビルドは走らせない（公開の経路そのものは publish-path.test.ts で確かめる）。
 */
import { request } from 'node:http';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../pipeline/db.ts';
import { setPassphrase } from '../../pipeline/auth.ts';
import { runPublishSteps, tailOf, type Runner } from '../../pipeline/review/publish-run.ts';
import { branchName, githubRepo, publishToPr } from '../../pipeline/review/publish-pr.ts';
import { startReviewServer } from '../../scripts/review-server.ts';
import { importReferenceBundle } from '../../pipeline/import/reference.ts';
import { approveConcept, checkConceptItem, conceptDetail, decideSourceRights, submitConcept } from '../../pipeline/concept/review.ts';
import { referenceFixture } from '../unit/reference-fixture.ts';
import { addHumanReviewer, freshDb, TEST_PASSPHRASE } from './helpers.ts';

describe('publish steps', () => {
  it('runs snapshot:publish then build, and stops at the first failure', async () => {
    const calls: string[] = [];
    const ok: Runner = async (cmd, args) => { calls.push([cmd, ...args].join(' ')); return { code: 0, out: 'public build leak check passed' }; };
    const r = await runPublishSteps(ok, async () => true);
    expect(calls).toEqual(['npm run snapshot:publish -- --source db', 'npm run build']);
    expect(r).toMatchObject({ ok: true, snapshot_changed: true });
    const failFirst: Runner = async (_c, args) => ({ code: args.includes('snapshot:publish') ? 1 : 0, out: `gate violation\nDATABASE_URL=${['postgres', '//u:secret@h/db'].join(':')}` }); // 接続文字列の形の値（境界検査に引っかからないよう実行時に組み立てる）
    const f = await runPublishSteps(failFirst);
    expect(f.ok).toBe(false);
    expect(f.steps).toHaveLength(1);
    expect(f.steps[0]!.tail).not.toContain('secret');
    expect(tailOf(Array.from({ length: 40 }, (_, i) => `line ${i}`).join('\n')).split('\n')).toHaveLength(25);
  });
});

/** git・npm・gh を模した実行。opts で状態を変え、呼ばれたコマンドを記録する */
function fakeRepo(o: { dirty?: boolean; branch?: string; behind?: boolean; changed?: boolean; pushFails?: boolean; gh?: boolean } = {}) {
  const calls: string[] = [];
  const run: Runner = async (cmd, args) => {
    const line = [cmd, ...args].join(' ');
    calls.push(line);
    if (cmd === 'npm') return { code: 0, out: 'public build leak check passed' };
    if (cmd === 'gh') return args[0] === 'auth' ? { code: o.gh ? 0 : 1, out: '' } : { code: 0, out: 'https://github.com/owner/repo/pull/99\n' };
    const [sub, ...rest] = args;
    if (sub === 'status') return { code: 0, out: rest.includes('--') ? (o.changed === false ? '' : ' M data/published/public/snapshot.json') : (o.dirty ? ' M README.md' : '') };
    if (sub === 'rev-parse') return { code: 0, out: rest[0] === '--abbrev-ref' ? `${o.branch ?? 'main'}\n` : rest[0] === 'origin/main' && o.behind ? 'bbb\n' : 'aaa\n' };
    if (sub === 'push') return { code: o.pushFails ? 1 : 0, out: o.pushFails ? 'remote: denied' : '' };
    if (sub === 'remote') return { code: 0, out: 'git@github.com:owner/repo.git\n' };
    return { code: 0, out: '' };
  };
  return { run, calls };
}

describe('approved data to a pull request (never pushes main)', () => {
  const now = new Date(2026, 11, 1, 9, 5);
  it('refuses a dirty tree, another branch, or a main behind origin', async () => {
    expect((await publishToPr(fakeRepo({ dirty: true }).run, { now })).message).toMatch(/コミットしていない変更/);
    expect((await publishToPr(fakeRepo({ branch: 'feature' }).run, { now })).message).toMatch(/main ブランチで/);
    expect((await publishToPr(fakeRepo({ behind: true }).run, { now })).message).toMatch(/git pull --ff-only/);
  });
  it('stops without a PR when the snapshot did not change', async () => {
    const f = fakeRepo({ changed: false });
    const r = await publishToPr(f.run, { now });
    expect(r).toMatchObject({ ok: true, stage: 'unchanged' });
    expect(f.calls.some((c) => c.startsWith('git push'))).toBe(false);
  });
  it('commits only the snapshot on a publish/ branch, pushes that branch, opens the PR with gh and returns to main', async () => {
    const f = fakeRepo({ gh: true });
    const r = await publishToPr(f.run, { now, ghAvailable: true });
    expect(r).toMatchObject({ ok: true, stage: 'done', branch: 'publish/20261201-0905', prUrl: 'https://github.com/owner/repo/pull/99' });
    expect(f.calls).toContain('git add -- data/published/public/snapshot.json');
    expect(f.calls).toContain('git push -u origin publish/20261201-0905');
    expect(f.calls.filter((c) => c.startsWith('git push')).every((c) => !/\bmain\b/.test(c))).toBe(true);
    expect(f.calls.at(-1)).toBe('git switch main');
  });
  it('without gh, gives the compare URL; a failed push returns to main and reports it', async () => {
    const r = await publishToPr(fakeRepo().run, { now });
    expect(r.compareUrl).toBe('https://github.com/owner/repo/compare/main...publish/20261201-0905?expand=1');
    const f = fakeRepo({ pushFails: true });
    const bad = await publishToPr(f.run, { now });
    expect(bad).toMatchObject({ ok: false, stage: 'git' });
    expect(f.calls.at(-1)).toBe('git switch main');
    expect(githubRepo('https://github.com/a/b.git')).toBe('a/b');
    expect(branchName(now)).toBe('publish/20261201-0905');
  });
});

describe('/publish in the workbench', () => {
  let db: Db;
  let server: Server;
  let port: string;
  let csrf: string;
  let runs = 0;
  let repo: ReturnType<typeof fakeRepo>;
  beforeAll(async () => {
    db = await freshDb({ seed: false });
    const rev = await addHumanReviewer(db);
    await setPassphrase(db, rev, TEST_PASSPHRASE);
    repo = fakeRepo({ gh: true });
    const runner: Runner = async (cmd, args) => { if (cmd === 'npm') runs++; return repo.run(cmd, args); };
    const s = await startReviewServer({ db, reviewerId: rev, passphrase: TEST_PASSPHRASE, port: 0, publishRunner: runner });
    server = s.server; port = new URL(s.url).port; csrf = s.csrf;
  });
  afterAll(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    await db?.end();
  });
  const http = (method: string, path: string, body?: Record<string, string>) => new Promise<{ status: number; body: string; location?: string | undefined }>((resolve, reject) => {
    const data = body ? new URLSearchParams(body).toString() : undefined;
    const req = request({ host: '127.0.0.1', port, path, method, headers: { host: `127.0.0.1:${port}`, ...(data ? { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(data) } : {}) } }, (res) => {
      let out = ''; res.on('data', (c) => (out += c)); res.on('end', () => resolve({ status: res.statusCode!, body: out, location: res.headers.location }));
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });

  it('shows the button to a publisher, runs both steps, and shows the commit commands', async () => {
    const page = await http('GET', '/publish');
    expect(page.body).toContain('value="publish_snapshot"');
    expect(page.body).toContain('value="publish_approved_snapshot"');
    expect(page.body).toContain('まだ実行していません');
    const r = await http('POST', '/action', { csrf, op: 'publish_snapshot', back: '/publish' });
    expect(decodeURIComponent(r.location!)).toMatch(/^\/publish\?ok=/);
    expect(runs).toBe(2);
    const after = await http('GET', '/publish');
    expect(after.body).toContain('PR を作りました');
    expect(after.body).toContain('https://github.com/owner/repo/pull/99');
    expect(repo.calls.filter((c) => c.startsWith('git push')).every((c) => !/\bmain\b/.test(c))).toBe(true); // main へ push しない（AGENTS.md・本人の決定）
  });

  it('publishes approved concepts and makes their PR in one operation, without approving drafts', async () => {
    const b = referenceFixture(); b.pages[0]!.id = 'frailty';
    await importReferenceBundle(db, b, 'test');
    const draft = referenceFixture(); draft.pages[0]!.id = 'frailty-j-chs-2020';
    await importReferenceBundle(db, draft, 'test');
    const asset = 'concept-frailty';
    const d = (await conceptDetail(db, asset))!;
    for (const i of d.items) await checkConceptItem(db, { reviewerId: 'rev-test', assetId: asset, expectedVersionNo: 1, itemId: i.id, action: 'verify', locator: '模式位置' });
    for (const s of d.sources) await decideSourceRights(db, { reviewerId: 'rev-test', sourceKey: s.source_key, decision: 'approved_for_summary', note: '模式の確認' });
    await submitConcept(db, { actorId: 'rev-test', assetId: asset });
    await approveConcept(db, { reviewerId: 'rev-test', assetId: asset, expectedVersionNo: 1, checklist: { items_checked: true, editions_checked: true, rights_checked: true, wording_checked: true } });

    const noCsrf = await http('POST', '/action', { csrf: 'invalid', op: 'publish_approved_snapshot', back: '/publish' });
    expect(noCsrf.status).toBe(403);
    expect((await conceptDetail(db, asset))!.header.editorial_status).toBe('approved');

    repo = fakeRepo({ dirty: true, gh: true });
    const blocked = await http('POST', '/action', { csrf, op: 'publish_approved_snapshot', back: '/publish' });
    expect(decodeURIComponent(blocked.location!)).toMatch(/err=.*コミットしていない変更/);
    expect((await conceptDetail(db, asset))!.header.editorial_status).toBe('approved');
    expect(runs).toBe(2);

    repo = fakeRepo({ gh: true });
    const r = await http('POST', '/action', { csrf, op: 'publish_approved_snapshot', back: '/publish' });
    expect(decodeURIComponent(r.location!)).toMatch(/ok=.*公開処理 1 件・未処理 0 件/);
    expect((await conceptDetail(db, asset))!.header).toMatchObject({ editorial_status: 'published', live_version_no: 1 });
    expect((await conceptDetail(db, 'concept-frailty-j-chs-2020'))!.header.editorial_status).toBe('draft');
    expect(runs).toBe(4);
    expect((await http('GET', '/publish')).body).toContain('https://github.com/owner/repo/pull/99');
  });

  it('refuses without the publisher role (roles are re-read on every request)', async () => {
    await db.query(`UPDATE reviewers SET roles = ARRAY['verifier'] WHERE reviewer_id='rev-test'`);
    const page = await http('GET', '/publish');
    expect(page.body).not.toContain('value="publish_snapshot"');
    expect(page.body).not.toContain('value="publish_approved_snapshot"');
    const r = await http('POST', '/action', { csrf, op: 'publish_snapshot', back: '/publish' });
    expect(decodeURIComponent(r.location!)).toMatch(/err=.*公開担当/);
    const batch = await http('POST', '/action', { csrf, op: 'publish_approved_snapshot', back: '/publish' });
    expect(decodeURIComponent(batch.location!)).toMatch(/err=.*公開担当/);
    expect(runs).toBe(4);
  });
});
