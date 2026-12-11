/**
 * 月号（ADR-0017）の画面。公開版（収録なし・準備中）と、表示試験の模式の号（収録あり・取り下げあり・準備中）。
 * 文字の拡大は CSS の font-size 200% で代用する（ブラウザのズームそのものではない）。
 */
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { isPublished, loadIssues } from '../../pipeline/issues.ts';

const specimen = process.env['QUALITY_BUILD'] === 'specimen';
// 公開版は data/issues の実際の号から期待値を作る（号の状態が変わっても試験を書き換えない）
const committed = loadIssues('data/issues');
const pages = ['/issues/', ...(specimen ? ['/issues/2026-11/', '/issues/2026-12/'] : committed.filter(isPublished).map((i) => `/issues/${i.issue_id}/`))];
const wcag = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

for (const width of [320, 390, 720, 1440]) {
  test(`issues ${width}px: reflow and WCAG rules, light and dark (${specimen ? 'synthetic' : 'public empty'})`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const p of pages) {
        await page.goto(p);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${p} ${scheme}`).toBeLessThanOrEqual(0);
        const r = await new AxeBuilder({ page }).withTags(wcag).analyze();
        expect(r.violations.map((v) => `${p} ${scheme}: ${v.id} ${v.nodes[0]?.target}`)).toEqual([]);
      }
    }
  });
}

test('issues: text enlarged to 200% (CSS substitute) keeps every issue page within the width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const p of pages) {
    await page.goto(p);
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), p).toBeLessThanOrEqual(0);
  }
});

if (!specimen) {
  test('public: the index shows the real state of every committed issue; an issue in preparation has no page', async ({ page }) => {
    await page.goto('/issues/');
    if (!committed.some(isPublished)) await expect(page.getByText('公開済みの号は、まだありません')).toBeVisible();
    else await expect(page.getByText('公開済みの号は、まだありません')).toHaveCount(0);
    for (const i of committed) {
      const link = page.locator(`a[href="/issues/${i.issue_id}/"]`);
      const res = await page.request.get(`/issues/${i.issue_id}/`);
      if (isPublished(i)) {
        await expect(page.locator('.issues-list').locator(`a[href="/issues/${i.issue_id}/"]`), i.issue_id).toHaveCount(1);
        expect(res.status(), i.issue_id).toBe(200);
      } else {
        await expect(page.locator('.issues-preparing'), i.issue_id).toContainText(i.title);
        await expect(page.locator('.issues-preparing'), i.issue_id).toContainText('準備中（未公開）');
        await expect(link, i.issue_id).toHaveCount(0);
        expect(res.status(), i.issue_id).toBe(404);
      }
    }
    // フッターの入口は、公開済みの号があるときだけ（号のないあいだは、トップに説明のない入口を置かない。2026-12-11）
    await page.goto('/');
    if (committed.some(isPublished)) await expect(page.locator('footer a[href="/issues/"]')).toHaveText('月号（目次）');
    else await expect(page.locator('footer a[href="/issues/"]')).toHaveCount(0);
  });
} else {
  test('synthetic: a published issue lists items by corner with included vs current version, separate dates and withdrawn items without titles', async ({ page }) => {
    await page.goto('/issues/2026-11/');
    await expect(page.getByRole('heading', { level: 2, name: '基本概念・基準' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: '近年の重要エビデンス' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: '最新エビデンス' })).toBeVisible();
    const latest = page.locator('section[aria-labelledby="corner-latest"]');
    await expect(latest.locator('.issue-item').first()).toContainText('収録時は第1版');
    await expect(latest.locator('.issue-item').first()).toContainText('原著の出版');
    await expect(latest.locator('.issue-item').first()).toContainText('当サイトに掲載');
    await expect(latest.locator('.issue-item--gone')).toContainText('この号に収録したページは、現在公開していません。');
    await expect(latest.locator('.issue-item--gone')).not.toContainText('選定理由');
    await expect(page.locator('.issue-history li')).toHaveCount(4);
    // キーボードで収録先へ移れる
    const first = page.locator('.issue-item__title a').first();
    await first.focus();
    await expect(first).toBeFocused();
    const href = await first.getAttribute('href');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`${href!.replace(/\//g, '\\/')}$`));
  });
  test('synthetic: the issue in preparation is labelled as unpublished (preview only)', async ({ page }) => {
    await page.goto('/issues/2026-12/');
    await expect(page.locator('.issue-meta__prep')).toHaveText('準備中（未公開。試作版でだけ表示）');
  });
}
