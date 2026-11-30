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

export async function fingerprints(databaseUrl: string): Promise<Record<string, string>> {
  const c = new pg.Client({ connectionString: databaseUrl });
  await c.connect();
  try {
    const out: Record<string, string> = {};
    for (const [k, q] of Object.entries(FINGERPRINT_QUERIES)) out[k] = sha256((await c.query(q)).rows).slice(0, 16);
    return out;
  } finally {
    await c.end();
  }
}

/** 復元の検証：件数と指紋が一致しない項目を返す（空なら一致） */
export async function verifyRestore(sourceUrl: string, restoredUrl: string): Promise<string[]> {
  const [a, b, fa, fb] = await Promise.all([tableCounts(sourceUrl), tableCounts(restoredUrl), fingerprints(sourceUrl), fingerprints(restoredUrl)]);
  const diff: string[] = [];
  for (const k of Object.keys(a)) if (a[k] !== b[k]) diff.push(`count:${k} ${a[k]} != ${b[k]}`);
  for (const k of Object.keys(fa)) if (fa[k] !== fb[k]) diff.push(`content:${k}`);
  return diff;
}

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
