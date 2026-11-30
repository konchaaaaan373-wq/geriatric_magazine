/**
 * バックアップと復元。正本DBは pg_dump（custom形式）で丸ごと保存し、pg_restore で復元する。
 * Supabase を含む標準的な PostgreSQL で同じ手順が使える。
 * 復元の検証として主要テーブルの件数とスキーマ版を比較する。
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import pg from 'pg';
import { sha256 } from './hash.ts';

const run = promisify(execFile);
export const CHECK_TABLES = [
  'records', 'identifiers', 'record_versions', 'editorial_assets', 'asset_versions', 'review_events', 'publication_events', 'integrity_events', 'sources', 'schema_migrations',
  'study_fields', 'outcomes', 'verification_events', 'review_issues', 'ai_runs', 'audit_events',
  'reference_sources', 'concept_item_checks', 'reviewers', 'reviewer_credentials',
];

/**
 * 承認・公開・照合（研究・基本概念の項目）・原典の利用判断・役割の「中身」の指紋（O03）。件数が同じでも中身が違えば分かるように、行を主キー順に並べてハッシュする。
 * live_assets（公開中の版）とトリガの数も比べ、復元先でも公開ゲートが働いていることを確かめる。
 */
export const FINGERPRINT_QUERIES: Record<string, string> = {
  schema_migrations: `SELECT * FROM schema_migrations ORDER BY 1`,
  asset_versions: `SELECT version_id, asset_id, version_no, content_hash, created_by_kind, ai_run_id FROM asset_versions ORDER BY version_id`,
  editorial_assets: `SELECT asset_id, asset_kind, editorial_status, current_version_id, hold_reason, hold_since FROM editorial_assets ORDER BY asset_id`,
  review_events: `SELECT review_id, asset_id, version_id, content_hash, reviewer_id, action, checklist, created_at FROM review_events ORDER BY review_id`,
  publication_events: `SELECT publication_id, asset_id, version_id, action, actor_id, reason, created_at FROM publication_events ORDER BY publication_id`,
  live_assets: `SELECT asset_id, version_id FROM live_assets ORDER BY asset_id`,
  study_fields_verified: `SELECT evidence_id, field_key, value, data_status, verified_by, verified_at FROM study_fields ORDER BY evidence_id, field_key`,
  outcomes_verified: `SELECT outcome_id, value, ci_low, ci_high, data_status, verified_by, verified_at FROM outcomes ORDER BY outcome_id`,
  concept_item_checks: `SELECT check_id, asset_id, version_id, item_id, item_hash, action, reviewer_id, locator, carried_from, created_at FROM concept_item_checks ORDER BY check_id`,
  reference_sources: `SELECT source_key, rights_decision, rights_decided_by, rights_decided_at FROM reference_sources ORDER BY source_key`,
  integrity_events: `SELECT integrity_id, evidence_id, kind, status, confirmed_by, adjudicated_by, adjudication_note FROM integrity_events ORDER BY integrity_id`,
  reviewers: `SELECT reviewer_id, roles, active FROM reviewers ORDER BY reviewer_id`,
  reviewer_credentials: `SELECT reviewer_id, hash, failed_attempts, locked_until FROM reviewer_credentials ORDER BY reviewer_id`,
  audit_events_tail: `SELECT count(*) AS n, max(audit_id) AS last FROM audit_events`,
  triggers: `SELECT c.relname, t.tgname, t.tgenabled FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE NOT t.tgisinternal ORDER BY 1, 2`,
};

type Queryable = Pick<pg.Client, 'query'>;

async function withClient<T>(databaseUrl: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: databaseUrl });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

async function fingerprintsWith(c: Queryable): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [k, q] of Object.entries(FINGERPRINT_QUERIES)) out[k] = sha256((await c.query(q)).rows).slice(0, 16);
  return out;
}

async function countsWith(c: Queryable): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const t of CHECK_TABLES) out[t] = Number((await c.query(`SELECT count(*) AS n FROM ${t}`)).rows[0].n);
  return out;
}

export async function fingerprints(databaseUrl: string): Promise<Record<string, string>> {
  return withClient(databaseUrl, fingerprintsWith);
}

/** 件数と指紋。復元先と比べる基準 */
export interface DbState { counts: Record<string, number>; fingerprints: Record<string, string> }

function compareStates(a: DbState, b: DbState): string[] {
  const diff: string[] = [];
  for (const k of Object.keys(a.counts)) if (a.counts[k] !== b.counts[k]) diff.push(`count:${k} ${a.counts[k]} != ${b.counts[k]}`);
  for (const k of Object.keys(a.fingerprints)) if (a.fingerprints[k] !== b.fingerprints[k]) diff.push(`content:${k}`);
  return diff;
}

export async function dbState(databaseUrl: string): Promise<DbState> {
  return withClient(databaseUrl, async (c) => ({ counts: await countsWith(c), fingerprints: await fingerprintsWith(c) }));
}

/**
 * 復元の検証：件数と指紋が一致しない項目を返す（空なら一致）。
 * 書き込みの止まっている元DBどうしの比較用。動いている正本と比べるときは backupWithState の基準を compareRestore に渡す
 * （ダンプの後に入ったログイン・監査記録などを、復元の不一致と取り違えないため）。
 */
export async function verifyRestore(sourceUrl: string, restoredUrl: string): Promise<string[]> {
  const [a, b] = await Promise.all([dbState(sourceUrl), dbState(restoredUrl)]);
  return compareStates(a, b);
}

export async function compareRestore(expected: DbState, restoredUrl: string): Promise<string[]> {
  return compareStates(expected, await dbState(restoredUrl));
}

/**
 * ダンプと、比べる基準（件数・指紋・任意の追加の確認）を、同じ時点のスナップショットから取る。
 * 読み取り専用・REPEATABLE READ のトランザクションでスナップショットを書き出し、pg_dump --snapshot で同じ時点をダンプする。
 * 正本に書き込みが続いていても、基準とダンプの中身はずれない。
 */
export async function backupWithState<T = undefined>(
  databaseUrl: string, file: string, inspect?: (q: Queryable) => Promise<T>,
): Promise<DbState & { dumpMs: number; extra: T | undefined }> {
  return withClient(databaseUrl, async (c) => {
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    try {
      const snap = (await c.query<{ s: string }>('SELECT pg_export_snapshot() AS s')).rows[0]!.s;
      const t = performance.now();
      await run('pg_dump', ['--format=custom', '--no-owner', '--no-privileges', `--snapshot=${snap}`, `--file=${file}`, databaseUrl]);
      const dumpMs = Math.round(performance.now() - t);
      const state = { counts: await countsWith(c), fingerprints: await fingerprintsWith(c) };
      const extra = inspect ? await inspect(c) : undefined;
      return { ...state, dumpMs, extra };
    } finally {
      await c.query('COMMIT');
    }
  });
}

export async function backup(databaseUrl: string, file: string) {
  await run('pg_dump', ['--format=custom', '--no-owner', '--no-privileges', `--file=${file}`, databaseUrl]);
  return file;
}

export async function restore(databaseUrl: string, file: string) {
  await run('pg_restore', ['--no-owner', '--no-privileges', '--exit-on-error', `--dbname=${databaseUrl}`, file]);
}

export async function tableCounts(databaseUrl: string): Promise<Record<string, number>> {
  return withClient(databaseUrl, countsWith);
}
