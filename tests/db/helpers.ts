import pg from 'pg';
import { createPool, type Db } from '../../pipeline/db.ts';
import { migrate } from '../../pipeline/migrate.ts';
import { seedAll } from '../../pipeline/seed.ts';

export const TEST_URL = process.env['DATABASE_URL_TEST'] ?? 'postgres://postgres@127.0.0.1:5433/gm_test';

/** テストDBを空にして移行と種データを入れ直す。本番・開発DBを誤って消さないよう名前を確認する。 */
export async function freshDb(opts: { seed?: boolean } = {}): Promise<Db> {
  const name = new URL(TEST_URL).pathname.slice(1);
  if (!/test|restore/.test(name)) throw new Error(`refusing to reset non-test database "${name}"`);
  const c = new pg.Client({ connectionString: TEST_URL });
  await c.connect();
  await c.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await c.end();
  const db = createPool(TEST_URL);
  await migrate(db);
  if (opts.seed !== false) await seedAll(db, { log: () => {} });
  return db;
}

/** 試験用のパスフレーズ（試験DBの中だけ） */
export const TEST_PASSPHRASE = 'test-passphrase-only-for-tests';
export const ALL_ROLES = ['verifier', 'medical_reviewer', 'rights_reviewer', 'publisher', 'adjudicator'];

/** 試験用の人のレビュアー。既定は全役割（役割ごとの制限は reviewer-auth.test.ts で個別に試す） */
export async function addHumanReviewer(db: Db, id = 'rev-test', roles: string[] = ALL_ROLES) {
  await db.query(`INSERT INTO reviewers (reviewer_id, display_name, roles) VALUES ($1, 'テスト用レビュアー', $2) ON CONFLICT DO NOTHING`, [id, roles]);
  return id;
}
