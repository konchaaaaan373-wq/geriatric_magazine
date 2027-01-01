/** 本番出力のドメイン移行の回帰検査。医学本文・公開ゲートには触れない。 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LEGACY_SITE_ORIGIN, PRODUCTION_REDIRECTS, PUBLIC_SITE_ORIGIN } from '../src/lib/site-origin.ts';

const attr = (tag: string, key: string): string | undefined =>
  new RegExp(`(?:^|\\s)${key}\\s*=\\s*["']([^"']*)["']`, 'i').exec(tag)?.[1];

/** Netlify の public / production / ALLOW_INDEXING=true の出力だけを検査する。 */
export function verifyProductionOrigin(dist: string): string[] {
  const problems: string[] = [];
  const read = (file: string): string => {
    const path = join(dist, file);
    if (!existsSync(path)) {
      problems.push(`missing output: ${file}`);
      return '';
    }
    return readFileSync(path, 'utf8');
  };
  const sitemap = read('sitemap.xml');
  const robots = read('robots.txt');
  const feed = read('feed.xml');
  const redirects = read('_redirects');

  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!);
  if (!urls.includes(PUBLIC_SITE_ORIGIN + '/')) problems.push('sitemap: missing production home URL');
  if (!robots.split(/\r?\n/).includes(`Sitemap: ${PUBLIC_SITE_ORIGIN}/sitemap.xml`)) problems.push('robots: wrong sitemap URL');
  for (const [file, contents] of [['sitemap.xml', sitemap], ['robots.txt', robots], ['feed.xml', feed]] as const) {
    if (contents.includes(LEGACY_SITE_ORIGIN)) problems.push(`${file}: legacy origin`);
  }
  if (!feed.includes(`<link>${PUBLIC_SITE_ORIGIN}/</link>`) || !feed.includes(`href="${PUBLIC_SITE_ORIGIN}/feed.xml"`)) problems.push('feed: wrong channel or self URL');
  // 最初に合った規則が使われるため、ホスト指定の転送は決めた順のまま先頭に置く。転送元が公開先のホストになる規則は循環するので拒否する
  const rules = redirects.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'));
  if (PRODUCTION_REDIRECTS.some((rule, i) => rules[i] !== rule)) problems.push('redirects: missing or misordered host-specific rules');
  if (rules.some((l) => l.trim().startsWith(PUBLIC_SITE_ORIGIN))) problems.push('redirects: rule from the public host (loop)');

  for (const loc of new Set(urls)) {
    let url: URL;
    try { url = new URL(loc); } catch {
      problems.push(`sitemap: invalid URL ${loc}`);
      continue;
    }
    if (url.origin !== PUBLIC_SITE_ORIGIN || url.search || url.hash || !url.pathname.endsWith('/')) {
      problems.push(`sitemap: non-canonical URL ${loc}`);
      continue;
    }
    const file = join(...url.pathname.split('/').filter(Boolean), 'index.html');
    const html = read(file);
    const tags = [...html.matchAll(/<(?:link|meta)\b[^>]*>/gi)].map((m) => m[0]!);
    const canonical = tags.filter((t) => attr(t, 'rel') === 'canonical').map((t) => attr(t, 'href'));
    const og = tags.filter((t) => attr(t, 'property') === 'og:url').map((t) => attr(t, 'content'));
    if (canonical.length !== 1 || canonical[0] !== loc) problems.push(`${file}: canonical does not match sitemap`);
    if (og.length !== 1 || og[0] !== loc) problems.push(`${file}: og:url does not match sitemap`);
    for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      if (attr(m[1]!, 'type') === 'application/ld+json' && m[2]!.includes(LEGACY_SITE_ORIGIN)) problems.push(`${file}: legacy origin in JSON-LD`);
    }
  }
  return problems;
}
