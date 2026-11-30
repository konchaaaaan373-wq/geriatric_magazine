/**
 * 検証用ビルド：模式データで基本概念の縦断（I06 の再現）を、DB 接続なしに一気通貫で流す。
 *
 *   npm run build:specimen
 *
 * 1. 組み込み PostgreSQL（PGlite）に通常の移行・種データ・取込を入れ、模式の work-reference/1 を取り込む（AI 下書き・未照合）
 * 2. preview スナップショット → dist-specimen-preview（試作版の検査つき）
 * 3. 使い捨ての模式レビュアーで、照合・利用条件の判断・未確認事項の解決・承認・公開を行う
 * 4. 訂正通知で公開から外れ、裁定と再承認で戻ることを確かめる
 * 5. public スナップショット → dist-specimen-public（公開ゲートと漏えい検査つき）
 *
 * 模式データ（tests/fixtures/reference-specimen.ts）は医学的意味を持たない。ここでの「承認」は試験用の組み込みDBの中だけのもので、
 * 正本DB・公開用スナップショット（data/published）・配信には一切触れない。出力は Git 管理外（specimen-out/、dist-specimen-*）。
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { EmbeddedDb } from '../pipeline/embedded-db.ts';
import { loadFixtureInputs } from '../pipeline/fixture-snapshot.ts';
import { importReferenceBundle } from '../pipeline/reference/import.ts';
import { correctCriterion, criteriaOf, decideRights, verifyCriterion } from '../pipeline/review/concepts.ts';
import { approveAsset, resolveIssue, submitAsset } from '../pipeline/review/actions.ts';
import { publish } from '../pipeline/editorial.ts';
import { dismissIntegrity, recordIntegrityCandidate } from '../pipeline/integrity.ts';
import { loadModel, selectForChannel } from '../pipeline/snapshot.ts';
import { verifyPublicSnapshot } from '../pipeline/published-snapshot.ts';
import type { Db } from '../pipeline/db.ts';
import type { Channel, Snapshot } from '../pipeline/snapshot-types.ts';
import { referenceSpecimen } from '../tests/fixtures/reference-specimen.ts';
import { verifyPublicBuild } from './verify-public-build.ts';
import { verifyPreviewBuild } from './verify-preview-build.ts';

const root = resolve(import.meta.dirname, '..');
const OUT = join(root, 'specimen-out');
const ASSET = 'reference-specimen-page';
const REVIEWER = 'specimen-reviewer';
const ALL = { source_checked: true, numbers_checked: true, wording_checked: true, applicability_checked: true };

function fail(msg: string): never {
  console.error(`specimen build failed: ${msg}`);
  process.exit(1);
}

async function live(db: Db): Promise<boolean> {
  return ((await db.query(`SELECT 1 FROM live_assets WHERE asset_id=$1`, [ASSET])).rowCount ?? 0) > 0;
}

async function approveAndPublish(db: Db) {
  const v = (await db.query(`SELECT v.version_no FROM editorial_assets a JOIN asset_versions v ON v.version_id=a.current_version_id WHERE a.asset_id=$1`, [ASSET])).rows[0]!.version_no;
  await submitAsset(db, { actorId: REVIEWER, assetId: ASSET });
  await approveAsset(db, { reviewerId: REVIEWER, assetId: ASSET, expectedVersionNo: Number(v), checklist: ALL });
  await publish(db, ASSET, REVIEWER);
}

function write(channel: Channel, snap: Snapshot): string {
  const dir = join(OUT, channel);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, 'snapshot.json');
  writeFileSync(path, JSON.stringify(snap, null, 1));
  return path;
}

function astroBuild(channel: Channel, snapshotFile: string, outDir: string) {
  rmSync(outDir, { recursive: true, force: true });
  execFileSync('npx', ['astro', 'build'], {
    cwd: root, stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', SNAPSHOT_CHANNEL: channel, SNAPSHOT_FILE: snapshotFile, ASTRO_OUT_DIR: outDir, ALLOW_INDEXING: 'false' },
  });
}

const t0 = performance.now();
const edb = await EmbeddedDb.create();
const steps: string[] = [];
let previewFile: string;
let publicFile: string;
let publicSnap: Snapshot;
try {
  const db = edb.asDb();
  await loadFixtureInputs(db);
  const imp = await importReferenceBundle(db, referenceSpecimen(), 'specimen');
  steps.push(`imported: ${imp.criteria.written} criteria (AI, unverified), ${Object.keys(imp.sources).length} sources`);
  previewFile = write('preview', selectForChannel(await loadModel(db), 'preview'));

  // 使い捨ての模式レビュアー（この組み込みDBの中だけ）
  await db.query(`INSERT INTO reviewers (reviewer_id, display_name, roles) VALUES ($1, '検証用の模式レビュアー（実在しない）', $2)`,
    [REVIEWER, ['verifier', 'medical_reviewer', 'rights_reviewer', 'publisher', 'adjudicator']]);
  const crits = await criteriaOf(db, 'specimen-page');
  for (const c of crits) {
    if (c.comparator == null || c.value == null || c.unit == null) {
      await correctCriterion(db, { reviewerId: REVIEWER, criterionId: c.criterion_id, expectedHash: c.row_hash, patch: { comparator: '>=', value: 3, unit: '模式単位' }, sourceUrl: c.locator.source_url ?? 'https://example.org/', locator: c.locator.section ?? '模式表' });
    } else {
      await verifyCriterion(db, { reviewerId: REVIEWER, criterionId: c.criterion_id, expectedHash: c.row_hash });
    }
  }
  for (const id of new Set(crits.map((c) => c.evidence_id))) {
    await decideRights(db, { reviewerId: REVIEWER, evidenceId: id, status: 'link_only', note: '検証用：書誌とリンク・独自の説明だけ' });
  }
  for (const r of (await db.query(`SELECT issue_id FROM review_issues WHERE asset_id=$1 AND status='open' AND severity='blocking'`, [ASSET])).rows) {
    await resolveIssue(db, { reviewerId: REVIEWER, issueId: Number(r.issue_id), status: 'resolved', resolution: '検証用：模式の確認事項' });
  }
  await approveAndPublish(db);
  if (!(await live(db))) fail('reference page did not go live after approval');
  steps.push('approved and published (specimen reviewer, embedded DB only)');

  // 訂正通知 → 公開から外れる → 裁定と再承認で戻る
  const src = crits[0]!.evidence_id;
  const notice = await recordIntegrityCandidate(db, src, 'correction', 'manual', '検証用の模式の訂正通知');
  if (await live(db)) fail('reference page stayed live after a correction notice');
  if ((selectForChannel(await loadModel(db), 'public').concepts ?? []).length !== 0) fail('public snapshot kept the held concept');
  steps.push('correction notice: page held, concept removed from public snapshot');
  await dismissIntegrity(db, notice, REVIEWER, '検証用：この出典には当たらない');
  await approveAndPublish(db);
  if (!(await live(db))) fail('reference page did not return after adjudication and re-approval');
  steps.push('adjudicated and re-approved: page live again');

  publicSnap = selectForChannel(await loadModel(db), 'public');
  const problems = verifyPublicSnapshot(publicSnap);
  if (problems.length) fail(`public snapshot gate: ${JSON.stringify(problems)}`);
  if ((publicSnap.concepts ?? []).length !== 1) fail('public snapshot should contain exactly the specimen concept');
  publicFile = write('public', publicSnap);
} finally {
  await edb.end();
}

const distPreview = join(root, 'dist-specimen-preview');
const distPublic = join(root, 'dist-specimen-public');
astroBuild('preview', previewFile, distPreview);
const pv = verifyPreviewBuild(distPreview);
if (pv.length) fail(`preview build check: ${pv.slice(0, 10).join('; ')}`);
astroBuild('public', publicFile, distPublic);
const leaks = verifyPublicBuild(distPublic, publicSnap, false);
if (leaks.length) fail(`public build leak check: ${leaks.slice(0, 10).map((v) => `[${v.rule}] ${v.file}: ${v.detail}`).join('; ')}`);
steps.push('preview and public builds passed their checks');
console.log(JSON.stringify({ steps, outputs: [distPreview, distPublic], seconds: Number(((performance.now() - t0) / 1000).toFixed(1)) }, null, 1));
