import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// J-CHS 2020・GLIM・CFS の基準ページ（2026-12-31 本人の指示）。早見表が最初の画面で引け、JSなしでも全部読め、1枚に刷れること
const build = process.env['QUALITY_BUILD'] ?? 'public';
test.skip(build === 'specimen');
interface GuidePage { path: string; first: string; rows: number[]; anchors: string[]; sheet: string[]; tool?: string; official?: string; draft?: true }
const PUBLIC_PAGES: GuidePage[] = [
  { path: '/reference/frailty/j-chs-2020/', first: '2 kg以上', rows: [5, 3], anchors: ['assessment-flow', 'quick-items', 'quick-bands', 'grip', 'gait', 'limits', 'sources', 'src-JCHS'], tool: '/tools/j-chs-2020/', sheet: ['配布版230427ver', '1.0 m/s未満', '3〜5項目'] },
  { path: '/reference/malnutrition/glim/', first: '5%超', rows: [4, 2, 5], anchors: ['quick-phenotype', 'quick-etiology', 'quick-severity', 'glim-flow', 'update-2025', 'severity-japan', 'limits', 'sources', 'src-GLIM', 'src-GLIM25'], sheet: ['10.1002/jcsm.12383', '10.1002/jpen.2756', '合意された値なし', 'ちょうど5%なら、体重減少による診断条件は満たしません'] },
  { path: '/reference/frailty/clinical-frailty-scale/', first: '2週間前', rows: [7, 8], anchors: ['quick-gather', 'quick-record', 'cfs-record', 'limits', 'sources', 'src-CFS', 'src-CFSRIGHTS'], official: 'https://www.dal.ca/sites/gmr/our-tools/clinical-frailty-scale.html', sheet: ['10.5770/cgj.23.463', '著作権'] },
];
// 公開を保留している原稿（src/lib/held-pages.ts）。確認用のビルドだけで確かめる
const HELD_PAGES: GuidePage[] = [
  { path: '/reference/frailty/kihon-checklist/', first: '3項目以上', rows: [7, 3], anchors: ['kcl-use', 'limits', 'sources', 'src-KCL', 'src-KCLFORM', 'src-KCLVAL'], official: 'https://www.mhlw.go.jp/content/001673837.pdf#page=43', sheet: ['介護保険最新情報', '10.1111/ggi.12543', '事業対象者'] },
  { path: '/reference/malnutrition/mna-sf/', first: '低栄養のおそれ', rows: [3, 7], anchors: ['mna-sf-flow', 'glim', 'limits', 'sources', 'src-MNA', 'src-GLIM', 'src-MNAPERM'], official: 'https://www.mna-elderly.com/mna-feedback', sheet: ['10.1007/s12603-009-0214-7', '公式の用紙'] },
  { path: '/reference/frailty/fried-phenotype/', first: 'フレイル', rows: [3, 5], anchors: ['fried-flow', 'limits', 'sources', 'src-FRIED', 'src-JCHS'], official: 'https://pubmed.ncbi.nlm.nih.gov/11253156/', sheet: ['10.1093/gerona/56.3.m146', '1.0 m/s未満', '追跡時は、前年の実測体重から意図せず5%以上減少'] },
  { path: '/reference/sarcopenia/ewgsop2/', first: '27 kg未満', rows: [8, 4], anchors: ['steps', 'changes', 'limits', 'sources', 'src-EWGSOP2', 'src-EWGSOP2FIX', 'src-AWGS25'], official: 'https://doi.org/10.1093/ageing/afz046', sheet: ['10.1093/ageing/afy169', '10.1093/ageing/afz046', '5.5 kg/m²未満'], draft: true },
  { path: '/reference/cga/barthel-index/', first: '0〜100', rows: [4, 7], anchors: ['total', 'versions', 'limits', 'sources', 'src-BIREVIEW', 'src-BICOLLIN', 'src-BIUSE'], official: 'https://www.sralab.org/rehabilitation-measures/barthel-index', sheet: ['10.2147/CIA.S32405', '65/100'], draft: true },
];
const PAGES = build === 'held' ? HELD_PAGES : PUBLIC_PAGES;

if (build === 'public') test('held drafts stay out of the public build', async ({ page }) => {
  for (const p of HELD_PAGES) {
    const res = await page.goto(p.path);
    if (p.draft) { expect(res!.status(), p.path).toBe(404); continue; }
    await expect(page.locator('#quick'), p.path).toHaveCount(0);
    await expect(page.locator('.editorial-article__status')).not.toContainText('2026-12-31');
  }
  const text = (await (await page.request.get('/search/index.json')).text()) + (await (await page.request.get('/sitemap.xml')).text());
  for (const p of HELD_PAGES.filter((x) => x.draft)) expect(text).not.toContain(p.path);
});

for (const p of PAGES) {
  test.describe(p.path, () => {
    test.describe('without JavaScript', () => {
      test.use({ javaScriptEnabled: false });
      test('every table, anchor, label and correction route stays readable', async ({ page }) => {
        await page.goto(p.path);
        for (const [i, n] of p.rows.entries()) await expect(page.locator('#quick table').nth(i).locator('tbody tr')).toHaveCount(n);
        for (const id of p.anchors) await expect(page.locator(`[id="${id}"]`), id).toHaveCount(1);
        await expect(page.locator('[data-sheet-print]')).toBeHidden();
        await expect(page.locator('.editorial-article__status')).toContainText('医学監修前');
        if (build === 'held') {
          await expect(page.locator('.editorial-article__status')).toContainText('公開前の確認用');
          await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
        }
        await expect(page.locator('.editorial-article__corrections a')).toHaveAttribute('href', '/corrections/');
        if (p.tool) await expect(page.locator(`.editorial-article__tool a[href="${p.tool}"]`)).toBeVisible();
        if (p.official) await expect(page.locator(`a[href="${p.official}"]`).first()).toBeVisible();
      });
    });

    test('headings, in-page and internal links', async ({ page }) => {
      await page.goto(p.path);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', new RegExp(`${p.path}$`));
      const levels = await page.locator('main :is(h1,h2,h3)').evaluateAll((els) => els.map((e) => Number(e.tagName[1])));
      levels.forEach((l, i) => expect(l - (levels[i - 1] ?? 0), `heading ${i}`).toBeLessThanOrEqual(1));
      for (const href of new Set(await page.locator('main a[href^="#"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')!)))) await expect(page.locator(href), href).toHaveCount(1);
      for (const href of new Set(await page.locator('main a[href^="/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')!)))) expect((await page.request.get(href)).status(), href).toBe(200);
    });

    for (const [width, height] of [[320, 844], [390, 844], [768, 1024], [1440, 900]] as const) {
      test(`${width}x${height}: the first condition is on the first screen and the jumps land on their tables`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.goto(p.path);
        await expect(page.locator('.editorial-article__lead + #quick')).toHaveCount(1);
        const box = await page.locator('#quick tbody strong', { hasText: p.first }).first().boundingBox();
        expect(box!.y + box!.height, p.first).toBeLessThanOrEqual(height * 0.85);
        const jumps = page.locator('.quick__ages a[href^="#"]');
        for (let i = 0; i < await jumps.count(); i++) {
          expect((await jumps.nth(i).boundingBox())!.height).toBeGreaterThanOrEqual(44);
          const id = (await jumps.nth(i).getAttribute('href'))!;
          await jumps.nth(i).click();
          await expect(page.locator(`${id} tbody td`).first()).toBeInViewport({ ratio: 1 });
          await page.evaluate(() => scrollTo(0, 0));
        }
      });
    }

    for (const scheme of ['light', 'dark'] as const) {
      test(`fits 320–1440px and enlarged text, WCAG (${scheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.goto(p.path);
        for (const width of [320, 390, 768, 1440]) {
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

    test('the print button prints one sheet with sources, edition, URL and caution', async ({ page }) => {
      await page.addInitScript(() => { window.print = () => {}; });
      await page.goto(p.path);
      const button = page.getByRole('button', { name: 'A4で印刷' });
      for (const options of [{ preferCSSPageSize: true }, { format: 'A4' }] as const) {
        await button.click();
        const pdf = (await page.pdf(options)).toString('latin1');
        expect((pdf.match(/\/Type\s*\/Page\b/g) ?? []).length, JSON.stringify(options)).toBe(1);
      }
      await button.click();
      await page.emulateMedia({ media: 'print' });
      for (const text of [...p.sheet, '医学監修前', p.draft ? '原稿（医学監修前） 2026-12-31' : '2026-12-31 早見表と補足を追加', ...(build === 'held' ? ['公開前の確認用'] : []), p.path, '/corrections/', 'この表だけで']) await expect(page.locator('#quick')).toContainText(text);
      await expect(page.locator('.quick__colophon')).toBeVisible();
      await expect(page.locator('#edge-cases')).toBeHidden();
      await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
      await expect(page.locator('#edge-cases')).toBeVisible();
    });
  });
}
