/**
 * バックアップ・復元の訓練（O03）。正本DB（DATABASE_URL）を pg_dump し、使い捨てのDBへ pg_restore して、
 * 件数と中身の指紋（承認・公開・照合・権利・役割・トリガ）が一致するか、公開用スナップショットが同じになるかを確かめ、時間を測る。
 *
 *   npx tsx scripts/backup-drill.ts --target postgres://…/gm_restore_drill [--out docs/quality/backup-drill.json]
 *
 * 復元先は名前に restore / drill / test を含むDBだけ（誤って正本を消さないため）。復元先のDBは作り直す。
 * 移行の巻き戻しは「移行前のバックアップから復元する」で行う（移行ファイルは前進のみ。AGENTS.md）。この訓練がその手順の確認を兼ねる。
 */
import { mkdtempSync, statSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import pg from 'pg';
import { backup, restore, tableCounts, verifyRestore } from '../pipeline/backup.ts';
import { createPool } from '../pipeline/db.ts';
import { loadModel, selectForChannel } from '../pipeline/snapshot.ts';

const { values } = parseArgs({ options: { target: { type: 'string' }, out: { type: 'string' } } });
const source = process.env['DATABASE_URL'];
if (!source || !values.target) {
  console.error('usage: DATABASE_URL=<source> npx tsx scripts/backup-drill.ts --target <restore-db-url> [--out file]');
  process.exit(2);
}
const target = values.target;
const targetName = new URL(target).pathname.slice(1);
if (!/restore|drill|test/.test(targetName)) {
  console.error(`refusing to overwrite "${targetName}" (target database name must contain restore, drill or test)`);
  process.exit(2);
}
if (targetName === new URL(source).pathname.slice(1)) {
  console.error('target must differ from the source database');
  process.exit(2);
}

async function recreate(url: string) {
  const admin = new URL(url);
  const name = admin.pathname.slice(1);
  admin.pathname = '/postgres';
  const c = new pg.Client({ connectionString: admin.toString() });
  await c.connect();
  try {
    await c.query(`DROP DATABASE IF EXISTS "${name.replace(/"/g, '')}"`);
    await c.query(`CREATE DATABASE "${name.replace(/"/g, '')}"`);
  } finally {
    await c.end();
  }
}

async function publicHash(url: string): Promise<string> {
  const db = createPool(url);
  try {
    return selectForChannel(await loadModel(db), 'public', 'drill').meta.content_hash;
  } finally {
    await db.end();
  }
}

const dir = mkdtempSync(join(tmpdir(), 'gm-drill-'));
const file = join(dir, 'db.dump');
const ms = (t: number) => Math.round(performance.now() - t);
try {
  let t = performance.now();
  await backup(source, file);
  const backupMs = ms(t);
  const bytes = statSync(file).size;
  await recreate(target);
  t = performance.now();
  await restore(target, file);
  const restoreMs = ms(t);
  t = performance.now();
  const mismatches = await verifyRestore(source, target);
  const [ha, hb] = await Promise.all([publicHash(source), publicHash(target)]);
  if (ha !== hb) mismatches.push('public snapshot content_hash differs');
  const verifyMs = ms(t);
  const result = {
    measured_at: new Date().toISOString(), node: process.version,
    backup_ms: backupMs, restore_ms: restoreMs, verify_ms: verifyMs, rto_ms: backupMs + restoreMs + verifyMs, dump_bytes: bytes,
    counts: await tableCounts(source), public_snapshot_hash: ha, mismatches,
  };
  console.log(JSON.stringify(result, null, 1));
  if (values.out) writeFileSync(values.out, `${JSON.stringify(result, null, 1)}\n`);
  if (mismatches.length) process.exitCode = 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
