import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { renderPublish } from '../../pipeline/review/render-publish.ts';
import type { PageContext } from '../../pipeline/review/render.ts';

const ctx: PageContext = { reviewerId: 'specimen', reviewerName: '表示試験', roles: ['publisher'], csrf: 'specimen', flash: null };
const data = { live: [], waiting: 4, last: null, running: false };
const primary = '承認済みをまとめて公開し、公開用 PR を作る';

for (const width of [320, 390, 1440]) {
  test(`publication workbench: ${width}px reflow, accessible action and keyboard`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
    await page.setContent(renderPublish(ctx, data));
    const button = page.getByRole('button', { name: primary, exact: true });
    await expect(button).toBeVisible();
    await expect(page.locator('input[name="op"][value="publish_approved_snapshot"]')).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(axe.violations).toEqual([]);
    let reached = false;
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab');
      if (await button.evaluate(el => el === document.activeElement)) { reached = true; break; }
    }
    expect(reached).toBe(true);
  });
}

test('publication workbench: reflows at CSS 200% zoom (browser zoom is separate)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.setContent(renderPublish(ctx, data));
  await page.evaluate(() => { document.body.style.zoom = '200%'; });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.getByRole('button', { name: primary, exact: true })).toBeVisible();
});

test('publication workbench: no second action while running or without a publisher role', async ({ page }) => {
  await page.setContent(renderPublish(ctx, { ...data, running: true }));
  await expect(page.getByRole('button', { name: primary, exact: true })).toHaveCount(0);
  await page.setContent(renderPublish({ ...ctx, roles: ['verifier'] }, data));
  await expect(page.getByRole('button', { name: primary, exact: true })).toHaveCount(0);
  await expect(page.locator('input[name="op"][value="publish_snapshot"]')).toHaveCount(0);
});
