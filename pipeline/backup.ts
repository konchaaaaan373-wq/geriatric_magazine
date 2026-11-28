/**
 * バックアップと復元。正本DBは pg_dump（custom形式）で丸ごと保存し、pg_restore で復元する。
 * Supabase を含む標準的な PostgreSQL で同じ手順が使える。
 * 復元の検証として主要テーブルの件数とスキーマ版を比較する。
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import pg from 'pg';

const run = promisify(execFile);
export const CHECK_TABLES = ['records', 'identifiers', 'record_versions', 'editorial_assets', 'asset_versions', 'review_events', 'publication_events', 'integrity_events', 'sources', 'schema_migrations'];

export async function backup(databaseUrl: string, file: string) {
  await run('pg_dump', ['--format=custom', '--no-owner', '--no-privileges', `--file=${file}`, databaseUrl]);
  return file;
}

export async function restore(databaseUrl: string, file: string) {
  await run('pg_restore', ['--no-owner', '--no-privileges', '--exit-on-error', `--dbname=${databaseUrl}`, file]);
}

export async function tableCounts(databaseUrl: string): Promise<Record<string, number>> {
  const c = new pg.Client({ connectionString: databaseUrl });
  await c.connect();
  try {
    const out: Record<string, number> = {};
    for (const t of CHECK_TABLES) out[t] = Number((await c.query(`SELECT count(*) AS n FROM ${t}`)).rows[0].n);
    return out;
  } finally {
    await c.end();
  }
}
