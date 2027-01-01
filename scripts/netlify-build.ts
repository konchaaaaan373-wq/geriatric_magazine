/**
 * Netlify のビルド入口（netlify.toml の build.command）。DB 接続なしで再現できる。
 *
 *   GM_DEPLOY_CHANNEL=public （既定）
 *     リポジトリで管理する公開用スナップショット（data/published/public/snapshot.json、承認済みのみ）
 *     → npm run build:public（漏えい検査つき）→ dist。ビルド中にスナップショットを作らない
 *   GM_DEPLOY_CHANNEL=preview
 *     未監修の下書きを含む。サイト保護を有効にしたサイトでだけ使う。
 *     GM_PREVIEW_ACCESS_PROTECTED=true（人がサイト保護の有効化を確認した記録）がなければビルドを止める。
 *     → npm run build:preview → dist-preview → 試作版の検査（noindex・robots・未監修の表示）
 *
 * どちらも出力を netlify-dist/ にコピーし、netlify.toml の publish はそこを指す。
 *
 * 検索エンジンへの公開（2026-12-11 本人が承認）は「公開版・本番（CONTEXT=production）・ALLOW_INDEXING=true」の
 * 3つがそろうときだけ。それ以外（PR の確認用配信・試作版・手元）は ALLOW_INDEXING を外してビルドし、
 * noindex の X-Robots-Tag を書いた _headers を出力に置く。
 * 試作版のスナップショットはリポジトリ内の入力だけから作る（scripts/build-fixture-snapshot.ts）。
 * 公開用の更新方法は pipeline/published-snapshot.ts と ADR-0006 を参照。
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { verifyPreviewBuild } from './verify-preview-build.ts';
import { PUBLIC_SITE_ORIGIN, PRODUCTION_REDIRECTS } from '../src/lib/site-origin.ts';
import { verifyProductionOrigin } from './verify-production-origin.ts';

const root = resolve(import.meta.dirname, '..');
const OUT = join(root, 'netlify-dist');
const raw = process.env['GM_DEPLOY_CHANNEL'] ?? 'public';
if (raw !== 'public' && raw !== 'preview') throw new Error(`GM_DEPLOY_CHANNEL must be "public" or "preview" (got "${raw}")`);
const channel = raw;

const run = (cmd: string, args: string[], env: Record<string, string> = {}) =>
  execFileSync(cmd, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', ...env } });

if (channel === 'preview' && process.env['GM_PREVIEW_ACCESS_PROTECTED'] !== 'true') {
  console.error(
    [
      'Preview build refused: this build contains unreviewed drafts.',
      'Enable Netlify site protection (password, scope "Production and previews") on this site first,',
      'then set GM_PREVIEW_ACCESS_PROTECTED=true in this site\'s environment variables.',
      'After the first deploy, confirm that an unauthenticated request is rejected (docs/adr/0006).',
    ].join('\n'),
  );
  process.exit(1);
}

const context = process.env['CONTEXT'] ?? 'local';
const allowIndexing = channel === 'public' && context === 'production' && process.env['ALLOW_INDEXING'] === 'true';
console.log(`[netlify-build] channel=${channel} context=${context} indexing=${allowIndexing ? 'allowed' : 'noindex'}`);

let dist: string;
if (channel === 'public') {
  // SNAPSHOT_FILE で別のファイルを読ませない（公開は常にコミット済みの公開用スナップショット）
  run('npm', ['run', 'build:public'], {
    SNAPSHOT_FILE: '', ALLOW_INDEXING: allowIndexing ? 'true' : '',
    // 本番では過去の環境変数 SITE_URL も上書きして、すべての絶対URLを正本へ統一する。
    ...(allowIndexing ? { SITE_URL: PUBLIC_SITE_ORIGIN } : {}),
  }); // 漏えい検査（verify-public-build）を含む
  dist = join(root, 'dist');
} else {
  run('npx', ['tsx', 'scripts/build-fixture-snapshot.ts', 'preview']);
  run('npm', ['run', 'build:preview']);
  dist = join(root, 'dist-preview');
  const problems = verifyPreviewBuild(dist);
  if (problems.length) {
    console.error(`preview build check failed:\n${problems.slice(0, 50).join('\n')}`);
    process.exit(1);
  }
  console.log(`preview build check passed (${dist})`);
}

rmSync(OUT, { recursive: true, force: true });
cpSync(dist, OUT, { recursive: true });
// 索引を許可しない配信は、ページの meta と robots.txt に加えてヘッダでも noindex にする
if (!allowIndexing) writeFileSync(join(OUT, '_headers'), '/*\n  X-Robots-Tag: noindex, nofollow, noarchive\n');
// 旧ホストとドメイン直下からの転送は索引を許可した公開本番だけ。試作版・PR配信へは追加しない。
if (allowIndexing) {
  const redirectsFile = join(OUT, '_redirects');
  const existing = existsSync(redirectsFile) ? readFileSync(redirectsFile, 'utf8') : '';
  writeFileSync(redirectsFile, PRODUCTION_REDIRECTS.join('\n') + '\n' + existing);
  const problems = verifyProductionOrigin(OUT);
  if (problems.length) throw new Error(`production origin check failed:\n${problems.join('\n')}`);
  console.log('[netlify-build] production origin check passed');
}
console.log(`[netlify-build] published directory: ${OUT}`);
