import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const specimen = process.env['QUALITY_BUILD'] === 'specimen';
const pages = ['/', '/reference/', '/perspectives/', '/evidence/', '/learn/', '/topics/', '/topics/cga/', ...(specimen ? [
  '/evidence/SPECIMEN-001/', '/learn/layout-reading/',
  '/reference/specimen/', '/reference/specimen/criteria-2/', '/reference/specimen/criteria-1/', '/reference/specimen/comparison/', '/perspectives/specimen-review/',
] : [])];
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

// 夜の配色（prefers-color-scheme: dark）も同じ WCAG 規則で確かめる（docs/design/direction.md：暖色の暗色）
for (const width of [390, 1440]) {
  test(`${width}px dark scheme: WCAG rules (${specimen ? 'synthetic' : 'public empty'})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
    for (const p of pages) {
      await page.goto(p);
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(r.violations.map((v) => `${p}: ${v.id} ${v.nodes[0]?.target}`)).toEqual([]);
    }
  });
}

test('public empty screens remove nonfunctional filters and repeated states', async ({ page }) => {
  test.skip(specimen);
  await page.goto('/');
  await expect(page.getByRole('search')).toHaveCount(0);
  await expect(page.getByText('原著との照合と監修を終えた研究から掲載します。')).toBeVisible();
  // 公開0件でも、三本柱の入口と準備中のページ名は見える。未承認ページへのリンクはない
  await expect(page.getByRole('region', { name: '基本概念・診断基準' }).getByText('AWGS 2025診断基準')).toBeVisible();
  await expect(page.locator('a[href^="/reference/sarcopenia"]')).toHaveCount(0);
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
  await expect(page.locator('#f-lang')).toBeHidden();
  await page.locator('#advanced-filters summary').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#f-lang')).toBeVisible();
  // 模式データの出版年は 2026 年だけ：選んでも結果が変わらない条件は出さない（UI-03）
  await expect(page.locator('#f-year')).toHaveCount(0);
  await page.selectOption('#f-lang', 'ja');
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

// Reference・論説の表示見本（ADR-0013）。模式クラスタだけ。実在の基準名・値は使わない
test('reference specimen: old edition links to the latest, table and SVG figure carry the same values', async ({ page, request }) => {
  test.skip(!specimen);
  await page.goto('/reference/specimen/criteria-1/');
  const note = page.getByRole('note').filter({ hasText: 'これは旧版' });
  await expect(note).toBeVisible();
  await note.getByRole('link', { name: '模式基準 第2版' }).click();
  await expect(page).toHaveURL(/\/reference\/specimen\/criteria-2\/$/);
  await expect(page.locator('.ref__facts')).toContainText('最新版');
  await expect(page.locator('.ref__facts').getByRole('link', { name: '模式基準 第1版' })).toBeVisible();
  // 表は先頭近くにあり、キーボードで横に移動できる
  const region = page.getByRole('region', { name: /模式基準 第2版の基準/ });
  await region.focus();
  await expect(region).toBeFocused();
  const values = await page.locator('#tables .ftable__value').allTextContents();
  expect(values).toContain('< 11 模式単位');
  const svg = await (await request.get('/figures/specimen-criteria-2-criteria.svg')).text();
  for (const v of values) expect(svg.replace(/&lt;/g, '<')).toContain(v);
  await expect(page.locator('img[src="/figures/specimen-criteria-2-criteria.svg"]')).toHaveAttribute('alt', /内容は本文の表と同じ/);
});

test('reference specimen: comparison marks changes on the newer edition only', async ({ page }) => {
  test.skip(!specimen);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/reference/specimen/comparison/');
  const table = page.locator('#tables table');
  await expect(table.locator('td.is-changed')).toHaveCount(1);
  await expect(table.locator('td.is-added')).toHaveCount(2);
  await expect(table.locator('td.is-removed')).toHaveCount(1);
  // 状態は色だけでなく文字でも示す
  await expect(table.locator('td.is-changed .ftable__state')).toHaveText('変更');
  // 表記が違うだけの行は、追加・削除と言わずに「同じ表記の項目なし」と書く
  await expect(table.getByText('この版に同じ表記の項目なし')).toHaveCount(2);
  await expect(page.locator('#tables .ftable__notes')).toContainText('横に並ばない行が2行');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('perspective specimen: statement kinds are labelled and the editorial byline is not a personal name', async ({ page }) => {
  test.skip(!specimen);
  await page.goto('/perspectives/specimen-review/');
  await expect(page.getByText('この論説は編集部によるもので、特定の専門家個人の意見ではありません。')).toBeVisible();
  await expect(page.locator('.pv__st .pv__tag')).toHaveText(['基準・指針の記載', '編集部の解釈', '仮説']);
  await expect(page.locator('.pv__section--counter h2')).toContainText('異なる立場・反論');
  await page.locator('.pv__st .cite').first().click();
  await expect(page).toHaveURL(/#ref-1$/);
});
