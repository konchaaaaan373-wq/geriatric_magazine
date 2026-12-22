import { expect, test } from '@playwright/test';
import { loadEditorialPublication } from '../../pipeline/editorial-publication';
import { loadOrganization, profileRows } from '../../src/lib/organization';

const specimen = process.env['QUALITY_BUILD'] === 'specimen';
const published = specimen ? [] : loadEditorialPublication().pages;

test('empty public reading and research pages show truthful next steps at desktop and mobile widths', async ({ page }) => {
  test.skip(specimen);
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/evidence/');
    const research = page.getByRole('region', { name: '公開中の研究は、まだありません' });
    await expect(research).toBeVisible();
    await expect(page.locator('#filters')).toBeHidden();
    await expect(research.getByRole('link', { name: '研究の選び方・確認方法を読む' })).toHaveAttribute('href', '/methods/');
    if (published.some(p => p.path.startsWith('/reference/'))) {
      await expect(research.getByRole('link', { name: '基本概念・基準を引く' })).toHaveAttribute('href', '/reference/');
    }
    if (published.some(p => p.path.startsWith('/articles/'))) {
      await expect(research.getByRole('link', { name: '医療・介護職向けの解説を読む' })).toHaveAttribute('href', '/articles/');
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.goto('/learn/');
    const reading = page.getByRole('region', { name: '公開中の読みものは、まだありません' });
    await expect(reading).toBeVisible();
    await expect(reading.getByRole('link', { name: '読者別の編集方針' })).toHaveAttribute('href', '/about/#readers');
    if (published.some(p => p.path.startsWith('/articles/'))) {
      await expect(reading.getByRole('link', { name: /医療・介護職向けの解説一覧/ })).toHaveAttribute('href', '/articles/');
    }
    await expect(page.locator('.learn-list')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test('operator presents every undecided field without inventing a decision or enabling contact', async ({ page }) => {
  const rows = profileRows(loadOrganization());
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/about/#operator');
    const operator = page.locator('#operator');
    const coi = page.locator('#coi');
    const isCoi = (r: typeof rows[number]) => ['coi', 'funding', 'advertising'].includes(r.key);
    const pending = rows.filter(r => r.value == null && !isCoi(r));
    for (const r of rows.filter(r => r.value != null)) {
      const section = isCoi(r) ? coi : operator;
      await expect(section.locator('.org-profile')).toContainText(r.label);
      await expect(section.locator('.org-profile')).toContainText(r.value!);
    }
    for (const r of rows.filter(r => r.value == null && isCoi(r))) {
      await expect(coi.locator('.org-profile')).toContainText(r.label);
      await expect(coi.locator('.org-profile')).toContainText('確認・開示準備中');
    }
    if (pending.length > 0) {
      await expect(operator.getByRole('heading', { name: '未定の項目' })).toBeVisible();
      for (const r of pending) await expect(operator.locator('.org-pending')).toContainText(r.label);
    }
    await expect(operator.getByRole('link', { name: '原著の確認・編集方法' })).toHaveAttribute('href', '/methods/');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});
