/**
 * バックアップ・復元の訓練（O03）。正本DB（DATABASE_URL）を pg_dump し、使い捨てのDBへ pg_restore して、
 * 件数と中身の指紋（承認・公開・照合・権利・役割・トリガ）が一致するか、公開用スナップショットが同じになるかを確かめ、時間を測る。
 * 比べる基準はダンプと同じ時点から取る（pg_dump --snapshot）。正本が動いていても使える。
 *
 *   npx tsx scripts/backup-drill.ts --target postgres://…/gm_restore_drill [--out docs/quality/backup-drill.json]
 *
 * 復元先は名前に restore / drill / test を含むDBだけ（誤って正本を消さないため）。復元先のDBは作り直す。
 * 移行の巻き戻しは「移行前のバックアップから復元する」で行う（移行ファイルは前進のみ。AGENTS.md）。この訓練がその手順の確認を兼ねる。
 */
import '../pipeline/load-env.ts';
import { mkdtempSync, statSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import pg from 'pg';
import { backupWithState, compareRestore, restore } from '../pipeline/backup.ts';
import { createPool, type Db } from '../pipeline/db.ts';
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

async function publicHash(db: Pick<Db, 'query'>): Promise<string> {
  return selectForChannel(await loadModel(db as Db), 'public', 'drill').meta.content_hash;
}

const dir = mkdtempSync(join(tmpdir(), 'gm-drill-'));
const file = join(dir, 'db.dump');
const ms = (t: number) => Math.round(performance.now() - t);
try {
  // ダンプと基準（件数・指紋・公開用スナップショットのハッシュ）を同じ時点から取る。訓練中に正本へ書き込みがあっても誤って不一致にしない
  let t = performance.now();
  const src = await backupWithState(source, file, publicHash);
  const backupMs = ms(t);
  const bytes = statSync(file).size;
  await recreate(target);
  t = performance.now();
  await restore(target, file);
  const restoreMs = ms(t);
  t = performance.now();
  const mismatches = await compareRestore(src, target);
  const restored = createPool(target);
  const hb = await publicHash(restored).finally(() => restored.end());
  if (src.extra !== hb) mismatches.push('public snapshot content_hash differs');
  const verifyMs = ms(t);
  const result = {
    measured_at: new Date().toISOString(), node: process.version,
    backup_ms: backupMs, dump_ms: src.dumpMs, restore_ms: restoreMs, verify_ms: verifyMs, rto_ms: backupMs + restoreMs + verifyMs, dump_bytes: bytes,
    counts: src.counts, public_snapshot_hash: src.extra, mismatches,
  };
  console.log(JSON.stringify(result, null, 1));
  if (values.out) writeFileSync(values.out, `${JSON.stringify(result, null, 1)}\n`);
  if (mismatches.length) process.exitCode = 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
