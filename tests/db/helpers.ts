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

/**
 * 試験用の記事（AI の下書きとして、テーマの研究を根拠に付ける）。本文は試験用の文言だけ。
 * 記事の AI 下書きは公開リポジトリのシードに置かない（ADR-0016）ので、記事が要る試験はこれで用意する。
 */
export async function addTestArticles(db: Db): Promise<void> {
  const { withTx } = await import('../../pipeline/db.ts');
  const { createVersion } = await import('../../pipeline/editorial.ts');
  const specs = [
    { id: 'article-cga-what-happens', slug: 'test-cga', topic: 'cga', inReview: false },
    { id: 'article-frailty-meaning', slug: 'test-frailty', topic: 'frailty', inReview: false },
    { id: 'article-polypharmacy-consult', slug: 'test-polypharmacy', topic: 'polypharmacy', inReview: true },
  ];
  await withTx(db, async (tx) => {
    for (const a of specs) {
      const ins = await tx.query(`INSERT INTO editorial_assets (asset_id, asset_kind, audience, slug, topic_id) VALUES ($1,'article','public',$2,$3) ON CONFLICT DO NOTHING RETURNING asset_id`, [a.id, a.slug, a.topic]);
      if (!ins.rowCount) continue;
      const ev = (await tx.query<{ evidence_id: string }>(`SELECT evidence_id FROM record_topics WHERE topic_id=$1 ORDER BY evidence_id LIMIT 2`, [a.topic])).rows;
      await createVersion(tx, {
        assetId: a.id, title: '試験の記事', dek: null, body: [{ heading: '', blocks: [{ type: 'paragraphs', text: ['試験用の本文（医学的な内容を含まない）'] }] }],
        evidence: ev.map((r) => ({ evidenceId: r.evidence_id, role: 'context' as const })), createdByKind: 'ai',
      });
      if (a.inReview) await tx.query(`UPDATE editorial_assets SET editorial_status='in_review' WHERE asset_id=$1`, [a.id]);
    }
  });
}
