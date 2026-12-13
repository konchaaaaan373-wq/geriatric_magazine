import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { EDITORIAL_LABEL, loadEditorialPublication } from '../../pipeline/editorial-publication';

const entry = process.env['QUALITY_BUILD'] === 'specimen' ? [] : loadEditorialPublication().pages;

test('the editorial index, sitemap and search link to each approved article once', async ({ page, request }) => {
  test.skip(entry.length === 0);
  await page.goto('/articles/');
  const links = await page.locator('.editorial-index__group li a').evaluateAll((items) => items.map((item) => item.getAttribute('href')));
  const all = entry.map((p) => p.path).sort();
  expect(links.sort()).toEqual(all);
  const sitemap = await (await request.get('/sitemap.xml')).text();
  const locs = [...sitemap.matchAll(/<loc>https?:\/\/[^/]+([^<]+)<\/loc>/g)].map((match) => match[1]);
  expect(locs.filter((loc) => all.includes(loc!)).sort()).toEqual(all);
  const index = await (await request.get('/search/index.json')).json() as { h: string; m: string }[];
  expect(index.filter((item) => item.m.includes(EDITORIAL_LABEL)).map((item) => item.h).sort()).toEqual(all);
});

for (const width of [320, 1440]) {
  test(`AWGS diagnostics and edition comparison at ${width}px`, async ({ page }) => {
    test.skip(entry.length === 0);
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/reference/sarcopenia/awgs-2025/');
    const figure = page.getByRole('figure', { name: '診断に必要な2つの条件' });
    await expect(figure.locator('dt')).toHaveText(['低筋力', '低筋量']);
    await expect(figure.locator('.awgs-figure__decision')).toContainText('両方を満たす場合');
    await expect(figure.locator('.awgs-figure__outcome')).toContainText('身体機能は転帰の評価');
    await figure.locator('.awgs-figure__decision a').click();
    await expect(page).toHaveURL(/#src-AWGS25$/);
    await expect(page.locator('#src-AWGS25')).toContainText('PMID 41188603');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    const figureAxe = await new AxeBuilder({ page }).include('#awgs-criteria').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(figureAxe.violations.map((v) => v.id)).toEqual([]);

    await page.goto('/reference/sarcopenia/awgs-2025-2019-2014/');
    const table = page.getByRole('table', { name: 'AWGSの版による診断条件の違い' });
    await expect(table.getByRole('rowheader')).toHaveText(['2014年版・2019年版', '2025年版']);
    await expect(table.getByRole('cell')).toHaveText([/低筋量 ＋（低筋力 または 身体機能低下）/, /低筋量 かつ 低筋力/]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    const tableAxe = await new AxeBuilder({ page }).include('#awgs-editions').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(tableAxe.violations.map((v) => v.id)).toEqual([]);
  });

  test(`J-CHS editorial first edition at ${width}px`, async ({ page }) => {
    test.skip(entry.length === 0);
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/reference/frailty/');
    await page.locator('.quick-criteria a').click();
    await expect(page).toHaveURL(/\/reference\/frailty\/j-chs-2020\/$/);
    await expect(page.locator('.editorial-article__status')).toContainText(EDITORIAL_LABEL);
    const flow = page.locator('#assessment-flow');
    await expect(flow.locator('.flow__items dt')).toHaveCount(5);
    await expect(flow.locator('.flow__results dt')).toHaveText(['0項目', '1〜2項目', '3〜5項目']);
    const source = flow.getByRole('link', { name: /^出典/ }).first();
    await source.click();
    await expect(page).toHaveURL(/#src-JCHS$/);
    await expect(page.locator('#src-JCHS')).toContainText('配布版230427ver');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(axe.violations.map((v) => v.id)).toEqual([]);
  });
}
