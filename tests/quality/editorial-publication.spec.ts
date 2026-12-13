import { test, expect, type Locator } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { EDITORIAL_LABEL, loadEditorialPublication } from '../../pipeline/editorial-publication';

const entry = process.env['QUALITY_BUILD'] === 'specimen' ? [] : loadEditorialPublication().pages;

test('the editorial index, sitemap and search link to each approved article once', async ({ page, request }) => {
  test.skip(entry.length === 0);
  await page.goto('/articles/');
  const links = await page.locator('.editorial-index__group li a').evaluateAll((items) => items.map((item) => item.getAttribute('href')));
  const all = entry.map((p) => p.path).sort();
  expect(links.sort()).toEqual(all);
  const sitemap = await (await request.get('/sitemap.xml')).text();
  const locs = [...sitemap.matchAll(/<loc>https?:\/\/[^/]+([^<]+)<\/loc>/g)].map((match) => match[1]);
  expect(locs.filter((loc) => all.includes(loc!)).sort()).toEqual(all);
  const index = await (await request.get('/search/index.json')).json() as { h: string; m: string }[];
  expect(index.filter((item) => item.m.includes(EDITORIAL_LABEL)).map((item) => item.h).sort()).toEqual(all);
});

// 解説の冒頭の図表：導入文の直後にあること、判定のつなぎ（両方・いずれか・または）を文字で示すこと、
// 引用番号から出典欄へ移れること、狭い幅でも横にはみ出さないことを確かめる。
const figures: { path: string; id: string; title: string; source: RegExp; cited: string; check: (f: Locator) => Promise<void> }[] = [
  { path: '/reference/sarcopenia/awgs-2025/', id: 'awgs-criteria', title: '診断に必要な2つの条件', source: /#src-AWGS25$/, cited: 'PMID 41188603', check: async (f) => {
    await expect(f.locator('dt')).toHaveText(['低筋力', '低筋量']);
    await expect(f.locator('.criteria__decision')).toContainText('両方を満たす場合');
    await expect(f.locator('.editorial-figure__line')).toContainText('身体機能は転帰の評価');
  } },
  { path: '/reference/sarcopenia/awgs-2025-2019-2014/', id: 'awgs-editions', title: 'AWGSの版による診断条件の違い', source: /#src-AWGS14$/, cited: 'PMID 24461239', check: async (f) => {
    const table = f.getByRole('table', { name: 'AWGSの版による診断条件の違い' });
    await expect(table.getByRole('rowheader')).toHaveText(['2014年版・2019年版', '2025年版']);
    await expect(table.getByRole('cell')).toHaveText([/低筋量 ＋（低筋力 または 身体機能低下）/, /低筋量 かつ 低筋力/]);
  } },
  { path: '/reference/malnutrition/glim/', id: 'glim-flow', title: '診断の流れ', source: /#src-GLIM$/, cited: 'DOI 10.1002/jcsm.12383', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/栄養リスクのスクリーニング/, /診断条件/, /重症度評価/]);
    await expect(f.locator('.criteria__group dt')).toHaveText([/表現型基準.*いずれか1つ以上/, /病因基準.*いずれか1つ以上/]);
    await expect(f.locator('.criteria__decision')).toContainText('両方を満たす場合、低栄養と診断');
    await expect(f.locator('.criteria__decision')).toContainText('表現型基準と病因基準の両方を満たす場合');
    await expect(f.locator('.steps__step').nth(2)).toContainText('表現型基準を使って重症度を評価');
  } },
  { path: '/reference/delirium/four-at/', id: 'four-at-settings', title: 'せん妄の兆候があるときの評価法', source: /#src-DELIR$/, cited: 'Clinical guideline CG103', check: async (f) => {
    const table = f.getByRole('table', { name: 'せん妄の兆候があるときの評価法' });
    await expect(table.getByRole('rowheader')).toHaveText(['集中治療室・術後回復室以外', '集中治療室・術後回復室']);
    await expect(table.getByRole('cell')).toHaveText([/^4AT/, /^CAM-ICU または ICDSC/]);
    await expect(f.locator('.editorial-figure__lead')).toContainText('病院や長期ケアの場で');
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['使った評価法', '評価した時点', /普段の状態を知る人/]);
  } },
  { path: '/reference/cga/', id: 'cga-flow', title: '評価からケア計画まで', source: /#src-CGA24$/, cited: 'ガイドライン2024', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['疾患・治療', '身体機能', '認知・気分', '生活環境・支援']);
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/4つの領域/, /本人の希望/, /ケア計画にまとめる/]);
    await expect(f.locator('.steps__step').nth(2)).toContainText('担当者と次の確認時期');
    await expect(f.locator('.editorial-figure__notes dt')).toHaveText(/CGAの研究や仕組みを読むとき/);
  } },
  { path: '/reference/dysphagia/diet-classification-2021/', id: 'diet-record', title: '食事ととろみを分けて記録する', source: /#src-JSDR$/, cited: '嚥下調整食分類2021', check: async (f) => {
    const table = f.getByRole('table', { name: '食事ととろみを分けて記録する' });
    await expect(table.locator('th[scope="rowgroup"]')).toHaveText(['食事', '飲料']);
    await expect(table.locator('th[scope="row"]')).toHaveText(['食形態', '調理条件', '食べたときに困った点', 'とろみ']);
    await expect(table.getByRole('cell').nth(1)).toContainText('記入例：');
    await expect(f.locator('.editorial-figure__notes')).toContainText('編集部が作ったもの');
  } },
  { path: '/reference/frailty/fried-phenotype/', id: 'fried-flow', title: '原著の判定の流れ', source: /#src-FRIED$/, cited: 'PMID 11253156', check: async (f) => {
    await expect(f.locator('.criteria__group').first()).toHaveText('体重減少');
    await expect(f.locator('.steps__step').nth(0).locator('.criteria__group')).toHaveCount(5);
    await expect(f.locator('.steps__step').nth(2).locator('dt')).toHaveText(['3項目以上', '1〜2項目']);
    await expect(f.locator('.steps__step').nth(2).locator('dd')).toHaveText([/フレイル/, /中間の状態/]);
  } },
  { path: '/reference/malnutrition/screening/', id: 'nutrition-screening-flow', title: '陽性のあとに調べること', source: /#src-GLIM$/, cited: 'DOI 10.1002/jcsm.12383', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/スクリーニング/, /詳しい評価/, /結果を伝える/]);
    await expect(f.locator('.steps__step').nth(2)).toContainText('利用できた情報と欠けている情報');
  } },
  { path: '/reference/dysphagia/screening/', id: 'swallowing-screening-flow', title: 'スクリーニングから詳しい評価まで', source: /#src-ASHASCR$/, cited: 'Swallowing Screening', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/スクリーニング/, /結果を引き継ぐ/, /詳しい評価につなぐ/]);
    await expect(f.locator('.criteria__group')).toHaveText(['病歴や食事場面を詳しく見る評価', '画像や内視鏡で調べる評価']);
  } },
  { path: '/reference/dysphagia/vf-ve/', id: 'vf-ve-comparison', title: 'VFとVEの違い', source: /#src-ASHA$/, cited: 'Adult Dysphagia', check: async (f) => {
    const table = f.getByRole('table', { name: 'VFとVEの違い' });
    await expect(table.locator('thead th')).toHaveText(['VF（嚥下造影検査）', 'VE（嚥下内視鏡検査）']);
    await expect(table.locator('th[scope="rowgroup"]')).toHaveText(['方法', '観察すること', '知りたいことの例']);
    await expect(table.getByRole('cell')).toHaveCount(6);
    await expect(f.locator('.editorial-figure__notes li')).toHaveCount(4);
  } },
  { path: '/reference/medication/pim-criteria/', id: 'pim-criteria-comparison', title: 'Beers基準とSTOPP/STARTの違い', source: /#src-BEERS$/, cited: 'PMID 37139824', check: async (f) => {
    const table = f.getByRole('table', { name: 'Beers基準とSTOPP/STARTの違い' });
    await expect(table.locator('th[scope="rowgroup"]')).toHaveText(['検討すること']);
    await expect(table.getByRole('cell')).toHaveText([/注意が要る薬物使用/, /抜けている治療の候補/]);
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['使用した版', '対象者', '処方漏れを集計に含めたか']);
  } },
  { path: '/reference/falls/risk-stratification/', id: 'falls-risk-flow', title: '評価経路の流れ', source: /#src-FALLS$/, cited: 'PMID 36178003', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/使う場面を確かめる/, /手がかりを集める/, /リスク区分を記録する/]);
    await expect(f.locator('.criteria__group')).toHaveCount(5);
    await expect(f.locator('.steps__step').nth(0)).toContainText('地域で暮らす高齢者向け');
  } },
];

for (const width of [320, 390, 1440]) {
  for (const figure of figures) {
    test(`${figure.id} figure follows the lead at ${width}px`, async ({ page }) => {
      test.skip(entry.length === 0);
      await page.setViewportSize({ width, height: 850 });
      await page.goto(figure.path);
      await expect(page.locator('.editorial-article__status')).toContainText(EDITORIAL_LABEL);
      await expect(page.locator('.editorial-article__lead + .editorial-figure')).toHaveAttribute('id', figure.id);
      const f = page.locator(`#${figure.id}`);
      await expect(f.getByRole('heading', { level: 2 })).toHaveText(figure.title);
      await figure.check(f);
      // 図表の中の要素が、図表の幅と画面の幅を越えない。
      const overflow = await f.evaluate((root) => {
        const right = Math.min(root.getBoundingClientRect().right, innerWidth) + 1;
        return [...root.querySelectorAll('*')].filter((el) => el.getBoundingClientRect().right > right).map((el) => el.outerHTML.slice(0, 80));
      });
      expect(overflow).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      const axe = await new AxeBuilder({ page }).include(`#${figure.id}`).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(axe.violations.map((v) => v.id)).toEqual([]);
      const cite = f.getByRole('link', { name: /^出典/ }).first();
      const target = await cite.getAttribute('href');
      await cite.click();
      await expect(page).toHaveURL(figure.source);
      await expect(page.locator(target!)).toBeInViewport();
      await expect(page.locator(target!)).toContainText(figure.cited);
    });
  }
}

for (const width of [320, 1440]) {
  test(`J-CHS editorial first edition at ${width}px`, async ({ page }) => {
    test.skip(entry.length === 0);
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/reference/frailty/');
    await page.locator('.quick-criteria a').click();
    await expect(page).toHaveURL(/\/reference\/frailty\/j-chs-2020\/$/);
    await expect(page.locator('.editorial-article__status')).toContainText(EDITORIAL_LABEL);
    const flow = page.locator('#assessment-flow');
    await expect(flow.locator('.flow__items dt')).toHaveCount(5);
    await expect(flow.locator('.flow__results dt')).toHaveText(['0項目', '1〜2項目', '3〜5項目']);
    const source = flow.getByRole('link', { name: /^出典/ }).first();
    await source.click();
    await expect(page).toHaveURL(/#src-JCHS$/);
    await expect(page.locator('#src-JCHS')).toContainText('配布版230427ver');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(axe.violations.map((v) => v.id)).toEqual([]);
  });
}
