import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { verifyPreviewBuild } from '../../scripts/verify-preview-build.ts';

const page = (extra = '') => `<html><head>${extra}</head><body><div class="preview-bar">試作版</div></body></html>`;
function site(files: Record<string, string>) {
  const d = mkdtempSync(join(tmpdir(), 'gm-prev-'));
  for (const [f, c] of Object.entries(files)) {
    mkdirSync(join(d, f, '..'), { recursive: true });
    writeFileSync(join(d, f), c);
  }
  return d;
}
const ok = { 'sitemap.xml': '<urlset>\n</urlset>', 'robots.txt': 'User-agent: *\nDisallow: /\n', 'index.html': page('<meta name="robots" content="noindex, nofollow">') };

describe('verifyPreviewBuild', () => {
  it('passes a noindex, banner-marked, robots-closed build', () => {
    expect(verifyPreviewBuild(site(ok))).toEqual([]);
  });
  it('rejects a Google-Extended allow group even when the wildcard blocks all', () => {
    expect(verifyPreviewBuild(site({ ...ok, 'robots.txt': 'User-agent: *\nDisallow: /\n\nUser-agent: Google-Extended\nAllow: /\nDisallow: /internal/\n' }))).toContain('robots.txt must disallow all');
  });
  it('fails when a page lacks noindex or the unreviewed banner, robots is open, or a sitemap ships', () => {
    const p = verifyPreviewBuild(site({ ...ok, 'robots.txt': 'User-agent: *\nAllow: /\n', 'sitemap.xml': '<urlset><url><loc>/x/</loc></url></urlset>', 'a/index.html': '<html></html>' }));
    expect(p.join('\n')).toMatch(/robots.txt must disallow all/);
    expect(p.join('\n')).toMatch(/sitemap/);
    expect(p.join('\n')).toMatch(/a\/index.html: noindex meta missing/);
    expect(p.join('\n')).toMatch(/a\/index.html: preview \(unreviewed\) banner missing/);
  });
});
