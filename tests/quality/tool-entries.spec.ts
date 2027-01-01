import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync, readdirSync } from 'node:fs';

// 計算ツールへの導線（公開は保留。確認用のビルドだけ）
const build = process.env['QUALITY_BUILD'] ?? 'public';
test.skip(build === 'specimen');

if (build === 'public') test('the public home keeps its two tool cards', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#tools a.tool-card')).toHaveCount(2);
  await expect(page.locator('.htools')).toHaveCount(0);
});

if (build === 'held') test.describe('ways into the calculators', () => {
  test('no page sends the reader to the same tool twice, and only the two kidney readings lead to a kidney estimate', () => {
    const root = 'dist-revision-preview';
    let pages = 0;
    for (const f of readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((x) => x.endsWith('.html') && !x.startsWith('tools/'))) {
      const h = readFileSync(`${root}/${f}`, 'utf8');
      const links = [...h.slice(h.indexOf('<main'), h.indexOf('</main>')).matchAll(/<a\s[^>]*?href="(\/tools\/[^"#]*)"/g)].map((m) => m[1]!);
      expect(links.filter((l, i) => links.indexOf(l) !== i), f).toEqual([]);
      if (/medication|polypharmacy/.test(f)) expect(links, f).toEqual([]);
      const kidney = f.startsWith('articles/egfr-and-ccr-two-numbers') ? ['/tools/egfr-cr/', '/tools/ccr-cockcroft-gault/'] : f.startsWith('articles/creatinine-falls-belt-loosens') ? ['/tools/egfr-cr/'] : [];
      expect(links.filter((l) => /egfr|ccr/.test(l)), f).toEqual(kidney);
      pages++;
    }
    expect(pages).toBeGreaterThan(120);
  });
  test('the scale index names what each direct tool does and ends its list with one way to all tools', async ({ page }) => {
    await page.goto('/reference/scales-and-criteria/');
    const links = await page.locator('main a[href^="/tools/"]').evaluateAll((as) => as.map((a) => [a.getAttribute('href'), a.textContent!.trim()]));
    expect(links).toEqual([['/tools/j-chs-2020/', 'J-CHS 2020で判定する'], ['/tools/awgs-2025/', 'AWGS 2025で判定する'], ['/tools/', '測った値や該当数がそろったら：計算ツール一覧']]);
  });
  test.describe('home', () => {
    test.use({ javaScriptEnabled: false });
    test('one entry shows all seven names by area; only the two judgements open directly', async ({ page }) => {
      await page.goto('/');
      const tools = page.locator('#tools');
      await expect(tools.locator('.tool-card')).toHaveCount(0);
      expect(await tools.locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href')))).toEqual(['/tools/', '/tools/j-chs-2020/', '/tools/awgs-2025/']);
      const entry = tools.locator('a').first();
      for (const name of ['フレイル・筋・歩行', 'J-CHS 2020', 'AWGS 2025', '通常歩行速度', '栄養', '体重減少率・BMI', 'GNRI', '腎機能', 'eGFRcr', '推算CCr']) await expect(entry).toContainText(name);
      await entry.click();
      await expect(page).toHaveURL(/\/tools\/$/);
    });
  });
  for (const scheme of ['light', 'dark'] as const) test(`home entry fits 320–1440px, room to press, focus, WCAG (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/');
    for (const width of [320, 390, 768, 1366, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}`).toBeLessThanOrEqual(0);
      for (const h of await page.locator('#tools a').evaluateAll((as) => as.map((a) => a.getBoundingClientRect().height))) expect(h).toBeGreaterThanOrEqual(44);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    const entry = page.locator('#tools a').first();
    await entry.focus();
    expect(await entry.evaluate((a) => getComputedStyle(a).outlineStyle)).not.toBe('none');
    expect((await new AxeBuilder({ page }).include('#tools').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
  });
});
