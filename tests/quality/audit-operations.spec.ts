import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { Snapshot } from '../../pipeline/snapshot-types';
import { evidencePublished } from '../../src/lib/sitemap';

const specimen = process.env['QUALITY_BUILD'] === 'specimen';

test('methods distinguishes actual publishing from planned workflow', async ({ page }) => {
  await page.goto('/methods/');
  const status = page.locator('#operation-status');
  await expect(status.getByRole('heading', { name: '現在の公開状況' })).toBeVisible();
  if (specimen) {
    await expect(status).toContainText('本番の公開件数は表示していません');
    await expect(status.locator('[data-research-count]')).toHaveCount(0);
  } else {
    const snap = JSON.parse(readFileSync('data/published/public/snapshot.json', 'utf8')) as Snapshot;
    const count = snap.evidence.filter(evidencePublished).length;
    await expect(status.locator('[data-research-count]')).toHaveText(String(count));
    if (count === 0) await expect(status).toContainText('研究の公開は準備中です');
  }
  await expect(page.getByRole('heading', { name: '研究ページの構成' })).toBeVisible();
});

test('editorial breadcrumbs distinguish reference and professional articles', async ({ page }) => {
  test.skip(specimen);
  await page.goto('/reference/frailty/j-chs-2020/');
  await expect(page.getByRole('navigation', { name: 'パンくずリスト' }).getByRole('link', { name: '基本概念・基準' })).toHaveAttribute('href', '/reference/');
  await page.goto('/articles/sarcopenia-midlife/');
  await expect(page.getByRole('navigation', { name: 'パンくずリスト' }).getByRole('link', { name: '解説一覧' })).toHaveAttribute('href', '/articles/');
});

test('AWGS source separates the first edition scope from the approved revision locator', async ({ page }) => {
  test.skip(specimen);
  await page.goto('/reference/sarcopenia/awgs-2025/');
  const source = page.locator('#src-AWGS25');
  await expect(source).toContainText('初版の出典台帳での確認範囲は抄録');
  await expect(source).toContainText('改訂の確認箇所はTable 2');
});
