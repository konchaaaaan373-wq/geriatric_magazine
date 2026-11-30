/**
 * 監修者の本人確認と役割（ADR-0013）。外部の認証基盤を入れるまでの試作で、追加の契約・依存なし（node:crypto の scrypt）。
 *
 * - パスフレーズは scrypt でハッシュ化して reviewer_credentials に置く。平文は保存・記録しない
 * - 5回続けて失敗すると15分ロックする。ログイン・失敗・ロック・設定は audit_events に残す（パスフレーズは残さない）
 * - 役割の最終的な強制は DB のトリガ（require_reviewer_role）。ここでは利用者に分かりやすく先に断る
 */
import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import type { Db, Tx } from './db.ts';
import { audit } from './db.ts';

export const ROLES = ['verifier', 'medical_reviewer', 'rights_reviewer', 'publisher', 'adjudicator'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABEL: Record<Role, string> = {
  verifier: '原文照合', medical_reviewer: '医学監修（承認）', rights_reviewer: '利用条件の判断', publisher: '公開', adjudicator: '訂正・撤回の裁定',
};

export const MIN_PASSPHRASE = 12;
const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;
const PARAMS = { N: 16384, r: 8, p: 1, keylen: 32 } as const;

export class AuthError extends Error {}

export interface Reviewer { reviewerId: string; displayName: string; roles: Role[] }

function scrypt(pass: string, salt: Buffer, p: { N: number; r: number; p: number; keylen: number }): Promise<Buffer> {
  const opts: ScryptOptions = { N: p.N, r: p.r, p: p.p, maxmem: 64 * 1024 * 1024 };
  return new Promise((resolve, reject) => scryptCb(pass.normalize('NFKC'), salt, p.keylen, opts, (e, k) => (e ? reject(e) : resolve(k))));
}

export function isRole(x: string): x is Role {
  return (ROLES as readonly string[]).includes(x);
}

/** パスフレーズを設定・変更する。人の管理者が CLI から行う（npm run review -- set-passphrase） */
export async function setPassphrase(db: Db | Tx, reviewerId: string, passphrase: string, actor = 'cli'): Promise<void> {
  if ([...passphrase.normalize('NFKC')].length < MIN_PASSPHRASE) throw new AuthError(`パスフレーズは ${MIN_PASSPHRASE} 文字以上にしてください。`);
  const r = await db.query(`SELECT 1 FROM reviewers WHERE reviewer_id=$1 AND active`, [reviewerId]);
  if (!r.rowCount) throw new AuthError(`${reviewerId} は有効なレビュアーとして登録されていません。`);
  const salt = randomBytes(16);
  const hash = await scrypt(passphrase, salt, PARAMS);
  await db.query(
    `INSERT INTO reviewer_credentials (reviewer_id, algorithm, params, salt, hash) VALUES ($1,'scrypt',$2,$3,$4)
     ON CONFLICT (reviewer_id) DO UPDATE SET params=EXCLUDED.params, salt=EXCLUDED.salt, hash=EXCLUDED.hash,
       failed_attempts=0, locked_until=NULL, updated_at=now()`,
    [reviewerId, PARAMS, salt.toString('base64'), hash.toString('base64')]);
  await audit(db, actor, 'set_passphrase', reviewerId);
}

/** 本人確認。成功すれば役割つきのレビュアーを返す。失敗の理由は区別しすぎない（ID の有無を漏らさない） */
export async function authenticate(db: Db | Tx, reviewerId: string, passphrase: string, via = 'cli'): Promise<Reviewer> {
  const fail = new AuthError('レビュアーIDかパスフレーズが正しくありません。');
  const r = (await db.query<{ display_name: string; roles: string[]; active: boolean; params: typeof PARAMS | null; salt: string | null; hash: string | null; failed_attempts: number | null; locked: boolean | null }>(
    `SELECT u.display_name, u.roles, u.active, c.params, c.salt, c.hash, c.failed_attempts, (c.locked_until > now()) AS locked
       FROM reviewers u LEFT JOIN reviewer_credentials c ON c.reviewer_id = u.reviewer_id WHERE u.reviewer_id=$1`, [reviewerId])).rows[0];
  if (!r || !r.active || !r.hash || !r.salt || !r.params) {
    await audit(db, reviewerId || '(empty)', 'login_failed', null, { via, reason: !r ? 'unknown' : !r.active ? 'inactive' : 'no_credential' });
    if (r && r.active && !r.hash) throw new AuthError(`${reviewerId} のパスフレーズが未設定です（npm run review -- set-passphrase ${reviewerId}）。`);
    throw fail;
  }
  if (r.locked) {
    await audit(db, reviewerId, 'login_failed', null, { via, reason: 'locked' });
    throw new AuthError(`失敗が続いたため、${LOCK_MINUTES}分間ロックしています。`);
  }
  const expected = Buffer.from(r.hash, 'base64');
  const got = await scrypt(passphrase, Buffer.from(r.salt, 'base64'), r.params);
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) {
    const n = (r.failed_attempts ?? 0) + 1;
    await db.query(
      `UPDATE reviewer_credentials SET failed_attempts=$2::int, locked_until = CASE WHEN $2::int >= $3::int THEN now() + make_interval(mins => $4::int) ELSE locked_until END WHERE reviewer_id=$1`,
      [reviewerId, n, MAX_FAILURES, LOCK_MINUTES]);
    await audit(db, reviewerId, n >= MAX_FAILURES ? 'login_locked' : 'login_failed', null, { via, failed_attempts: n });
    throw fail;
  }
  await db.query(`UPDATE reviewer_credentials SET failed_attempts=0, locked_until=NULL WHERE reviewer_id=$1`, [reviewerId]);
  await audit(db, reviewerId, 'login', null, { via });
  return { reviewerId, displayName: r.display_name, roles: r.roles.filter(isRole) };
}

export async function grantRoles(db: Db, reviewerId: string, roles: string[], actor = 'cli'): Promise<Role[]> {
  const bad = roles.filter((x) => !isRole(x));
  if (bad.length) throw new AuthError(`不明な役割：${bad.join(', ')}（使える役割：${ROLES.join(', ')}）`);
  const r = await db.query<{ roles: string[] }>(
    `UPDATE reviewers SET roles = (SELECT array_agg(DISTINCT x ORDER BY x) FROM unnest(roles || $2::text[]) x) WHERE reviewer_id=$1 RETURNING roles`, [reviewerId, roles]);
  if (!r.rows[0]) throw new AuthError(`${reviewerId} は登録されていません。`);
  await audit(db, actor, 'grant_roles', reviewerId, { roles });
  return r.rows[0].roles.filter(isRole);
}

export async function revokeRoles(db: Db, reviewerId: string, roles: string[], actor = 'cli'): Promise<Role[]> {
  const r = await db.query<{ roles: string[] }>(
    `UPDATE reviewers SET roles = COALESCE((SELECT array_agg(x ORDER BY x) FROM unnest(roles) x WHERE NOT (x = ANY($2::text[]))), '{}') WHERE reviewer_id=$1 RETURNING roles`, [reviewerId, roles]);
  if (!r.rows[0]) throw new AuthError(`${reviewerId} は登録されていません。`);
  await audit(db, actor, 'revoke_roles', reviewerId, { roles });
  return r.rows[0].roles.filter(isRole);
}

export function requireRole(who: Reviewer, role: Role, what: string): void {
  if (!who.roles.includes(role)) throw new AuthError(`${what}には「${ROLE_LABEL[role]}」の役割が必要です（${who.reviewerId}：${who.roles.map((r) => ROLE_LABEL[r]).join('・') || '役割なし'}）。`);
}

/**
 * パスフレーズを読む。GM_REVIEWER_PASSPHRASE があればそれを使う（自動試験・スクリプト用。履歴に残さないこと）。
 * なければ端末から、入力を表示せずに読む。
 */
export async function readPassphrase(prompt = 'パスフレーズ: '): Promise<string> {
  const env = process.env['GM_REVIEWER_PASSPHRASE'];
  if (env) return env;
  const { createInterface } = await import('node:readline');
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY === true });
  const out = rl as unknown as { _writeToOutput?: (s: string) => void; output: NodeJS.WritableStream };
  let prompted = false;
  out._writeToOutput = (s: string) => { if (!prompted) { out.output.write(s); prompted = true; } };
  try {
    return await new Promise<string>((resolve) => rl.question(prompt, (a) => resolve(a)));
  } finally {
    rl.close();
    if (process.stdin.isTTY) process.stdout.write('\n');
  }
}
