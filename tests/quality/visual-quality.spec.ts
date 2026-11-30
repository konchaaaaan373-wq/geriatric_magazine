import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const specimen = process.env['QUALITY_BUILD'] === 'specimen';
const pages = ['/', '/evidence/', '/learn/', '/topics/', '/topics/cga/', ...(specimen ? ['/evidence/SPECIMEN-001/', '/learn/layout-reading/'] : [])];
for (const width of [320, 390, 720, 1440]) {
  test(`${width}px: reflow, focus, and WCAG rules (${specimen ? 'synthetic' : 'public empty'})`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
    for (const p of pages) {
      await page.goto(p);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), p).toBeLessThanOrEqual(0);
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(r.violations.map((v) => `${p}: ${v.id} ${v.nodes[0]?.target}`)).toEqual([]);
    }
    await page.goto('/');
    await page.keyboard.press('Tab');
    await expect(page.locator(':focus')).toHaveText('本文へ移動');
    await page.keyboard.press('Enter');
    await expect(page.locator('main')).toBeFocused();
  });
}

test('public empty screens remove nonfunctional filters and repeated states', async ({ page }) => {
  test.skip(specimen);
  await page.goto('/');
  await expect(page.getByRole('search')).toHaveCount(0);
  await expect(page.getByText('研究・記事の公開を準備しています')).toBeVisible();
  await page.goto('/evidence/');
  await expect(page.locator('#filters')).toBeHidden();
  await expect(page.locator('#pager')).toBeHidden();
  await expect(page.locator('#result-count')).toBeHidden();
  await expect(page.getByText('研究の公開を準備しています', { exact: true })).toBeVisible();
  await page.goto('/topics/cga/');
  await expect(page.locator('.publication-empty')).toHaveCount(1);
});

test('populated filters work by keyboard and URL, zero results can be reset', async ({ page }) => {
  test.skip(!specimen);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/evidence/');
  await expect(page.locator('#ev-list > li')).toHaveCount(12);
  await expect(page.locator('#f-year')).toBeHidden();
  await page.locator('#advanced-filters summary').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#f-year')).toBeVisible();
  await page.selectOption('#f-year', '2026');
  await page.fill('#f-q', 'no-match-xyz');
  await expect(page.locator('#empty-filtered')).toBeVisible();
  await page.click('#empty-reset');
  await expect(page.locator('#ev-list > li')).toHaveCount(12);
  await expect(page.locator('#pager')).toBeHidden();
  await page.goto('/evidence/?design=rct');
  await expect(page.locator('#f-design')).toBeVisible();
  await expect(page.locator('#ev-list > li')).toHaveCount(6);
});

test('failed search fetch preserves readable rows and explains the problem', async ({ page }) => {
  test.skip(!specimen);
  await page.route('**/evidence/index.json', (route) => route.abort());
  await page.goto('/evidence/');
  await expect(page.locator('#search-error')).toBeVisible();
  await expect(page.locator('#ev-list > li')).toHaveCount(12);
  await expect(page.locator('#f-q')).toBeDisabled();
});

test('synthetic results keep exact intervals and never pretend human verification', async ({ page }) => {
  test.skip(!specimen);
  await page.goto('/evidence/SPECIMEN-001/');
  await expect(page.locator('table.outcomes')).toContainText('97.5%片側CI 0.7〜∞');
  await expect(page.locator('table.outcomes')).not.toContainText('98%');
  await expect(page.locator('table.outcomes')).not.toContainText('照合済み');
  await expect(page.locator('.preview-bar')).toContainText('実在の研究・研究結果ではありません');
});

test('record evidence screens for visual review', async ({ page }, info) => {
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height });
    for (const p of pages) {
      await page.goto(p); await page.evaluate(() => document.fonts.ready);
      const name = `${specimen ? 'specimen' : 'empty'}-${p === '/' ? 'home' : p.split('/').filter(Boolean).join('-')}-${width}.jpg`;
      await page.screenshot({ path: info.outputPath(name), type: 'jpeg', quality: 85 });
      await info.attach(name, { path: info.outputPath(name), contentType: 'image/jpeg' });
    }
  }
});
