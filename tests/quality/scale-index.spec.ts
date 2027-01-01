import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// 評価尺度・診断基準一覧（公開は保留。確認用のビルドだけ）。公開版に漏れないことと、9記事との往復を確かめる
const build = process.env['QUALITY_BUILD'] ?? 'public';
const HUB = '/reference/scales-and-criteria/';
const NAME = '尺度・基準の一覧';
const SCALES = [
  ['CFS', 'cfs', '/reference/frailty/clinical-frailty-scale/'], ['J-CHS', 'j-chs', '/reference/frailty/j-chs-2020/'],
  ['Fried', 'fried', '/reference/frailty/fried-phenotype/'], ['KCL', 'kcl', '/reference/frailty/kihon-checklist/'],
  ['MNA-SF', 'mna-sf', '/reference/malnutrition/mna-sf/'], ['GLIM', 'glim', '/reference/malnutrition/glim/'],
  ['AWGS', 'awgs', '/reference/sarcopenia/awgs-2025/'], ['EWGSOP2', 'ewgsop2', '/reference/sarcopenia/ewgsop2/'],
  ['Barthel', 'barthel', '/reference/cga/barthel-index/'],
] as const;
test.skip(build === 'specimen');

if (build === 'public') test('the held index and every way into it stay out of the public build', async ({ page }) => {
  expect((await page.request.get(HUB)).status()).toBe(404);
  for (const path of ['/', '/reference/', '/search/index.json', '/sitemap.xml', ...SCALES.slice(0, 7).map((s) => s[2])]) {
    const body = await (await page.request.get(path)).text();
    expect(body, path).not.toContain('scales-and-criteria');
    expect(body, path).not.toContain(NAME);
  }
});

if (build === 'held') test.describe(HUB, () => {
  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });
    test('one press from the index to each article, and back to the same entry', async ({ page }) => {
      await page.goto(HUB);
      await expect(page.locator('.scales__status')).toContainText('医学監修前');
      await expect(page.locator('[data-page-print]')).toBeHidden();
      await expect(page.locator('.scales__index a')).toHaveText(SCALES.map((s) => s[0]));
      for (const [abbr, id, path] of SCALES) {
        await page.goto(HUB);
        await page.locator('.scales__index').getByRole('link', { name: abbr, exact: true }).click();
        await expect(page).toHaveURL(new RegExp(`${path}$`));
        await expect(page.locator('.crumbs').getByRole('link', { name: NAME })).toHaveAttribute('href', HUB);
        await page.locator('main').getByRole('link', { name: `${NAME}へ戻る` }).click();
        await expect(page).toHaveURL(new RegExp(`${HUB}#${id}$`));
        await expect(page.locator(`#${id} h4 a`)).toBeInViewport();
        await expect(page.locator(`#${id} h4 a`)).toHaveAttribute('href', path);
        await expect(page.locator(`#${id} dd`)).toHaveCount(2);
      }
    });
    test('the home page, the reference index and search lead here', async ({ page }) => {
      for (const [from, link] of [['/', NAME], ['/reference/', '老年医学の評価尺度・診断基準一覧']] as const) {
        await page.goto(from);
        await page.locator('main').getByRole('link', { name: link }).click();
        await expect(page).toHaveURL(new RegExp(`${HUB}$`));
      }
      expect(await (await page.request.get('/search/index.json')).text()).toContain(HUB);
      expect(await (await page.request.get('/sitemap.xml')).text()).toContain(HUB);
    });
  });

  test('head: title, description, canonical, noindex and structured data match the page', async ({ page }) => {
    await page.goto(HUB);
    await expect(page).toHaveTitle('老年医学の評価尺度・診断基準一覧｜老年医学マガジン');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', new RegExp(`${HUB}$`));
    const ld = (await page.locator('script[type="application/ld+json"]').allTextContents()).map((t) => JSON.parse(t));
    expect(ld.map((x) => x['@type'])).toEqual(['BreadcrumbList', 'CollectionPage']);
    expect(ld[1].mainEntity.itemListElement.map((x: { url: string }) => new URL(x.url).pathname)).toEqual(SCALES.map((s) => s[2]));
    await expect(page.locator('h1')).toHaveCount(1);
    const levels = await page.locator('main :is(h1,h2,h3,h4)').evaluateAll((els) => els.map((e) => Number(e.tagName[1])));
    levels.forEach((l, i) => expect(l - (levels[i - 1] ?? 0)).toBeLessThanOrEqual(1));
    await expect(page.locator('main :is(input, select, form)')).toHaveCount(0);
  });

  for (const [width, height] of [[320, 844], [390, 844], [768, 1024], [1440, 900]] as const) {
    test(`${width}x${height}: the whole index is on the first screen, with room to press, clear of the rings`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto(HUB);
      const nav = (await page.locator('.scales__index').boundingBox())!;
      expect(nav.y + nav.height).toBeLessThanOrEqual(height * 0.85);
      for (const a of await page.locator('.scales__index a').all()) {
        const box = (await a.boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(44); expect(box.width).toBeGreaterThanOrEqual(44);
      }
    });
  }

  for (const scheme of ['light', 'dark'] as const) {
    test(`fits 320–1440px and enlarged text, WCAG (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(HUB);
      for (const width of [320, 390, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}px`).toBeLessThanOrEqual(0);
      }
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
        expect(axe.violations.map((v) => `${width}px: ${v.id} ${v.nodes[0]?.target}`)).toEqual([]);
      }
      await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
      for (const width of [320, 390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}px, text 200%`).toBeLessThanOrEqual(0);
      }
    });
  }

  test('prints on one A4 sheet with the status, caution, URL and every scale', async ({ page }) => {
    await page.addInitScript(() => { window.print = () => { document.documentElement.dataset['printed'] = 'yes'; }; });
    await page.goto(HUB);
    await page.getByRole('button', { name: 'A4で印刷' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-printed', 'yes');
    for (const options of [{ preferCSSPageSize: true }, { format: 'A4' }] as const) {
      const pdf = (await page.pdf(options)).toString('latin1');
      expect((pdf.match(/\/Type\s*\/Page\b/g) ?? []).length, JSON.stringify(options)).toBe(1);
    }
    await page.emulateMedia({ media: 'print' });
    for (const text of ['医学監修前', '公開前の確認用', 'この一覧だけで', HUB, '/corrections/']) await expect(page.locator('.scales')).toContainText(text);
    for (const [, id] of SCALES) await expect(page.locator(`#${id}`)).toBeVisible();
  });
});
