/**
 * 監修者の本人確認と役割（ADR-0014）。外部の認証基盤を入れるまでの試作で、追加の契約・依存なし（node:crypto の scrypt）。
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

/** ID がない・無効・未設定のときにも同じ計算をして、応答時間から ID の有無を推せないようにする */
const DUMMY_SALT = randomBytes(16);

/**
 * 本人確認。成功すれば役割つきのレビュアーを返す。
 * 失敗の理由（ID なし・無効・未設定・誤り・ロック中）は利用者に区別して見せない（ID の有無を漏らさない）。理由は audit_events に残し、管理者が確かめる。
 * 失敗の回数は1文の UPDATE で数える（同時の試行でも取りこぼさない）。ロック中に正しいパスフレーズが届いても通さない。
 */
export async function authenticate(db: Db | Tx, reviewerId: string, passphrase: string, via = 'cli'): Promise<Reviewer> {
  const fail = new AuthError(`本人確認できませんでした（IDかパスフレーズの誤り・未設定、または失敗が${MAX_FAILURES}回続いたための${LOCK_MINUTES}分間のロック）。続くときは管理者に確認してください。`);
  const r = (await db.query<{ display_name: string; roles: string[]; active: boolean; params: typeof PARAMS | null; salt: string | null; hash: string | null; locked: boolean | null }>(
    `SELECT u.display_name, u.roles, u.active, c.params, c.salt, c.hash, (c.locked_until > now()) AS locked
       FROM reviewers u LEFT JOIN reviewer_credentials c ON c.reviewer_id = u.reviewer_id WHERE u.reviewer_id=$1`, [reviewerId])).rows[0];
  const usable = !!(r && r.active && r.hash && r.salt && r.params);
  const got = await scrypt(passphrase, usable ? Buffer.from(r!.salt!, 'base64') : DUMMY_SALT, usable ? r!.params! : PARAMS);
  if (!usable) {
    await audit(db, reviewerId || '(empty)', 'login_failed', null, { via, reason: !r ? 'unknown' : !r.active ? 'inactive' : 'no_credential' });
    throw fail;
  }
  if (r!.locked) {
    await audit(db, reviewerId, 'login_failed', null, { via, reason: 'locked' });
    throw fail;
  }
  const expected = Buffer.from(r!.hash!, 'base64');
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) {
    const n = (await db.query<{ failed_attempts: number }>(
      `UPDATE reviewer_credentials SET failed_attempts = failed_attempts + 1,
         locked_until = CASE WHEN failed_attempts + 1 >= $2::int THEN now() + make_interval(mins => $3::int) ELSE locked_until END
       WHERE reviewer_id=$1 RETURNING failed_attempts`,
      [reviewerId, MAX_FAILURES, LOCK_MINUTES])).rows[0]?.failed_attempts ?? MAX_FAILURES;
    await audit(db, reviewerId, n >= MAX_FAILURES ? 'login_locked' : 'login_failed', null, { via, reason: 'mismatch', failed_attempts: n });
    throw fail;
  }
  // 照合の間に別の試行でロックされていたら通さない
  const ok = await db.query(
    `UPDATE reviewer_credentials SET failed_attempts=0, locked_until=NULL WHERE reviewer_id=$1 AND (locked_until IS NULL OR locked_until <= now()) RETURNING 1`, [reviewerId]);
  if (!ok.rowCount) {
    await audit(db, reviewerId, 'login_failed', null, { via, reason: 'locked' });
    throw fail;
  }
  await audit(db, reviewerId, 'login', null, { via });
  return { reviewerId, displayName: r!.display_name, roles: r!.roles.filter(isRole) };
}

function assertRoles(roles: string[]): asserts roles is Role[] {
  const bad = roles.filter((x) => !isRole(x));
  if (bad.length) throw new AuthError(`不明な役割：${bad.join(', ')}（使える役割：${ROLES.join(', ')}）`);
}

/**
 * 実在の人をレビュアーとして登録する。役割の名前を先に確かめ、登録と役割を1つの文で入れる
 * （役割の綴りを誤ったときに、役割のない行だけが残らないようにする）。AI を登録しない（AGENTS.md）。
 */
export async function addReviewer(db: Db, reviewerId: string, displayName: string, roles: string[], actor = 'cli'): Promise<Role[]> {
  assertRoles(roles);
  const sorted = [...new Set(roles)].sort();
  const r = await db.query<{ roles: string[] }>(
    `INSERT INTO reviewers (reviewer_id, display_name, roles) VALUES ($1,$2,$3::text[]) ON CONFLICT (reviewer_id) DO NOTHING RETURNING roles`,
    [reviewerId, displayName, sorted]);
  if (!r.rows[0]) throw new AuthError(`${reviewerId} はすでに登録されています（役割の変更は review grant / revoke）。`);
  await audit(db, actor, 'add_reviewer', reviewerId, { roles: sorted });
  return r.rows[0].roles.filter(isRole);
}

export async function grantRoles(db: Db, reviewerId: string, roles: string[], actor = 'cli'): Promise<Role[]> {
  assertRoles(roles);
  const r = await db.query<{ roles: string[] }>(
    `UPDATE reviewers SET roles = (SELECT array_agg(DISTINCT x ORDER BY x) FROM unnest(roles || $2::text[]) x) WHERE reviewer_id=$1 RETURNING roles`, [reviewerId, roles]);
  if (!r.rows[0]) throw new AuthError(`${reviewerId} は登録されていません。`);
  await audit(db, actor, 'grant_roles', reviewerId, { roles });
  return r.rows[0].roles.filter(isRole);
}

export async function revokeRoles(db: Db, reviewerId: string, roles: string[], actor = 'cli'): Promise<Role[]> {
  assertRoles(roles); // 綴りの誤りで何も外れないまま成功したように見せない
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
