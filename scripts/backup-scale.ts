/**
 * 規模別のバックアップ・復元の時間（O03・O04）。使い捨てのDBに模式の書誌（実在しない研究、識別子なし）と項目を N 件入れ、
 * scripts/backup-drill.ts と同じ手順で dump → restore → 検証の時間を測る。
 *
 *   npx tsx scripts/backup-scale.ts --admin postgres://…/postgres 10000 50000
 *
 * 作るDB：gm_scale_test_<N>（元）と gm_scale_restore_<N>（復元先）。終わったら両方消す。
 */
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import pg from 'pg';
import { backup, restore, verifyRestore } from '../pipeline/backup.ts';
import { createPool } from '../pipeline/db.ts';
import { migrate } from '../pipeline/migrate.ts';
import { seedAll } from '../pipeline/seed.ts';

const { values, positionals } = parseArgs({ options: { admin: { type: 'string' } }, allowPositionals: true });
if (!values.admin || positionals.length === 0) {
  console.error('usage: npx tsx scripts/backup-scale.ts --admin postgres://…/postgres <N> [N…]');
  process.exit(2);
}
const adminUrl = values.admin;
const urlFor = (name: string) => { const u = new URL(adminUrl); u.pathname = `/${name}`; return u.toString(); };

async function adminQuery(sql: string) {
  const c = new pg.Client({ connectionString: adminUrl });
  await c.connect();
  try { await c.query(sql); } finally { await c.end(); }
}

const results = [];
for (const n of positionals.map(Number)) {
  const src = `gm_scale_test_${n}`;
  const dst = `gm_scale_restore_${n}`;
  await adminQuery(`DROP DATABASE IF EXISTS ${src}`);
  await adminQuery(`CREATE DATABASE ${src}`);
  const db = createPool(urlFor(src));
  try {
    await migrate(db);
    await seedAll(db);
    // 模式の書誌 N 件と、研究ごとに5項目（未照合）
    await db.query(`
      WITH r AS (
        INSERT INTO records (document_type, title_original, journal, pub_date, pub_date_precision, primary_source_id)
        SELECT 'journal_article', 'Synthetic study ' || g || ' (mock data for backup timing)', 'Mock Journal', date '2010-01-01' + (g % 5000), 'day', 'DB-PUBMED'
          FROM generate_series(1, $1::int) g RETURNING evidence_id
      ), v AS (
        INSERT INTO record_versions (evidence_id, source_id, retrieved_at, content_hash, change_kind, metadata)
        SELECT evidence_id, 'DB-PUBMED', now(), md5(evidence_id), 'initial', jsonb_build_object('mock', true) FROM r RETURNING evidence_id
      )
      INSERT INTO study_fields (evidence_id, field_key, value, data_status, extracted_by_kind)
      SELECT v.evidence_id, k, to_jsonb('mock value for ' || k), 'not_verified', 'rule'
        FROM v CROSS JOIN unnest(ARRAY['population','intervention','comparison','followup','limitations']) k`, [n]);
  } finally {
    await db.end();
  }
  await adminQuery(`DROP DATABASE IF EXISTS ${dst}`);
  await adminQuery(`CREATE DATABASE ${dst}`);
  const dir = mkdtempSync(join(tmpdir(), 'gm-scale-'));
  const file = join(dir, 'db.dump');
  try {
    let t = performance.now();
    await backup(urlFor(src), file);
    const backupMs = Math.round(performance.now() - t);
    t = performance.now();
    await restore(urlFor(dst), file);
    const restoreMs = Math.round(performance.now() - t);
    t = performance.now();
    const mismatches = await verifyRestore(urlFor(src), urlFor(dst));
    const verifyMs = Math.round(performance.now() - t);
    results.push({ records: n, dump_bytes: statSync(file).size, backup_ms: backupMs, restore_ms: restoreMs, verify_ms: verifyMs, mismatches });
  } finally {
    rmSync(dir, { recursive: true, force: true });
    await adminQuery(`DROP DATABASE IF EXISTS ${dst}`);
    await adminQuery(`DROP DATABASE IF EXISTS ${src}`);
  }
}
console.log(JSON.stringify({ measured_at: new Date().toISOString(), node: process.version, results }, null, 1));
