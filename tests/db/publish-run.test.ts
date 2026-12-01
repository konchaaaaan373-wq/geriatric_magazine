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
import { startReviewServer } from '../../scripts/review-server.ts';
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

describe('/publish in the workbench', () => {
  let db: Db;
  let server: Server;
  let port: string;
  let csrf: string;
  let runs = 0;
  beforeAll(async () => {
    db = await freshDb({ seed: false });
    const rev = await addHumanReviewer(db);
    await setPassphrase(db, rev, TEST_PASSPHRASE);
    const runner: Runner = async () => { runs++; return { code: 0, out: 'ok' }; };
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
    expect(page.body).toContain('まだ実行していません');
    const r = await http('POST', '/action', { csrf, op: 'publish_snapshot', back: '/publish' });
    expect(decodeURIComponent(r.location!)).toMatch(/^\/publish\?ok=/);
    expect(runs).toBe(2);
    const after = await http('GET', '/publish');
    expect(after.body).toContain('成功：公開用スナップショットを作り直し');
    expect(after.body).toContain('git add data/published/public/snapshot.json');
    expect(after.body).toContain('git push -u origin HEAD'); // PR を経る（main へ直接 push しない。AGENTS.md）
    expect(after.body).not.toMatch(/main に直接/);
  });

  it('refuses without the publisher role (roles are re-read on every request)', async () => {
    await db.query(`UPDATE reviewers SET roles = ARRAY['verifier'] WHERE reviewer_id='rev-test'`);
    const page = await http('GET', '/publish');
    expect(page.body).not.toContain('value="publish_snapshot"');
    const r = await http('POST', '/action', { csrf, op: 'publish_snapshot', back: '/publish' });
    expect(decodeURIComponent(r.location!)).toMatch(/err=.*公開担当/);
    expect(runs).toBe(2);
  });
});
