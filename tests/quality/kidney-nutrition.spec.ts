import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// 腎機能・栄養の読み物4本（公開は保留。確認用のビルドだけ）
const build = process.env['QUALITY_BUILD'] ?? 'public';
test.skip(build === 'specimen');
const PAGES = [
  { slug: 'egfr-and-ccr-two-numbers', theme: 'medication', pair: 'creatinine-falls-belt-loosens', tools: ['egfr-cr', 'ccr-cockcroft-gault'], rows: 3, find: '推算CCr' },
  { slug: 'creatinine-falls-belt-loosens', theme: 'sarcopenia', pair: 'egfr-and-ccr-two-numbers', tools: ['egfr-cr'], rows: 0, find: 'シスタチンC' },
  { slug: 'gnri-low-after-eating-again', theme: 'nutrition', pair: 'gnri-two-answers', tools: ['gnri-lorentz'], rows: 0, find: 'Bouillanne' },
  { slug: 'gnri-two-answers', theme: 'nutrition', pair: 'gnri-low-after-eating-again', tools: ['gnri-lorentz'], rows: 3, find: 'Lorentz' },
];

if (build === 'public') test('the four readings stay out of the public build', async ({ page }) => {
  for (const p of PAGES) expect((await page.goto(`/articles/${p.slug}/`))!.status(), p.slug).toBe(404);
  for (const path of ['/search/index.json', '/sitemap.xml', '/articles/', '/']) {
    const text = await (await page.request.get(path)).text();
    for (const p of PAGES) expect(text, path).not.toContain(p.slug);
  }
});

if (build === 'held') for (const p of PAGES) test.describe(p.slug, () => {
  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });
    test('labelled as an unreviewed draft, sourced, and linked to its pair and calculators', async ({ page }) => {
      await page.goto(`/articles/${p.slug}/`);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('.editorial-article__status')).toContainText('原稿（医学監修前）');
      await expect(page.locator('.editorial-article__status')).toContainText('2027-01-01');
      await expect(page.locator('.editorial-article__status')).toContainText('公開前の確認用');
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
      await expect(page.locator('.editorial-article__lead')).toContainText('架空の例');
      await expect(page.locator('.editorial-article__body tbody tr')).toHaveCount(p.rows);
      const related = page.locator('.editorial-article__related');
      for (const href of [`/articles/${p.pair}/`, ...p.tools.map((t) => `/tools/${t}/`)]) await expect(related.locator(`a[href="${href}"]`), href).toHaveCount(1);
      for (const href of new Set(await page.locator('main a[href^="#"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')!)))) await expect(page.locator(href), href).toHaveCount(1);
      for (const source of await page.locator('.source-check').all()) await expect(source).toContainText('確認範囲は');
    });
  });
  test('listed under its area and found by search', async ({ page }) => {
    await page.goto('/articles/');
    const entry = page.locator(`#${p.theme} li`, { has: page.locator(`a[href="/articles/${p.slug}/"]`) });
    await expect(entry).toContainText('原稿（医学監修前）');
    await page.goto(`/search/?q=${encodeURIComponent(p.find)}`);
    await expect(page.locator(`main a[href="/articles/${p.slug}/"]`).first()).toBeVisible();
  });
  for (const scheme of ['light', 'dark'] as const) test(`fits 320–1440px and passes WCAG (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(`/articles/${p.slug}/`);
    for (const width of [320, 390, 768, 1366, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}`).toBeLessThanOrEqual(0);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
  });
});

if (build === 'held') test('the numbers in the text are the ones the calculators show', async ({ page }) => {
  const check = async (tool: string, sex: 'male' | 'female', fields: Record<string, string>, expected: string[]) => {
    await page.goto(`/tools/${tool}/`);
    await page.getByRole('radio', { name: sex === 'male' ? '男性' : '女性' }).check();
    for (const [name, value] of Object.entries(fields)) await page.fill(`#mt-${name}`, value);
    for (const text of expected) await expect(page.locator('main'), `${tool} ${text}`).toContainText(text);
  };
  await check('egfr-cr', 'female', { age: '84', cr: '0.8', height: '145', weight: '40' }, ['51.3', '37.7', '1.27 m²']);
  await check('ccr-cockcroft-gault', 'female', { age: '84', cr: '0.8', actual: '40' }, ['33.1']);
  await check('egfr-cr', 'male', { age: '80', cr: '0.9' }, ['61.9']);
  await check('egfr-cr', 'male', { age: '80', cr: '0.7' }, ['81.5']);
  await check('gnri-lorentz', 'female', { height: '150', actual: '43', albumin: '3.0' }, ['80.5']);
  await check('gnri-lorentz', 'female', { height: '150', actual: '43.5', albumin: '3.0' }, ['80.9']);
  for (const [kg, value] of [['56', '91.7'], ['60', '94.5'], ['62', '95.3']] as const) await check('gnri-lorentz', 'male', { height: '165', actual: kg, albumin: '3.6' }, [value]);
});
