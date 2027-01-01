import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { LEGACY_SITE_ORIGIN, PRODUCTION_DOMAIN_REDIRECT, PRODUCTION_REDIRECTS, PUBLIC_SITE_ORIGIN } from '../../src/lib/site-origin.ts';
import { verifyProductionOrigin } from '../../scripts/verify-production-origin.ts';

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
const html = (path: string, origin: string = PUBLIC_SITE_ORIGIN, ldOrigin: string = origin) =>
  `<link rel="canonical" href="${origin}${path}"><meta property="og:url" content="${origin}${path}"><script type="application/ld+json">{"url":"${ldOrigin}${path}"}</script>`;
const fixture = (overrides: Record<string, string> = {}) => {
  const d = mkdtempSync(join(tmpdir(), 'gm-origin-'));
  dirs.push(d);
  const files = {
    'index.html': html('/'),
    'reference/test/index.html': html('/reference/test/'),
    'robots.txt': `User-agent: *\nAllow: /\nSitemap: ${PUBLIC_SITE_ORIGIN}/sitemap.xml\n`,
    'sitemap.xml': `<urlset><url><loc>${PUBLIC_SITE_ORIGIN}/</loc></url><url><loc>${PUBLIC_SITE_ORIGIN}/reference/test/</loc></url></urlset>`,
    'feed.xml': `<rss><channel><link>${PUBLIC_SITE_ORIGIN}/</link><atom:link href="${PUBLIC_SITE_ORIGIN}/feed.xml"/></channel></rss>`,
    '_redirects': PRODUCTION_REDIRECTS.join('\n') + '\n',
    ...overrides,
  };
  for (const [path, content] of Object.entries(files)) {
    const file = join(d, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  return d;
};

describe('production domain migration', () => {
  it('keeps canonical, OGP, JSON-LD, sitemap, robots and RSS aligned and redirects the legacy host', () => {
    expect(PUBLIC_SITE_ORIGIN).toBe('https://med.rounen.jp');
    expect(PRODUCTION_DOMAIN_REDIRECT).toBe('https://geriatrics-magazine.netlify.app/* https://med.rounen.jp/:splat 301!');
    expect(verifyProductionOrigin(fixture())).toEqual([]);
  });
  it('refuses old sitemap, robots and RSS URLs or missing 301', () => {
    const errors = verifyProductionOrigin(fixture({
      'sitemap.xml': `<loc>${LEGACY_SITE_ORIGIN}/</loc>`,
      'robots.txt': `Sitemap: ${LEGACY_SITE_ORIGIN}/sitemap.xml`,
      'feed.xml': `<link>${LEGACY_SITE_ORIGIN}/</link>`,
      '_redirects': '',
    })).join('\n');
    for (const part of ['sitemap.xml: legacy origin', 'robots.txt: legacy origin', 'feed.xml: legacy origin', 'missing or misordered host-specific rules']) expect(errors).toContain(part);
  });
  it('refuses mismatch on a nested page, including JSON-LD', () => {
    const errors = verifyProductionOrigin(fixture({ 'reference/test/index.html': html('/reference/test/', LEGACY_SITE_ORIGIN) })).join('\n');
    for (const part of ['canonical does not match sitemap', 'og:url does not match sitemap', 'legacy origin in JSON-LD']) expect(errors).toContain(part);
  });

  // Netlify の規則の選び方（上から最初に合ったもの、:splat は * に入った文字列）を最小限に再現し、転送先を確かめる
  const resolve = (url: string): { to: string; status: string } | null => {
    for (const rule of PRODUCTION_REDIRECTS) {
      const [from, to, status] = rule.split(' ') as [string, string, string];
      if (from.endsWith('/*') ? url.startsWith(from.slice(0, -1)) : url === from) return { to: to.replace(':splat', from.endsWith('/*') ? url.slice(from.length - 1) : ''), status };
    }
    return null;
  };
  it('sends only the apex root with a provisional 302, and everything below with 301 to the same path', () => {
    for (const scheme of ['https', 'http']) {
      expect(resolve(`${scheme}://rounen.jp/`)).toEqual({ to: 'https://med.rounen.jp/', status: '302!' });
      expect(resolve(`${scheme}://rounen.jp/reference/frailty/`)).toEqual({ to: 'https://med.rounen.jp/reference/frailty/', status: '301!' });
      expect(resolve(`${scheme}://rounen.jp/feed.xml`)).toEqual({ to: 'https://med.rounen.jp/feed.xml', status: '301!' });
    }
    expect(resolve(`${LEGACY_SITE_ORIGIN}/`)).toEqual({ to: 'https://med.rounen.jp/', status: '301!' });
  });
  it('forces every host rule over files on disk, and never redirects the public host itself (no loop)', () => {
    for (const rule of PRODUCTION_REDIRECTS) expect(rule).toMatch(/ 30[12]!$/);
    expect(resolve('https://med.rounen.jp/')).toBeNull();
    expect(resolve('https://med.rounen.jp/about/')).toBeNull();
    const looped = verifyProductionOrigin(fixture({ '_redirects': [...PRODUCTION_REDIRECTS, 'https://med.rounen.jp/* https://med.rounen.jp/:splat 301!'].join('\n') }));
    expect(looped).toEqual(['redirects: rule from the public host (loop)']);
  });
  it('refuses the apex 301 placed before its 302 (the root would be cached permanently)', () => {
    const [legacy, root, below, ...rest] = PRODUCTION_REDIRECTS;
    expect(verifyProductionOrigin(fixture({ '_redirects': [legacy, below, root, ...rest].join('\n') }))).toEqual(['redirects: missing or misordered host-specific rules']);
  });
});
