/**
 * 本人の PC に正本DBを用意する（ADR-0015）。何度実行してもよい（既にあるものは作り直さない）。
 *
 *   npm run setup:local
 *
 * 1. .env の DATABASE_URL の DB がなければ作る（同じサーバーの postgres DB に接続して CREATE DATABASE）
 * 2. 移行・種データ（書誌・テーマ）・Git 管理外の private-work-import/ にある下書きの取込（研究・記事・自己検証の指摘、訳題・テーマ解説・記事の AI 下書き。ないときは飛ばす。ADR-0016）
 * 3. 書誌カードを作る（確認待ちに置くだけ。承認・公開は本人が作業台で行う）
 * 4. 次にすること（本人の登録・パスフレーズ・抄録の許可・作業台・公開）を表示する
 *
 * 外部への接続（PubMed 取得など）・定期実行・公開（push）は行わない。
 */
import '../pipeline/load-env.ts';
import pg from 'pg';
import { createPool } from '../pipeline/db.ts';
import { migrate } from '../pipeline/migrate.ts';
import { EDITORIAL_DRAFTS_FILE, seedAll } from '../pipeline/seed.ts';
import { existsSync } from 'node:fs';
import { importWorkClinical, loadWorkImport, PRIVATE_WORK_DIR } from '../pipeline/import/work-clinical.ts';
import { importWorkReview } from '../pipeline/import/work-review.ts';
import { syncEvidenceCards } from '../pipeline/evidence-card.ts';

const url = process.env['DATABASE_URL'];
if (!url) {
  console.error('DATABASE_URL がありません。.env.example を .env にコピーし、DATABASE_URL を自分の PostgreSQL に合わせてください（docs/operations/local-canonical-db.md）。');
  process.exit(2);
}
const target = new URL(url);
const name = decodeURIComponent(target.pathname.slice(1));
if (!/^[A-Za-z0-9_]+$/.test(name)) {
  console.error(`DB 名は英数字と _ だけにしてください（${name}）`);
  process.exit(2);
}
if (/test|restore|drill/.test(name)) {
  console.error(`正本DBの名前に test / restore / drill を含めないでください（試験や復元訓練が作り直す名前です）：${name}`);
  process.exit(2);
}

const admin = new URL(url);
admin.pathname = '/postgres';
const c = new pg.Client({ connectionString: admin.toString() });
try {
  await c.connect();
} catch (e) {
  console.error(`PostgreSQL に接続できません（${target.host}）：${(e as Error).message}\nPostgreSQL が起動しているか、.env の DATABASE_URL のユーザー・パスワード・ポートを確かめてください。`);
  process.exit(1);
}
const exists = (await c.query(`SELECT 1 FROM pg_database WHERE datname=$1`, [name])).rowCount === 1;
if (!exists) await c.query(`CREATE DATABASE "${name}"`);
await c.end();
console.log(exists ? `DB ${name} は既にあります。` : `DB ${name} を作りました。`);

const db = createPool(url);
try {
  await migrate(db);
  // 訳題・テーマ解説・記事の AI 下書きは private-work-import/editorial-drafts.json があるときだけ（ADR-0016）
  const hasDrafts = existsSync(EDITORIAL_DRAFTS_FILE);
  await seedAll(db, { log: () => {}, ...(hasDrafts ? { drafts: EDITORIAL_DRAFTS_FILE } : {}) });
  // 実研究の下書きは Git 管理外の private-work-import/ にあるときだけ取り込む（模式データは正本DBに入れない。ADR-0016）
  const hasPrivate = existsSync(PRIVATE_WORK_DIR + 'clinical-evidence.json');
  const work = hasPrivate ? await importWorkClinical(db, await loadWorkImport(PRIVATE_WORK_DIR), 'setup-local') : null;
  const review = hasPrivate && existsSync(PRIVATE_WORK_DIR + 'article-manifest.json') ? await importWorkReview(db, PRIVATE_WORK_DIR, 'setup-local') : 'skipped';
  const cards = await syncEvidenceCards(db, 'setup-local');
  const n = async (sql: string) => Number((await db.query(sql)).rows[0].n);
  const reviewers = (await db.query<{ reviewer_id: string; roles: string[]; has_pass: boolean }>(
    `SELECT u.reviewer_id, u.roles, (c.reviewer_id IS NOT NULL) AS has_pass FROM reviewers u LEFT JOIN reviewer_credentials c ON c.reviewer_id=u.reviewer_id WHERE u.active`)).rows;
  const abstract = (await db.query(`SELECT acquire, approved_by FROM source_permissions WHERE source_id='DB-PUBMED' AND data_kind='abstract'`)).rows[0];
  console.log(JSON.stringify({
    studies: await n(`SELECT count(*) AS n FROM records`),
    summaries: await n(`SELECT count(*) AS n FROM editorial_assets WHERE asset_kind='evidence_summary'`),
    articles: await n(`SELECT count(*) AS n FROM editorial_assets WHERE asset_kind='article'`),
    cards_waiting: await n(`SELECT count(*) AS n FROM editorial_assets WHERE asset_kind='evidence_card' AND editorial_status IN ('in_review','needs_recheck')`),
    cards_created_now: cards.created.length,
    work_import: work ? { inserted: work.ingestion.inserted, updated: work.ingestion.updated, duplicates: work.ingestion.duplicates } : 'skipped (private-work-import/ がありません。docs/operations/local-canonical-db.md)',
    work_review: review,
    editorial_drafts: hasDrafts ? 'imported' : 'skipped (private-work-import/editorial-drafts.json がありません)',
  }, null, 1));

  const steps: string[] = [];
  if (!reviewers.length) steps.push('npm run review -- add-reviewer <あなたのID> "<表示名>" verifier,medical_reviewer,rights_reviewer,publisher,adjudicator');
  if (!reviewers.some((r) => r.has_pass)) steps.push('npm run review -- set-passphrase <あなたのID>');
  if (!abstract?.approved_by) steps.push(`npm run review -- permit-source DB-PUBMED abstract <あなたのID> "抄録は内部DBにだけ保存し、AIの下書きに使う。公開しない（2026-12-01 本人の決定）" acquire=conditional store=conditional ai_process=conditional publish=denied evidence_url=https://www.ncbi.nlm.nih.gov/home/about/policies/`);
  steps.push('npm run review:serve -- --reviewer <あなたのID>   → http://127.0.0.1:4330/cards で書誌カードを照合・承認・公開');
  steps.push('npm run snapshot:publish -- --source db   → data/published/public/snapshot.json を更新して検査');
  steps.push('git add data/published/public/snapshot.json && git commit -m "公開：…" && git push   → Netlify が公開版をビルド');
  steps.push('npm run backup   → backups/ に保存（Git 管理外）。PC の外（暗号化した外部ディスクなど）にも写しを置く');
  console.log(`\n次にすること：\n${steps.map((s, i) => `  ${i + 1}. ${s}`).join('\n')}`);
} finally {
  await db.end();
}
