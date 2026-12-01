/**
 * 版管理されたSQLマイグレーションの最小ランナー。
 * - db/migrations/*.sql をファイル名順に適用（ファイル自体が BEGIN/COMMIT を持つ）
 * - 適用済みファイルのチェックサム変更を検出して停止（適用済みの移行は編集しない）
 * - 形式は素のSQLなので、Supabase CLI / dbmate 等へ移行可能
 */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Db } from './db.ts';
import { sha256 } from './hash.ts';
import { fileURLToPath } from 'node:url';

export const MIGRATIONS_DIR = fileURLToPath(new URL('../db/migrations/', import.meta.url));

export async function migrate(db: Db, dir = MIGRATIONS_DIR): Promise<string[]> {
  await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  const applied = new Map<string, string>(
    (await db.query<{ version: string; checksum: string }>('SELECT version, checksum FROM schema_migrations')).rows.map((r) => [r.version, r.checksum]),
  );
  const done: string[] = [];
  for (const file of files) {
    const sql = await readFile(join(dir, file), 'utf8');
    const sum = sha256(sql);
    const prev = applied.get(file);
    if (prev) {
      if (prev !== sum) throw new Error(`migration ${file} was modified after being applied; add a new migration instead`);
      continue;
    }
    const client = await db.connect();
    try {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (version, checksum) VALUES ($1,$2)', [file, sum]);
      done.push(file);
    } finally {
      client.release();
    }
  }
  return done;
}
