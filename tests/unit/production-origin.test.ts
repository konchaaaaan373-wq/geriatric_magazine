import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { LEGACY_SITE_ORIGIN, PRODUCTION_DOMAIN_REDIRECT, PUBLIC_SITE_ORIGIN } from '../../src/lib/site-origin.ts';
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
    '_redirects': PRODUCTION_DOMAIN_REDIRECT + '\n',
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
  it('keeps canonical, OGP, JSON-LD, sitemap, robots and RSS aligned and redirects only the legacy host', () => {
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
    for (const part of ['sitemap.xml: legacy origin', 'robots.txt: legacy origin', 'feed.xml: legacy origin', 'missing host-specific 301']) expect(errors).toContain(part);
  });
  it('refuses mismatch on a nested page, including JSON-LD', () => {
    const errors = verifyProductionOrigin(fixture({ 'reference/test/index.html': html('/reference/test/', LEGACY_SITE_ORIGIN) })).join('\n');
    for (const part of ['canonical does not match sitemap', 'og:url does not match sitemap', 'legacy origin in JSON-LD']) expect(errors).toContain(part);
  });
});
