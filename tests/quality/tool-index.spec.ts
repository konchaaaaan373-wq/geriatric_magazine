import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// 計算ツールの索引（/tools/、確認用のビルドだけ）
const build = process.env['QUALITY_BUILD'] ?? 'public';
const ORDER = ['j-chs-2020', 'awgs-2025', 'gait-speed', 'weight-change', 'gnri-lorentz', 'egfr-cr', 'ccr-cockcroft-gault'].map((id) => `/tools/${id}/`);
const ROW = '.tindex__rows a';
test.skip(build === 'specimen');

if (build === 'public') test('the index stays out of the public tools page', async ({ page }) => {
  await page.goto('/tools/');
  await expect(page.locator('.tindex')).toHaveCount(0);
  await expect(page.locator('a.tool-card')).toHaveCount(2);
});

if (build === 'held') test.describe('tool index', () => {
  for (const js of [true, false]) test.describe(js ? 'with JavaScript' : 'without JavaScript', () => {
    test.use({ javaScriptEnabled: js });
    for (const [width, height] of [[390, 844], [1366, 768]] as const) test(`all seven tools sit in the first ${width}×${height} screen, alike and in a fixed order`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/tools/');
      const rows = page.locator(ROW);
      expect(await rows.evaluateAll((as) => as.map((a) => a.getAttribute('href')))).toEqual(ORDER);
      const boxes = await rows.evaluateAll((as) => as.map((a) => { const r = a.getBoundingClientRect(); const li = a.parentElement!.getBoundingClientRect(); return { height: Math.round(r.height), bottom: r.bottom, full: Math.round(r.width) === Math.round(li.width) }; }));
      expect(Math.max(...boxes.map((b) => b.bottom))).toBeLessThanOrEqual(height);
      expect(new Set(boxes.map((b) => b.height)).size).toBe(1);
      for (const b of boxes) { expect(b.height).toBeGreaterThanOrEqual(44); expect(b.full).toBe(true); }
      // 行の右端の余白を押しても開く
      const last = (await rows.last().boundingBox())!;
      await page.mouse.click(last.x + last.width - 40, last.y + 4);
      await expect(page).toHaveURL(/\/tools\/ccr-cockcroft-gault\/$/);
    });
  });
  test('the bookmark name, the look-alikes, and the reading below the index', async ({ page }) => {
    await page.goto('/tools/');
    await expect(page).toHaveTitle('計算ツール一覧：フレイル・栄養・腎機能｜老年医学マガジン');
    await expect(page.getByRole('link', { name: /^eGFRcr.*mL\/分\/1\.73 m²$/ })).toHaveCount(1);
    await expect(page.getByRole('link', { name: /^推算CCr.*Cockcroft-Gault式.*実体重.*mL\/分$/ })).toHaveCount(1);
    await expect(page.getByRole('link', { name: /^GNRI.*Lorentz式/ })).toHaveCount(1);
    await expect(page.locator('.tindex')).toContainText('eGFRとCCrは別の指標');
    await expect(page.locator('.tindex :is(button, input, form)')).toHaveCount(0);
    const before = page.getByRole('navigation', { name: '使う前に' });
    await expect(before.locator('a[href^="/reference/scales-and-criteria/"]')).toHaveCount(1);
    expect((await before.boundingBox())!.y).toBeGreaterThan((await page.locator(ROW).last().boundingBox())!.y);
  });
  test('the keyboard walks the rows in order with a visible outline, and Enter opens one', async ({ page }) => {
    await page.goto('/tools/');
    await page.locator(ROW).first().focus();
    for (const href of ORDER) {
      const at = page.locator(':focus');
      await expect(at).toHaveAttribute('href', href);
      expect(await at.evaluate((a) => { const s = getComputedStyle(a); return [s.outlineStyle, parseFloat(s.outlineWidth) >= 2]; })).toEqual(['solid', true]);
      if (href !== ORDER.at(-1)) await page.keyboard.press('Tab');
    }
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`${ORDER.at(-1)}$`));
  });
  for (const scheme of ['light', 'dark'] as const) test(`fits 320–1440px and enlarged text, WCAG (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/tools/');
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    for (const width of [320, 360, 390, 430, 768, 1024, 1366, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await overflow(), `${width}`).toBeLessThanOrEqual(0);
      expect(await page.locator(`${ROW}, ${ROW} span:not(.visually-hidden)`).evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').length), `${width}`).toBe(0);
      for (const h of await page.locator(ROW).evaluateAll((as) => as.map((a) => a.getBoundingClientRect().height))) expect(h).toBeGreaterThanOrEqual(44);
      if (width === 320 || width === 1366) expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
    }
    await page.setViewportSize({ width: 320, height: 844 });
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    expect(await overflow(), 'text 200%').toBeLessThanOrEqual(0);
  });
});
