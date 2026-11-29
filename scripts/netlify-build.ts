/**
 * Netlify のビルド入口（netlify.toml の build.command）。DB 接続なしで再現できる。
 *
 *   GM_DEPLOY_CHANNEL=public （既定）
 *     承認済みだけのスナップショット → npm run build:public（漏えい検査つき）→ dist
 *   GM_DEPLOY_CHANNEL=preview
 *     未監修の下書きを含む。サイト保護を有効にしたサイトでだけ使う。
 *     GM_PREVIEW_ACCESS_PROTECTED=true（人がサイト保護の有効化を確認した記録）がなければビルドを止める。
 *     → npm run build:preview → dist-preview → 試作版の検査（noindex・robots・未監修の表示）
 *
 * どちらも出力を netlify-dist/ にコピーし、netlify.toml の publish はそこを指す。
 * スナップショットはリポジトリ内の入力だけから作る（scripts/build-fixture-snapshot.ts）。
 * 本番DBができたら、DB からのスナップショット（npm run snapshot）に切り替える（ADR-0006）。
 */
import { execFileSync } from 'node:child_process';
import { cpSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { verifyPreviewBuild } from './verify-preview-build.ts';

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

console.log(`[netlify-build] channel=${channel} context=${process.env['CONTEXT'] ?? 'local'}`);
run('npx', ['tsx', 'scripts/build-fixture-snapshot.ts', channel]);

let dist: string;
if (channel === 'public') {
  run('npm', ['run', 'build:public']); // 漏えい検査（verify-public-build）を含む
  dist = join(root, 'dist');
} else {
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
console.log(`[netlify-build] published directory: ${OUT}`);
