import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { loadEditorialPublication } from '../../pipeline/editorial-publication';
import { loadEditorialRevisions } from '../../pipeline/editorial-revision';

// AWGS 2025 の基準ページ（2026-12-31 本人の指示）。早見表・印刷・例・案内が、承認済みの値と公開中のページだけでできていること
const PATH = '/reference/sarcopenia/awgs-2025/';
test.skip(process.env['QUALITY_BUILD'] === 'specimen');
const pub = loadEditorialPublication();
const revision = pub ? loadEditorialRevisions(pub.pages, pub.sources).get('sarcopenia-awgs-2025') : undefined;
const groups = revision && 'thresholds' in revision ? revision.thresholds.groups : [];
const LT = ' 未満';

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('all 20 cutoffs, both views and their anchors stay readable', async ({ page }) => {
    await page.goto(PATH);
    const quick = page.locator('#quick table');
    await expect(quick).toHaveCount(2);
    for (const [i, age] of groups[0]!.rows.map((r) => r.age).entries()) {
      await expect(quick.nth(i).locator('caption')).toHaveText(age);
      const cells = await quick.nth(i).locator('td').allTextContents();
      expect(cells.map((t) => t.replace(/\s+/g, ' ').trim())).toEqual(groups.flatMap((g) => { const r = g.rows[i]!; return [r.male + LT, r.female + LT]; }));
    }
    for (const g of groups) await expect(page.locator(`#thresholds table#threshold-${g.id} td`)).toHaveText(g.rows.flatMap((r) => [r.male + LT, r.female + LT]));
    await expect(page.locator('[data-sheet-print]')).toBeHidden();
    await expect(page.locator('.editorial-article__status')).toContainText('医学監修前');
    await expect(page.locator('.editorial-article__corrections a')).toHaveAttribute('href', '/corrections/');
  });
});

test('metadata, headings, in-page links and next readings', async ({ page }) => {
  await page.goto(PATH);
  await expect(page).toHaveTitle('サルコペニアの診断基準 AWGS 2025 カットオフ値の早見表｜老年医学マガジン');
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /カットオフ値.*早見表/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', new RegExp(`${PATH}$`));
  await expect(page.locator('h1')).toHaveCount(1);
  const levels = await page.locator('main :is(h1,h2,h3)').evaluateAll((els) => els.map((e) => Number(e.tagName[1])));
  levels.forEach((l, i) => expect(l - (levels[i - 1] ?? 0), `heading ${i}`).toBeLessThanOrEqual(1));
  for (const href of await page.locator('main a[href^="#"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')!))) await expect(page.locator(href), href).toHaveCount(1);
  for (const href of new Set(await page.locator('main a[href^="/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')!)))) expect((await page.request.get(href)).status(), href).toBe(200);
  await expect(page.locator('#pitfalls h3')).toHaveText(['握力', 'DXA', 'BIA']);
  await expect(page.locator('#editions a[href="/reference/sarcopenia/awgs-2025-2019-2014/"]')).toHaveCount(1);
  await expect(page.locator('#edge-cases')).toContainText('架空の例');
});

// 反復利用（2026-12-31 独立監査）：結論の直後に早見表があり、最初の画面で握力の最初の値が読め、年齢区分へ直接移れる
for (const [width, height] of [[320, 844], [390, 844], [768, 1024], [1440, 900]] as const) {
  test(`${width}x${height}: the first grip cutoffs are on the first screen, and each age band is one tap away`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto(PATH);
    await expect(page.locator('.editorial-article__lead + #quick')).toHaveCount(1);
    const bottom = await page.locator('#quick tbody tr:nth-child(2) td').evaluateAll((tds) => Math.max(...tds.slice(0, 2).map((t) => t.getBoundingClientRect().bottom)));
    expect(bottom, '握力の行の下端').toBeLessThanOrEqual(height * 0.85);
    for (const [age, id] of [['50〜64歳', 'quick-50-64'], ['65歳以上', 'quick-65']] as const) {
      const link = page.getByRole('navigation', { name: '年齢区分を選ぶ' }).getByRole('link', { name: age });
      expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await link.click();
      await expect(page).toHaveURL(new RegExp(`#${id}$`));
      await expect(page.locator(`#${id} caption`)).toHaveText(age);
      await expect(page.locator(`#${id} td`).first()).toBeInViewport({ ratio: 1 });
      await page.evaluate(() => scrollTo(0, 0));
    }
  });
}

test('the source difference for the BIA value is stated beside the table, the sources and on the sheet', async ({ page }) => {
  await page.goto(PATH);
  const text = '原著 Table 2 の7.6未満を採用しています（日本肥満学会の資料では7.5）';
  for (const at of ['#quick-scope', '#src-AWGS25', '#src-JASSO']) await expect(page.locator(at)).toContainText(text);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`fits 320–1440px and enlarged text, WCAG (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(PATH);
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}px`).toBeLessThanOrEqual(0);
      const split = await page.locator('#quick .quick__value').evaluateAll((els) => els.filter((e) => e.getClientRects().length > 1).length);
      expect(split, `${width}px: 値を途中で折り返さない`).toBe(0);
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

test('the print button prints the quick reference on one page with source, edition, URL and caution', async ({ page }) => {
  await page.addInitScript(() => { window.print = () => {}; });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(PATH);
  const pages = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length;
  for (const options of [{ preferCSSPageSize: true }, { format: 'A4' }, { format: 'Letter' }] as const) {
    await page.getByRole('button', { name: 'A4で印刷' }).click(); // page.pdf() の後に afterprint で印が外れるので、毎回押す
    expect(pages(await page.pdf(options)), JSON.stringify(options)).toBe(1);
  }
  await page.getByRole('button', { name: 'A4で印刷' }).click();
  await page.emulateMedia({ media: 'print', colorScheme: 'dark' });
  const sheet = page.locator('#quick');
  for (const text of ['Nat Aging. 2025;5(11):2164–2175.', '10.1038/s43587-025-01004-y', '医学監修前', '2026-12-19 改訂', PATH, '/corrections/', '個別の診断や治療を決めるものではありません', 'BIA・身長の二乗で補正を除く']) await expect(sheet.locator('.quick__colophon')).toContainText(text);
  await expect(sheet.locator('.quick__colophon')).toBeVisible();
  await expect(sheet.locator('#quick-scope')).toContainText('日本肥満学会の資料では7.5');
  await expect(page.locator('#thresholds')).toBeHidden();
  // 印刷が終わると、ページ全体の印刷に戻る
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(page.locator('#thresholds')).toBeVisible();
  await expect(sheet.locator('.quick__colophon')).toBeHidden();
});
