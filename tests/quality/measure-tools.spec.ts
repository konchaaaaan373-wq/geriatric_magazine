import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// 測定値から計算するツール（公開は保留。確認用のビルドだけ）
const build = process.env['QUALITY_BUILD'] ?? 'public';
const TOOLS = [
  { path: '/tools/weight-change/', articles: ['/articles/involuntary-weight-loss/', '/articles/low-bmi-and-malnutrition/'], from: ['/articles/involuntary-weight-loss/', '/articles/low-bmi-and-malnutrition/', '/reference/malnutrition/glim/'], fill: { before: '６０．０', now: '57', height: '160' }, text: ['5.0%減少', '22.3'] },
  { path: '/tools/gait-speed/', articles: ['/articles/gait-speed-vs-tug/', '/articles/sarcopenia-body-performance/'], from: ['/articles/gait-speed-vs-tug/', '/articles/sarcopenia-body-performance/', '/reference/frailty/j-chs-2020/', '/reference/sarcopenia/ewgsop2/', '/reference/physical-function/', '/reference/'], fill: { distance: '4', seconds: '５' }, text: ['0.80'] },
  { path: '/tools/egfr-cr/', articles: ['/articles/medication-reconciliation/', '/reference/medication/'], sexLast: 'egfr', fill: { age: '78', cr: '0.9', height: '158', weight: '52' }, text: ['46.1', '40.3'] },
  { path: '/tools/ccr-cockcroft-gault/', articles: ['/articles/medication-reconciliation/', '/reference/medication/beers-2023/'], also: ['/tools/egfr-cr/'], sexLast: 'ccr', fill: { age: '７８', actual: '52', cr: '０．９' }, text: ['42.3'] },
  { path: '/tools/gnri-lorentz/', articles: ['/articles/albumin-and-nutrition/', '/reference/malnutrition/screening/'], sexLast: 'gnri', fill: { height: '１５０', actual: '80', albumin: '3.5' }, text: ['93.8', '50.0', '1.00'] },
] as const;
const enter = async (page: Page, tool: (typeof TOOLS)[number]) => {
  for (const [k, v] of Object.entries(tool.fill)) await page.fill(`#mt-${k}`, v);
  if ('sexLast' in tool) {
    await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
    await expect(page.locator(`[data-value-of="${tool.sexLast}"]`)).toHaveText('—');
    await page.getByRole('radio', { name: '女性' }).check();
  }
};
test.skip(build === 'specimen');

if (build === 'public') test('the held calculators stay out of the public build', async ({ page }) => {
  for (const { path, articles } of TOOLS) {
    expect((await page.request.get(path)).status(), path).toBe(404);
    for (const from of ['/tools/', '/', '/search/index.json', '/sitemap.xml', ...articles]) expect(await (await page.request.get(from)).text(), from).not.toContain(path);
  }
});

if (build === 'held') test.describe('measure tools', () => {
  for (const tool of TOOLS) {
    test(`${tool.path} recalculates, resets, copies, and keeps what was typed in the page`, async ({ page, context }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.goto(tool.path);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
      await expect(page.locator('.tool-page__status')).toContainText('医学監修前');
      const requests: string[] = [];
      page.on('request', (r) => requests.push(r.url()));
      await expect(page.locator('[data-copy-box]')).toBeHidden();
      await enter(page, tool);
      await expect(page.locator('.mtool__value')).toHaveText([...tool.text]);
      await page.getByRole('button', { name: 'コピー' }).click();
      await expect(page.locator('[data-copied]')).toHaveText('コピーしました');
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      for (const t of [...tool.text, tool.path, '診断ではありません']) expect(copied).toContain(t);
      // 送信キーでも画面は変わらず、入力は URL・保存領域・通信のどこにも出ない
      await page.locator('.mtool input[data-number]').first().press('Enter');
      expect(page.url()).toMatch(new RegExp(`${tool.path}$`));
      expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, '']);
      expect(requests).toEqual([]);
      const key = Object.keys(tool.fill)[0]!;
      await page.fill(`#mt-${key}`, '-3');
      await page.locator(`#mt-${key}`).blur();
      await expect(page.locator(`#mt-${key}`)).toHaveAttribute('aria-invalid', 'true');
      await expect(page.locator(`#mt-${key}-error`)).toHaveText('0より大きい数を入れてください');
      await expect(page.locator('.mtool__value').first()).toHaveText('—');
      await page.getByRole('button', { name: '入力を消す' }).click();
      await expect(page.locator('.mtool__value')).toHaveText(tool.text.map(() => '—').concat([]));
      await expect(page.locator('.mtool__error:not(:empty)')).toHaveCount(0);
      await expect(page.locator('[data-copy-box]')).toBeHidden();
      await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
    });
    test(`${tool.path} and its articles are connected, and every citation lands`, async ({ page }) => {
      await page.goto(tool.path);
      expect(await page.locator('.onward__list a').evaluateAll((as) => as.map((a) => a.getAttribute('href')).sort())).toEqual([...tool.articles, ...('also' in tool ? tool.also : [])]);
      for (const href of await page.locator('a.cite').evaluateAll((as) => as.map((a) => a.getAttribute('href')!))) await expect(page.locator(href)).toHaveCount(1);
      for (const from of ['/tools/', ...('from' in tool ? tool.from : [])]) { await page.goto(from); await expect(page.locator(`main a[href="${tool.path}"]`), from).toHaveCount(1); }
      expect(await (await page.request.get('/sitemap.xml')).text()).not.toContain(tool.path);
    });
    for (const scheme of ['light', 'dark'] as const) test(`${tool.path} fits, has room to press, WCAG (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(tool.path);
      await enter(page, tool);
      for (const width of [320, 390, 768, 1440]) {
        await page.setViewportSize({ width, height: 844 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}`).toBeLessThanOrEqual(0);
      }
      await page.setViewportSize({ width: 390, height: 844 });
      for (const box of await page.locator('.mtool :is(input, button)').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) expect(box).toBeGreaterThanOrEqual(44);
      expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
      await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    });
  }

  test('gait: a shortcut fills the distance, an impossible speed gives no value', async ({ page }) => {
    await page.goto('/tools/gait-speed/');
    await page.getByRole('button', { name: '10 m', exact: true }).click();
    await page.fill('#mt-seconds', '12.5');
    await expect(page.locator('[data-value-of="speed"]')).toHaveText('0.80');
    await page.fill('#mt-seconds', '1');
    await expect(page.locator('[data-value-of="speed"]')).toHaveText('—');
    await expect(page.locator('[data-note-of="speed"]')).toContainText('速すぎます');
  });
  test('gnri: albumin in g/L is caught, the ideal weight stays, and the capped ratio is said', async ({ page }) => {
    await page.goto('/tools/gnri-lorentz/');
    await enter(page, TOOLS[4]);
    await expect(page.locator('[data-note-of="ratio"]')).toContainText('1として計算');
    await page.fill('#mt-albumin', '35');
    await page.locator('#mt-albumin').blur();
    await expect(page.locator('#mt-albumin-error')).toContainText('g/dLでの値');
    await expect(page.locator('.mtool__value')).toHaveText(['—', '50.0', '1.00']);
  });
  test('search finds each calculator', async ({ page }) => {
    for (const [q, path] of [['体重減少率', TOOLS[0].path], ['歩行速度', TOOLS[1].path], ['eGFR', TOOLS[2].path], ['CCr', TOOLS[3].path], ['Cockcroft-Gault', TOOLS[3].path], ['クレアチニンクリアランス', TOOLS[3].path], ['GNRI', TOOLS[4].path], ['Lorentz', TOOLS[4].path]] as const) {
      await page.goto(`/search/?q=${encodeURIComponent(q)}`);
      await expect(page.locator(`#s-results a[href="${path}"]`), q).toBeVisible();
    }
  });
  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });
    test('the fields rest, and the formula, cautions and sources read', async ({ page }) => {
      for (const { path } of TOOLS) {
        await page.goto(path);
        await expect(page.locator('.mtool__nojs')).toBeVisible();
        await expect(page.locator('.mtool input:enabled')).toHaveCount(0);
        for (const h of ['計算式', '値を読む前に', '出典']) await expect(page.getByRole('heading', { name: h })).toBeVisible();
      }
    });
  });
});
