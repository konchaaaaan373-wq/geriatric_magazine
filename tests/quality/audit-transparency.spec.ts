import { test, expect } from '@playwright/test';
import { loadEditorialPublication } from '../../pipeline/editorial-publication';

const specimen = process.env['QUALITY_BUILD'] === 'specimen';
const pages = specimen ? [] : loadEditorialPublication().pages;

test('methods distinguishes public operations, research workflow, and AI disclosure limits', async ({ page }) => {
  await page.goto('/methods/');
  const status = page.locator('#operation-status');
  await expect(status).toBeVisible();
  if (specimen) await expect(status).toContainText('本番の公開状況を示すものではありません');
  else {
    await expect(status).toContainText(/公開中の研究：\d+件/);
    if (pages.length) await expect(status).toContainText('医療・介護職向け解説は公開中');
  }
  await expect(page.locator('#ai')).toContainText('記事単位のAI関与の有無・範囲');
  await expect(page.locator('#ai')).toContainText('医学監修の状態とは区別');
});

test('reference and explanatory articles expose the AI disclosure link and correct breadcrumbs', async ({ page }) => {
  test.skip(pages.length === 0);
  for (const article of [pages.find(p => p.article.reference_id !== null), pages.find(p => p.article.reference_id === null)]) {
    if (!article) continue;
    await page.goto(article.path);
    const expected = article.article.reference_id !== null ? '/reference/' : '/articles/';
    await expect(page.getByRole('navigation',{name:'パンくずリスト'}).locator(`a[href="${expected}"]`)).toHaveCount(1);
    await expect(page.getByRole('link',{name:'AI利用の方針・公開記録の範囲'})).toHaveAttribute('href','/methods/#ai');
  }
});
