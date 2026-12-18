/**
 * 将来、公開用スナップショットを正本DBから作るようになったとき（meta.source = database）、
 * いまの CI 検査（fixture との比較・公開ゲート・ビルドの漏えい検査）が妨げにならないことを確かめる。
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../pipeline/db.ts';
import { publish, recordReview, submitForReview } from '../../pipeline/editorial.ts';
import { importWorkClinical } from '../../pipeline/import/work-clinical.ts';
import { verifyPublicSnapshot } from '../../pipeline/published-snapshot.ts';
import { loadEditorialPublication } from '../../pipeline/editorial-publication.ts';
import { loadToolRelease } from '../../pipeline/tools/publication.ts';
import { loadRevisionRecord } from '../../pipeline/editorial-revision.ts';
import { loadModel, selectForChannel } from '../../pipeline/snapshot.ts';
import type { Snapshot } from '../../pipeline/snapshot-types.ts';
import { verifyPublicBuild } from '../../scripts/verify-public-build.ts';
import { addHumanReviewer, freshDb, TEST_URL } from './helpers.ts';

const root = resolve(import.meta.dirname, '../..');
let db: Db;
let snap: Snapshot;
const dir = mkdtempSync(join(tmpdir(), 'gm-published-db-'));
const file = join(dir, 'snapshot.json');

function publishCli(args: string[]): { code: number; out: string } {
  try {
    const out = execFileSync('npx', ['tsx', 'scripts/publish-snapshot.ts', '--file', file, ...args], {
      cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, DATABASE_URL: TEST_URL },
    });
    return { code: 0, out };
  } catch (e) {
    const err = e as { status: number; stdout: string; stderr: string };
    return { code: err.status, out: `${err.stdout}${err.stderr}` };
  }
}

beforeAll(async () => {
  db = await freshDb();
  await importWorkClinical(db);
  const rev = await addHumanReviewer(db);
  // 1件の研究について、人が数値と研究デザインを照合し、要約を承認・公開した状態を作る
  const a = (await db.query(
    `SELECT a.asset_id, a.primary_evidence_id FROM editorial_assets a JOIN record_versions rv ON rv.evidence_id = a.primary_evidence_id AND rv.is_current
     JOIN source_permissions p ON p.source_id = rv.source_id AND p.data_kind = 'metadata' AND p.publish IN ('allowed','conditional')
     WHERE a.asset_kind='evidence_summary' ORDER BY a.asset_id LIMIT 1`)).rows[0];
  expect(a).toBeDefined();
  await db.query(`UPDATE outcomes SET verified_by=$1, verified_at=now(), data_status='reported', locator=COALESCE(locator,'{}'::jsonb) || '{"section":"Results"}' WHERE evidence_id=$2 AND value IS NOT NULL`, [rev, a.primary_evidence_id]);
  await db.query(`UPDATE study_fields SET verified_by=$1, verified_at=now(), data_status='reported', locator=COALESCE(locator,'{}'::jsonb) || '{"section":"Methods"}' WHERE evidence_id=$2 AND field_key='study_design'`, [rev, a.primary_evidence_id]);
  await submitForReview(db, a.asset_id, 'editor');
  await recordReview(db, { assetId: a.asset_id, reviewerId: rev, action: 'approve', checklist: { source_checked: true } });
  await publish(db, a.asset_id, rev);
  const s = selectForChannel(await loadModel(db), 'public');
  snap = { ...s, meta: { ...s.meta, source: 'database' } };
  writeFileSync(file, JSON.stringify(snap, null, 1));
}, 120_000);
afterAll(async () => { await db?.end(); });

describe('database-sourced public snapshot', () => {
  it('contains approved evidence and passes the public gate', () => {
    expect(snap.evidence.length).toBe(1);
    expect(verifyPublicSnapshot(snap)).toEqual([]);
  });

  it('passes snapshot:publish --check without comparing against fixture inputs', () => {
    const r = publishCli(['--check']);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/gate only/);
  });

  it('is not overwritten by fixture inputs by accident', () => {
    const r = publishCli([]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/Refusing to overwrite/);
    expect(JSON.parse(readFileSync(file, 'utf8')).meta.content_hash).toBe(snap.meta.content_hash);
  });

  it('regenerates from the DB with --source db and reports no change', () => {
    const r = publishCli(['--source', 'db']);
    expect(r.code).toBe(0);
    expect(JSON.parse(r.out.trim().split('\n').at(-1)!)).toMatchObject({ source: 'database', changed: false });
  });

  it('still fails --check when the committed file carries unapproved content', () => {
    const bad = JSON.parse(readFileSync(file, 'utf8')) as Snapshot;
    bad.evidence[0]!.summary = { ...bad.evidence[0]!.summary!, human_approved: false };
    const badFile = join(dir, 'bad.json');
    writeFileSync(badFile, JSON.stringify(bad));
    try {
      execFileSync('npx', ['tsx', 'scripts/publish-snapshot.ts', '--check', '--file', badFile], { cwd: root, stdio: 'pipe' });
      expect.unreachable('check must fail');
    } catch (e) {
      expect(String((e as { stderr: Buffer }).stderr)).toMatch(/snapshot-unapproved-evidence|content-hash/);
    }
  });

  it('builds the public site from it and passes the leak check', () => {
    const out = join(dir, 'dist');
    execFileSync('npx', ['astro', 'build'], {
      cwd: root, stdio: 'pipe',
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', SNAPSHOT_CHANNEL: 'public', SNAPSHOT_FILE: file, ASTRO_OUT_DIR: out },
    });
    expect(verifyPublicBuild(out, snap, false, undefined, undefined, loadEditorialPublication().pages, loadToolRelease(), loadRevisionRecord())).toEqual([]);
    const id = snap.evidence[0]!.evidence_id;
    expect(readFileSync(join(out, 'evidence', id, 'index.html'), 'utf8')).toContain(id);
  }, 120_000);
});
