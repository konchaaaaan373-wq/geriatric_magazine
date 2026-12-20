import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const snapshot = JSON.parse(readFileSync(new URL('../../data/snapshots/preview/snapshot.json', import.meta.url), 'utf8')) as {
  articles: { slug: string; audience: 'public' | 'professional' }[];
};

test('general reading lists show only their reader audience, without removing professional detail URLs', async ({ page }) => {
  const general = snapshot.articles.filter(a => a.audience === 'public');
  await page.goto('/learn/');
  expect(await page.locator('.learn-list h2 a').evaluateAll(links => links.map(a => a.getAttribute('href')).sort())).toEqual(general.map(a => '/learn/' + a.slug + '/').sort());
  await page.goto('/');
  const homeLinks = await page.locator('#learn a[href^="/learn/"]').evaluateAll(links => links.map(a => a.getAttribute('href')));
  for (const a of snapshot.articles.filter(a => a.audience === 'professional')) {
    expect(homeLinks).not.toContain('/learn/' + a.slug + '/');
    await page.goto('/learn/' + a.slug + '/');
    await expect(page.locator('.article__head .kicker')).toContainText('医療・介護職向け');
  }
});
