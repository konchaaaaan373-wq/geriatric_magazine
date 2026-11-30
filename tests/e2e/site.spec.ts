import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';

// 件数はプレビュー用スナップショットから求める（取込件数が変わってもテストを書き換えない）
const SNAP = JSON.parse(readFileSync(new URL('../../data/snapshots/preview/snapshot.json', import.meta.url), 'utf8')) as { evidence: { topics: string[] }[] };
const TOTAL = SNAP.evidence.length;
const CGA = SNAP.evidence.filter((e) => e.topics.includes('cga')).length;

const PAGES = ['/', '/evidence/', '/evidence/GME-000001/', '/topics/', '/topics/polypharmacy/', '/concepts/', '/learn/', '/learn/too-many-medicines/', '/about/', '/methods/', '/internal/', '/internal/quality/', '/internal/sources/', '/internal/design/'];
const WIDTHS = [320, 375, 390, 768, 1280, 1440];

test.describe('layout: no horizontal scrolling', () => {
  for (const w of WIDTHS) {
    test(`width ${w}`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: 900 });
      for (const p of PAGES) {
        await page.goto(p);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, `${p} at ${w}px`).toBeLessThanOrEqual(0);
      }
    });
  }
});

test.describe('accessibility (axe, WCAG 2.2 AA rules)', () => {
  for (const p of PAGES) {
    test(p, async ({ page }) => {
      await page.goto(p);
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(r.violations.map((v) => `${v.id}: ${v.nodes.length} node(s) ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
    });
  }
});

test('keyboard: skip link is first and moves focus to main', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Tab');
  const first = page.locator(':focus');
  await expect(first).toHaveText('本文へ移動');
  await expect(first).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#main$/);
});

test('keyboard: filters are reachable and operable without a mouse', async ({ page }) => {
  await page.goto('/evidence/');
  await page.locator('#f-q').focus();
  await page.keyboard.type('ふれいる');
  await expect.poll(() => page.locator('#ev-list > li').count()).toBeLessThan(21);
  expect(await page.locator('#ev-list > li').count()).toBeGreaterThan(0);
  await expect(page).toHaveURL(/q=/);
  await page.keyboard.press('Tab');
  await expect(page.locator(':focus')).toHaveAttribute('id', 'f-topic');
});

test('search: zero results shows guidance and reset restores all', async ({ page }) => {
  await page.goto('/evidence/');
  await page.fill('#f-q', '該当しないはずの語句xyz');
  await expect(page.locator('#empty-filtered')).toBeVisible();
  await expect(page.locator('#result-count')).toHaveText(`${TOTAL}件中 0件`);
  await page.click('#empty-reset');
  await expect(page.locator('#empty-filtered')).toBeHidden();
  await expect(page.locator('#ev-list > li')).toHaveCount(TOTAL);
});

test('search: URL parameters apply on load and filters are reflected in the URL', async ({ page }) => {
  await page.goto('/evidence/?topic=cga');
  await expect(page.locator('#f-topic')).toHaveValue('cga');
  await expect(page.locator('#result-count')).toContainText(`${TOTAL}件中 ${CGA}件`);
  await page.locator('#advanced-filters summary').click();
  await page.selectOption('#f-sort', 'old');
  await expect(page).toHaveURL(/sort=old/);
  const dates = await page.locator('#ev-list .ev-row__meta .num').allTextContents();
  expect(dates.length).toBe(CGA);
});

test('search: Japanese synonyms and abbreviations find English-titled studies; spaces narrow (AND)', async ({ page }) => {
  await page.goto('/evidence/');
  await page.fill('#f-q', '多剤併用');
  const poly = await page.locator('#ev-list > li').count();
  expect(poly).toBeGreaterThan(0);
  await page.fill('#f-q', '多剤併用 有病率');
  await expect.poll(() => page.locator('#ev-list > li').count()).toBeLessThan(poly);
  expect(await page.locator('#ev-list > li').count()).toBeGreaterThan(0);
  await page.fill('#f-q', 'CGA');
  await expect.poll(() => page.locator('#ev-list > li').count()).toBeGreaterThan(0);
});

test('search from the home page carries the query', async ({ page }) => {
  await page.goto('/');
  await page.fill('#home-q', 'PMID 35521829'.replace('PMID ', ''));
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/evidence\/\?q=35521829/);
  await expect(page.locator('#ev-list > li')).toHaveCount(1);
});

test('preview labels unreviewed material on every evidence row', async ({ page }) => {
  await page.goto('/evidence/');
  const rows = page.locator('#ev-list > li');
  const total = await rows.count();
  await expect(page.locator('#ev-list .status--draft')).toHaveCount(total);
  await expect(page.locator('#ev-list .status--ok')).toHaveCount(0);
});

test('source link is preserved when the list is filtered and rendered again', async ({ page }) => {
  await page.goto('/evidence/');
  const source = page.locator('[data-id="GME-000001"] .ev-row__source a');
  await expect(source).toBeVisible();
  const href = await source.getAttribute('href');
  expect(href).toMatch(/^https:\/\/(doi\.org|pubmed\.ncbi\.nlm\.nih\.gov)\//);
  await page.fill('#f-q', 'GME-000001');
  await expect(page.locator('#ev-list > li')).toHaveCount(1);
  await expect(source).toHaveAttribute('href', href!);
});

test('a bibliography-only record does not acquire invented outcomes', async ({ page }) => {
  await page.goto('/evidence/GME-000001/');
  await expect(page.getByText('この研究の結果はまだ入力されていません。')).toBeVisible();
  await expect(page.locator('table.outcomes')).toHaveCount(0);
});

test('a known original-source discrepancy remains visible beside draft results', async ({ page }) => {
  await page.goto('/evidence/?q=32453368');
  await expect(page.locator('#ev-list > li')).toHaveCount(1);
  await page.locator('#ev-list .ev-row__title a').click();
  await expect(page.locator('table.outcomes')).toContainText('97.5%片側CI 0.92〜∞');
  await expect(page.locator('.outcome-notes')).toContainText('95%CI下限');
  await expect(page.locator('.outcome-notes a').first()).toHaveAttribute('href', /^https:\/\//);
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    const table = page.getByRole('region', { name: '主要な結果の表', exact: true });
    if (await table.evaluate((el) => el.scrollWidth > el.clientWidth)) {
      await table.focus(); await page.keyboard.press('ArrowRight');
      await expect.poll(() => table.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    }
  }
});
