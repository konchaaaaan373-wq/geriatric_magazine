import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { existsSync } from 'node:fs';

// 基本概念のページ（ADR-0012）。模式データの検証用ビルド（npm run build:specimen）を使う。値は医学的な基準ではない
const HAS_SPECIMEN = existsSync('dist-specimen-preview') && existsSync('dist-specimen-public');
const PREVIEW = 'http://127.0.0.1:4325';
const PUBLIC = 'http://127.0.0.1:4326';
const PAGE = '/concepts/specimen-page/';

test.describe('concept pages (specimen build)', () => {
  test.skip(!HAS_SPECIMEN, 'run "npm run build:specimen" first');

  for (const w of [320, 390, 768, 1440]) {
    test(`no horizontal scrolling at ${w}px (preview and public)`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: 900 });
      for (const url of [`${PREVIEW}/concepts/`, `${PREVIEW}${PAGE}`, `${PUBLIC}/concepts/`, `${PUBLIC}${PAGE}`]) {
        await page.goto(url);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, `${url} at ${w}px`).toBeLessThanOrEqual(0);
      }
    });
  }

  for (const url of [`${PREVIEW}/concepts/`, `${PREVIEW}${PAGE}`, `${PUBLIC}/concepts/`, `${PUBLIC}${PAGE}`]) {
    test(`axe: ${url.replace(/^http:\/\/127\.0\.0\.1:\d+/, url.startsWith(PUBLIC) ? 'public' : 'preview')}`, async ({ page }) => {
      await page.goto(url);
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(r.violations.map((v) => `${v.id}: ${v.nodes.length} node(s) ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
    });
  }

  test('preview shows unverified status and the missing boundary explicitly', async ({ page }) => {
    await page.goto(`${PREVIEW}${PAGE}`);
    await expect(page.locator('.preview-bar')).toBeVisible();
    await expect(page.locator('.crit__status', { hasText: '未照合' }).first()).toBeVisible();
    await expect(page.getByText('不等号未確認 値未確認（単位未確認）').first()).toBeVisible();
  });

  test('public shows only verified criteria with sources, and no internal ids', async ({ page }) => {
    await page.goto(`${PUBLIC}${PAGE}`);
    await expect(page.locator('.preview-bar')).toHaveCount(0);
    await expect(page.getByText('≤ 12.5 模式単位').first()).toBeVisible();
    await expect(page.getByText('≥ 3 模式単位').first()).toBeVisible();
    await expect(page.getByText(/未照合|不等号未確認|値未確認|単位未確認/)).toHaveCount(0);
    expect(await page.content()).not.toMatch(/GME-\d{6}/);
    await expect(page.getByRole('link', { name: /原典（表示試験用の模式出典B/ }).first()).toHaveAttribute('href', 'https://example.org/reference-specimen-b');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  });

  test('comparison table region is keyboard-scrollable on a narrow screen', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto(`${PUBLIC}${PAGE}`);
    const region = page.getByRole('region', { name: '版の比較表' });
    await region.focus();
    await expect(region).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => region.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  });

  test('navigation reaches concepts from the header', async ({ page }) => {
    await page.goto(`${PUBLIC}/`);
    await page.getByRole('link', { name: /基本概念/ }).first().click();
    await expect(page).toHaveURL(/\/concepts\/$/);
    await page.getByRole('link', { name: '表示見本' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('表示見本');
  });
});

test.describe('structured data and topic links (specimen build)', () => {
  test.skip(!HAS_SPECIMEN, 'run "npm run build:specimen" first');

  test('public concept page carries MedicalWebPage JSON-LD without internal ids; preview carries none', async ({ page }) => {
    await page.goto(`${PUBLIC}${PAGE}`);
    const raw = await page.locator('script[type="application/ld+json"]').allTextContents();
    expect(raw).toHaveLength(1);
    const ld = JSON.parse(raw[0]!) as Record<string, unknown>;
    expect(ld['@type']).toBe('MedicalWebPage');
    expect(raw[0]).not.toMatch(/GME-\d{6}/);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /表示見本/);
    await page.goto(`${PREVIEW}${PAGE}`);
    await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(0);
  });

  test('topic page links to its concepts and the concept page links back', async ({ page }) => {
    await page.goto(`${PUBLIC}/topics/frailty/`);
    await page.getByRole('link', { name: '表示見本' }).click();
    await expect(page).toHaveURL(/\/concepts\/specimen-page\/$/);
    await expect(page.getByRole('link', { name: 'フレイルと生活機能' })).toHaveAttribute('href', '/topics/frailty/');
  });
});
