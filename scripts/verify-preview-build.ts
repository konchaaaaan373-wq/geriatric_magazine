/**
 * 試作版（preview）の出力検査。未監修の下書きを含むため、次を全ページで確認する。
 * - 検索エンジンに載らない（noindex、robots.txt で全拒否、サイトマップは空）
 * - 未監修であることが分かる（試作版の帯）
 * アクセス制限そのものはビルドでは確かめられない。配信後に未認証で拒否されることを別途確認する（ADR-0006）。
 * 使い方：tsx scripts/verify-preview-build.ts [dist-preview]
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isMainModule } from '../pipeline/is-main.ts';

function htmlFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? htmlFiles(p) : n.endsWith('.html') ? [p] : [];
  });
}

export function verifyPreviewBuild(dist: string): string[] {
  const problems: string[] = [];
  const robots = existsSync(join(dist, 'robots.txt')) ? readFileSync(join(dist, 'robots.txt'), 'utf8') : '';
  if (!/Disallow: \/\s*$/m.test(robots) || /^Allow:\s*\/\S*/m.test(robots)) problems.push('robots.txt must disallow all');
  const sitemap = existsSync(join(dist, 'sitemap.xml')) ? readFileSync(join(dist, 'sitemap.xml'), 'utf8') : '';
  if (/<url>/.test(sitemap)) problems.push('preview sitemap must list no pages');
  const pages = existsSync(dist) ? htmlFiles(dist) : [];
  if (pages.length === 0) problems.push('no pages built');
  for (const f of pages) {
    const t = readFileSync(f, 'utf8');
    const rel = f.slice(dist.length + 1);
    if (!/<meta name="robots" content="noindex/.test(t)) problems.push(`${rel}: noindex meta missing`);
    if (!t.includes('preview-bar')) problems.push(`${rel}: preview (unreviewed) banner missing`);
  }
  return problems;
}

const isMain = isMainModule(import.meta.url);
if (isMain) {
  const dist = resolve(process.argv[2] ?? 'dist-preview');
  const problems = verifyPreviewBuild(dist);
  if (problems.length) {
    console.error(`preview build check failed:\n${problems.slice(0, 50).join('\n')}`);
    process.exit(1);
  }
  console.log(`preview build check passed (${dist})`);
}
