import { test, expect, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { EDITORIAL_LABEL, loadEditorialPublication } from '../../pipeline/editorial-publication';
import { loadEditorialRevisions, loadRevisionRecord, revisionApprovalFor } from '../../pipeline/editorial-revision';

const entry = process.env['QUALITY_BUILD'] === 'specimen' ? [] : loadEditorialPublication().pages;
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test('the separate editorial and reference indexes, sitemap and search link to each approved article once', async ({ page, request }) => {
  test.skip(entry.length === 0);
  await page.goto('/articles/');
  const links = await page.locator('.editorial-index__group li a').evaluateAll((items) => items.map((item) => item.getAttribute('href')));
  const all = entry.map((p) => p.path).sort();
  expect(links.sort()).toEqual(all.filter((path) => path.startsWith('/articles/')));
  await page.goto('/reference/');
  const referenceLinks = await page.locator('.ref-cluster__pages li a, .ref-other__pages li a').evaluateAll((items) => items.map((item) => item.getAttribute('href')));
  const referencePaths = all.filter((path) => path.startsWith('/reference/'));
  expect(referenceLinks.filter((href) => referencePaths.includes(href!)).sort()).toEqual(referencePaths);
  const sitemap = await (await request.get('/sitemap.xml')).text();
  const locs = [...sitemap.matchAll(/<loc>https?:\/\/[^/]+([^<]+)<\/loc>/g)].map((match) => match[1]);
  expect(locs.filter((loc) => all.includes(loc!)).sort()).toEqual(all);
  const index = await (await request.get('/search/index.json')).json() as { k: string; h: string; m: string }[];
  expect(index.filter((item) => item.m.includes(EDITORIAL_LABEL)).map((item) => item.h).sort()).toEqual(all);
  expect(index.filter((item) => item.k === 'professional').map((item) => item.h).sort()).toEqual(all.filter((path) => path.startsWith('/articles/')));
  expect(index.filter((item) => item.k === 'learn')).toEqual([]);
  expect(index.filter((item) => item.k === 'reference').map((item) => item.h).sort()).toEqual(all.filter((path) => path.startsWith('/reference/')));
});

test('public cross-search offers only published kinds, without counts, and says when nothing matches at desktop and phone widths', async ({ page }) => {
  test.skip(entry.length === 0);
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/search/?q=%E3%83%95%E3%83%AC%E3%82%A4%E3%83%AB&kind=professional');
    const professional = page.getByRole('radio', { name: /医療・介護職向け解説/ });
    // 選べる種類は公開中のものだけ（研究・一般向け・テーマは出さない）。件数は書かない
    expect(await page.getByRole('radio').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).labels![0]!.textContent!.trim()))).toEqual(['すべて', '基本概念・基準', '医療・介護職向け解説']);
    await expect(professional).toBeChecked();
    const result = page.getByRole('region', { name: '医療・介護職向け解説' });
    await expect(result.locator('.site-hit').first()).toBeVisible();
    const paths = await result.locator('.site-hit__title a').evaluateAll((els) => els.map((el) => el.getAttribute('href')));
    expect(paths.every((path) => path?.startsWith('/articles/'))).toBe(true);
    await expect(result.locator('.site-hit__meta').first()).toContainText(EDITORIAL_LABEL);
    await page.fill('#s-q', 'zzzzqqq');
    await page.keyboard.press('Enter');
    await expect(page.locator('#s-status')).toContainText('該当するものはありません');
    await expect(page.locator('.site-hit')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.fill('#s-q', 'フレイル');
    await page.keyboard.press('Enter');
    await page.getByRole('radio', { name: /^基本概念・基準/ }).check();
    await expect(page.getByRole('region', { name: '基本概念・基準' }).locator('.site-hit').first()).toBeVisible();
    await expect(page.getByRole('region', { name: '医療・介護職向け解説' })).toHaveCount(0);
  }
});

// 解説の冒頭の図表：導入文の直後にあること、判定のつなぎ（両方・いずれか・または）を文字で示すこと、
// 引用番号から出典欄へ移れること、狭い幅でも横にはみ出さないことを確かめる。
// follows がある図表は本文の途中に置き、その文で始まる段落の直後に来る。見出しは h3（ないものは導入文の直後で、見出しは h2）
const figures: { path: string; id: string; title: string; follows?: string; source: RegExp; cited: string; check: (f: Locator) => Promise<void> }[] = [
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
    await expectWideHeader(table);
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
  { path: '/reference/frailty/frailty-index/', id: 'fi-calculation', title: '計算の手順', source: /#src-FI$/, cited: 'A standard procedure for creating a frailty index', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/項目を選ぶ/, /項目ごとに点数をつける/, /合計を項目数で割る/]);
    await expect(f.locator('.criteria__group')).toHaveText(['疾患', '症状', '生活機能']);
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['項目数', '回答できなかった項目の扱い', '各項目の符号化']);
  } },
  { path: '/reference/frailty/clinical-frailty-scale/', id: 'cfs-record', title: '評価から記録まで', source: /#src-CFS$/, cited: 'Dalhousie University', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/情報を集める/, /程度をまとめる/, /記録する/]);
    await expect(f.locator('.criteria__group')).toHaveText(['評価日', '参照した生活状況', '判断の根拠']);
    await expect(f.locator('.editorial-figure__notes')).toContainText('Version 2.0');
  } },
  { path: '/reference/frailty/kihon-checklist/', id: 'kcl-use', title: '使い方の流れ', source: /#src-KCL$/, cited: '国立長寿医療研究センター', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/目的と採点法を決める/, /質問で情報を集める/, /困っている領域を聞き取る/]);
    await expect(f.locator('.criteria__group li')).toHaveText(['移動能力', '移動手段', '本人の希望']);
    await expect(f.locator('.criteria__qualifier')).toContainText('それぞれ別に確認');
  } },
  { path: '/reference/medication/beers-2023/', id: 'beers-use', title: '基準を当てはめる流れ', source: /#src-BEERS$/, cited: '2023 updated AGS Beers Criteria', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/対象を確かめる/, /該当した条件を確かめる/, /国内の情報と照らす/]);
    await expect(f.locator('.steps__step').nth(0).locator('dt')).toHaveText(['想定する人', '適用外']);
    await expect(f.locator('.steps__step').nth(1).locator('.criteria__group')).toHaveText(['一般に注意が要る薬', '特定の疾患・状況で注意が要る薬']);
    await expect(f.locator('.editorial-figure__notes li')).toHaveCount(3);
  } },
  { path: '/reference/medication/stopp-start-v3/', id: 'stopp-start-views', title: 'STOPPとSTARTの視点', source: /#src-STOPP$/, cited: 'STOPP/START criteria for potentially inappropriate', check: async (f) => {
    await expect(f.locator('.editorial-figure__lead')).toContainText('2つの視点の両方を確かめます');
    const table = f.getByRole('table', { name: 'STOPPとSTARTの視点' });
    await expect(table.locator('thead th')).toHaveText(['STOPP', 'START']);
    await expect(table.locator('th[scope="rowgroup"]')).toHaveText(['検討すること', '見直しで確かめること']);
    await expect(table.getByRole('cell')).toHaveCount(4);
  } },
  { path: '/reference/malnutrition/mna-sf/', id: 'mna-sf-flow', title: '評価から診断までの流れ', source: /#src-MNA$/, cited: 'Validation of the Mini Nutritional Assessment short-form', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/MNA-SFで評価する/, /詳しい評価へつなぐ/, /GLIMで診断する場合/]);
    await expect(f.locator('.criteria__group')).toHaveText(['体重', '筋量', '摂取状況']);
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['MNA-SFの版', '測定に使用した情報', '測れなかった項目']);
  } },
  { path: '/reference/oral-function/oral-hypofunction/', id: 'oral-function-domains', title: '評価の枠組み', source: /#src-ORALHY$/, cited: 'Oral hypofunction in the older population', check: async (f) => {
    await expect(f.locator('.criteria__group li')).toHaveCount(7);
    await expect(f.locator('.editorial-figure__line')).toContainText('得られる情報の種類が違います');
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['食べにくいと感じる食品', '口の乾きが困る場面']);
  } },
  { path: '/reference/dysphagia/iddsi/', id: 'iddsi-handoff', title: '食形態の指定を引き継ぐ', source: /#src-IDDSI$/, cited: 'Framework Documents', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/分類名を確かめる/, /名称や番号だけで読み替えない/, /伝えるときに残す/]);
    await expect(f.locator('.criteria__group')).toHaveText(['レベル名', '提供時に確認したこと']);
    await expect(f.locator('.steps__step').nth(2)).toContainText('次の両方を残します');
  } },
  { path: '/reference/physical-function/grip-strength/', id: 'grip-record', title: '握力値に添える情報', source: /#src-EWGS$/, cited: 'Sarcopenia: revised European consensus', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/測定条件を残す/, /基準の数値と比べる/, /筋量と組み合わせて読む/]);
    await expect(f.locator('.criteria__group')).toHaveCount(5);
    await expect(f.locator('.editorial-figure__notes')).toContainText('前回値と比べるとき');
  } },
  { path: '/reference/frailty/assessment-comparison/', id: 'assessment-purposes', title: '目的と評価法', source: /#src-FRIED$/, cited: 'Frailty in older adults', check: async (f) => {
    const table = f.getByRole('table', { name: '目的と評価法' });
    await expect(table.getByRole('rowheader')).toHaveText(['身体的な表現型を分類する', '健康上の欠損を数える', '臨床判断を要約する', '質問から生活上の問題を拾う']);
    await expect(table.getByRole('cell')).toHaveText([/^Friedの表現型/, /^Frailty Index/, /^Clinical Frailty Scale/, /^基本チェックリスト/]);
    await expectWideHeader(table);
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['対象', '評価目的', '測定できる情報']);
  } },
  { path: '/reference/frailty/physical-social-cognitive/', id: 'frailty-domains-scope', title: 'フレイルに含まれる側面', source: /#src-FRAIL$/, cited: 'フレイルに関する日本老年医学会からのステートメント', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['身体', '心理・認知', '社会']);
    await expect(f.locator('.editorial-figure__line').nth(1)).toContainText('CIBERFES');
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['身体面の評価', '本人が参加できなくなった活動', '受けられる支援']);
  } },
  { path: '/reference/oral-function/oral-frailty/', id: 'oral-frailty-flow', title: '気付いてから歯科につなぐまで', source: /#src-ORALF$/, cited: 'オーラルフレイルに関する3学会合同ステートメント', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/チェックする/, /困り事を具体的に聞く/, /歯科の評価につなぐ/]);
    await expect(f.locator('.criteria__group')).toHaveText(['本人の訴え', '見た変化', '歯科で測る項目']);
  } },
  { path: '/reference/dementia/mci/', id: 'mci-follow', title: '面談から経過の確認まで', source: /#src-MCI$/, cited: 'What Is Mild Cognitive Impairment?', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/生活上の変化を聞く/, /次回に尋ねることを記録する/, /定期的に変化を確かめる/]);
    await expect(f.locator('.criteria__group')).toHaveText(['金銭の管理', '服薬の管理']);
  } },
  { path: '/reference/care-frameworks/icope/', id: 'icope-pathway', title: 'ケアの流れ（第2版）', source: /#src-ICOPE$/, cited: 'Integrated care for older people', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/基本評価/, /詳しい評価/, /個別計画/, /フォロー/]);
    await expect(f.locator('.editorial-figure__notes')).toContainText('地域で用いるとき');
  } },
  { path: '/reference/advance-care-planning/', id: 'acp-conversation', title: '話し合いの進め方', source: /#src-ACP$/, cited: '「人生会議」してみませんか', check: async (f) => {
    await expect(f.locator('.editorial-figure__lead')).toContainText('身近な人や医療・ケアチーム');
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/大切にしていることを聞く/, /話し合いを重ねる/, /記録して次の相談に使う/]);
    await expect(f.locator('.criteria__group')).toHaveText(['生活で大事にしていること', '何を不安に思うか', '誰と話したか', '本人が何を大切にしていたか']);
  } },
  { path: '/reference/frailty/', id: 'frailty-measures', title: '評価法ごとにみているもの', source: /#src-FRIED$/, cited: 'Frailty in older adults', check: async (f) => {
    const table = f.getByRole('table', { name: '評価法ごとにみているもの' });
    await expect(table.getByRole('rowheader')).toHaveText(['Friedの表現型', 'J-CHS', 'Frailty Index', 'CFS', '基本チェックリスト']);
    await expect(table.getByRole('cell')).toHaveCount(5);
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['概念の定義', '評価法の項目', '判定の閾値', '重症度の区分']);
  } },
  { path: '/reference/frailty/', id: 'frailty-history', title: '評価法ごとの報告と改訂', follows: '2020年。J-CHS改訂、CFS Version 2.0。', source: /#src-JCHSEN$/, cited: 'The revised Japanese version', check: async (f) => {
    await expect(f.locator('.editorial-figure__lead')).toContainText('それぞれの改訂を別に追跡します');
    const table = f.getByRole('table', { name: '評価法ごとの報告と改訂' });
    await expect(table.locator('th[scope="rowgroup"]')).toHaveText(['Friedの表現型', 'J-CHS', 'Frailty Index', 'CFS']);
    await expect(table.locator('th[scope="row"]')).toHaveText(['2001年', '2020年', '2001年', '2008年', '2005年', '2007年', '2020年']);
    await expect(f.locator('.editorial-figure__notes dt')).toHaveText(['用語', 'CFSの版', 'J-CHSとFried原著']);
  } },
  { path: '/reference/sarcopenia/', id: 'sarcopenia-measures', title: '記録する指標とみるもの', source: /#src-AWGS25$/, cited: 'A focus shift', check: async (f) => {
    await expect(f.locator('.editorial-figure__lead')).toContainText('筋力と筋量の両方の低下');
    const table = f.getByRole('table', { name: '記録する指標とみるもの' });
    await expect(table.locator('th[scope="rowgroup"]')).toHaveText(['診断の判定', '生活機能の評価']);
    await expect(table.locator('th[scope="row"]')).toHaveText(['握力', '四肢骨格筋量', '歩行などの身体機能']);
    await expectWideHeader(table);
  } },
  { path: '/reference/falls/', id: 'falls-assessment-flow', title: '評価の進め方', source: /#src-FALLS$/, cited: 'World guidelines for falls prevention', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/転倒歴から始める/, /起きた場所や動作を聞く/, /要因を把握する/, /調整できる手段に結びつける/]);
    await expect(f.locator('.criteria__group')).toHaveCount(5);
    await expect(f.locator('.steps__step').nth(1)).toContainText('動作と環境の両方');
  } },
  { path: '/reference/malnutrition/', id: 'malnutrition-views', title: '評価で組み合わせる情報', source: /#src-GLIM$/, cited: 'GLIM criteria', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['体重や筋肉量の変化', '食べる量', '病気の影響']);
    await expect(f.locator('.editorial-figure__notes li')).toHaveCount(6);
  } },
  { path: '/reference/dysphagia/', id: 'eating-process', title: '食べる過程', source: /#src-ASHA$/, cited: 'Adult Dysphagia', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/口に入れる/, /噛んでまとめる/, /飲み込む/]);
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['口に食べ物が残る', '食べるのに時間がかかる', '特定の食形態で困る', 'その日の食事', '姿勢']);
  } },
  { path: '/reference/oral-function/', id: 'oral-aspects', title: '口の状態を捉える側面', source: /#src-ORALHY$/, cited: 'Oral hypofunction in the older population', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['口の清潔さ', '乾き', '噛む機能', '飲み込む機能']);
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['口のケアの状況', '噛む・飲み込む困り事']);
  } },
  { path: '/reference/medication/', id: 'polypharmacy-review', title: '処方を確かめる流れ', source: /#src-POLY$/, cited: '高齢者の医薬品適正使用の指針', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/使っている薬を把握する/, /経過を確かめる/, /見直しで共有する/]);
    await expect(f.locator('.criteria__group')).toHaveCount(3);
  } },
  { path: '/reference/delirium/', id: 'delirium-noticing', title: '気付いてから共有するまで', source: /#src-DELIR$/, cited: 'Delirium: prevention, diagnosis', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/変化に気付く/, /始まった時期を確かめる/, /医療職に早めに共有する/]);
    await expect(f.locator('.criteria__group')).toHaveText(['注意', '考え方', '行動や活動性', '元の認知状態', '変わった時期', '具体的な様子']);
  } },
  // ここから記事（/articles/）
  { path: '/articles/sarcopenia-possible/', id: 'possible-sarcopenia', title: 'possible sarcopeniaの捉え方', source: /#src-AWGS19$/, cited: 'Asian Work', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['低筋力', '身体機能低下']);
    await expect(f.locator('.criteria__decision')).toContainText('いずれかを手がかりに');
  } },
  { path: '/articles/sarcopenia-dxa/', id: 'dxa-reading', title: 'DXAの値を読む手順', source: /#src-EWGS$/, cited: 'Sarcopenia: revised European consensus', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/測り方を知る/, /指標を確かめる/, /補正を確かめる/]);
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['測定装置', '指標名', '単位', '補正法']);
  } },
  { path: '/articles/sarcopenia-bia/', id: 'bia-comparison', title: '比べる前に確かめること', source: /#src-EWGS$/, cited: 'Sarcopenia: revised European consensus', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/測定値の名称と機器を確かめる/, /条件の変化を記録する/, /DXAの値と混ぜない/]);
    await expect(f.locator('.criteria__group')).toHaveText(['同じ装置だったか', '体液状態に大きな変化がなかったか']);
  } },
  { path: '/articles/sarcopenia-body-performance/', id: 'gait-speed-role', title: '歩行速度の位置づけ', source: /#src-AWGS19$/, cited: 'Asian Work', check: async (f) => {
    const table = f.getByRole('table', { name: '歩行速度の位置づけ' });
    await expect(table.locator('thead th')).toHaveText(['AWGS 2019', 'AWGS 2025']);
    await expect(table.getByRole('cell')).toHaveText([/^判定にも用いる/, /^アウトカムとして扱う/]);
  } },
  { path: '/articles/basic-adl/', id: 'basic-adl-items', title: '基本的ADLが捉える動作', source: /#src-KATZ$/, cited: 'Katz Index of Independence', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['入浴', '更衣', '排泄', '食事']);
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['評価した場所', '利用できた補助具', '実際の介助']);
  } },
  { path: '/articles/instrumental-adl/', id: 'iadl-items', title: 'IADLに含まれる活動', source: /#src-LAWTON$/, cited: 'The Lawton Instrumental Activities', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['買い物', '交通手段の利用', '服薬の管理', '金銭の管理']);
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['移動', '品物の選択', '会計']);
  } },
  { path: '/articles/capacity-vs-performance/', id: 'capacity-performance', title: '「できる」と「している」の違い', source: /#src-ICF$/, cited: 'How to use the ICF', check: async (f) => {
    const table = f.getByRole('table', { name: '「できる」と「している」の違い' });
    await expect(table.locator('thead th')).toHaveText(['できるADL', 'しているADL']);
    await expect(table.locator('th[scope="rowgroup"]')).toHaveText(['ICFの視点', '例']);
  } },
  { path: '/articles/gait-speed-vs-tug/', id: 'gait-tug-comparison', title: '歩行速度とTUGの違い', source: /#src-FALLS$/, cited: 'World guidelines for falls prevention', check: async (f) => {
    const table = f.getByRole('table', { name: '歩行速度とTUGの違い' });
    await expect(table.locator('thead th')).toHaveText(['歩行速度', 'TUG']);
    await expect(table.locator('th[scope="rowgroup"]')).toHaveText(['測る動き', '使い方']);
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['検査名', '歩行距離', '補助具', '介助の有無']);
  } },
  { path: '/articles/involuntary-weight-loss/', id: 'weight-loss-check', title: '体重減少を評価する手順', source: /#src-GLIM$/, cited: 'GLIM criteria', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/変化を確かめる/, /値と測定日を対で残す/, /測定値に関わる状況を確かめる/]);
    await expect(f.locator('.criteria__group')).toHaveText(['いつの体重からどれだけ変わったか', '本人が減量を意図したか']);
  } },
  { path: '/articles/delirium-and-dementia/', id: 'delirium-dementia-course', title: '経過の聞き分け', source: /#src-DELIR$/, cited: 'Delirium: prevention, diagnosis', check: async (f) => {
    const table = f.getByRole('table', { name: '経過の聞き分け' });
    await expect(table.locator('thead th')).toHaveText(['せん妄', '認知症']);
    await expect(table.getByRole('cell').nth(1).getByRole('link', { name: /^出典/ })).toHaveAttribute('href', /#src-DEMENTIA$/);
  } },
  { path: '/articles/cognitive-screen-context/', id: 'cognitive-screen-check', title: '点数を読む前後に確かめること', source: /#src-DEMENTIA$/, cited: 'Dementia: assessment', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/検査の条件を確かめる/, /ほかの情報と合わせて読む/, /次回に備えて残す/]);
    await expect(f.locator('.steps__step').nth(2).locator('.criteria__group')).toHaveText(['検査名と版', '評価日', '測定条件']);
  } },
  { path: '/articles/sleep-time-in-bed/', id: 'sleep-times', title: '眠れないという訴えがあるときに整理すること', source: /#src-SLEEP$/, cited: '健康づくりのための睡眠ガイド2023', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['寝床に入った時刻', '眠りに入れたと思う時刻', '起床', '途中で起きた時間帯']);
  } },  { path: '/articles/falls-history/', id: 'falls-history-record', title: '転倒歴の聞き取りと記録', source: /#src-NICEFALL$/, cited: 'Falls: assessment and prevention in older people', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/回数とともに確かめる/, /確認できた事実から記録する/, /順にまとめて伝える/]);
    await expect(f.locator('.steps__step').nth(2).locator('.criteria__group')).toHaveText(['発生時期', '場所', 'けがや受診の有無', '発生前後の様子']);
  } },
  { path: '/articles/orthostatic-symptoms-and-falls/', id: 'orthostatic-record', title: '立ち上がり時の症状の確かめ方', source: /#src-FALLS$/, cited: 'World guidelines for falls prevention', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['立ち上がり直後', 'しばらく立ってから']);
    await expect(f.locator('.steps__step').nth(2)).toContainText('きっかけの違いが失われます');
  } },
  { path: '/articles/concerns-about-falling/', id: 'fall-concern', title: '転倒への不安を聞く観点', source: /#src-FALLS$/, cited: 'World guidelines for falls prevention', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['外出', '入浴', '階段']);
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['評価した活動', '尺度名']);
  } },
  { path: '/articles/home-fall-hazards/', id: 'home-route-check', title: '動線で確かめること', source: /#src-FALLS$/, cited: 'World guidelines for falls prevention', check: async (f) => {
    await expect(f.locator('dt').first()).toContainText('見る場所');
    await expect(f.locator('.criteria li')).toHaveText(['玄関', '寝室からトイレ', '浴室', '足元を照らせるか', '通り道に物があるか', 'つかまれる場所があるか']);
  } },
  { path: '/articles/post-fall-review/', id: 'post-fall-steps', title: '転倒後の振り返りの流れ', source: /#src-NICEFALL$/, cited: 'Falls: assessment and prevention in older people', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/要因を区別する/, /見直した項目を残す/, /暮らしの中で使えるか確かめる/, /再評価で尋ねる/]);
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['本人の動線', '必要な支え', '夜間の明かり', '体調']);
  } },
  { path: '/articles/sedating-medication-and-falls/', id: 'sedating-med-check', title: '眠気を来しうる薬の確かめ方', source: /#src-FALLS$/, cited: 'World guidelines for falls prevention', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/使用時刻と体調を確かめる/, /頓用薬は転倒の前後を確かめる/, /処方者へ伝える/]);
    await expect(f.locator('.steps__step').nth(2).locator('.criteria__group')).toHaveText(['薬の効果', '本人の希望']);
  } },
  { path: '/articles/medication-reconciliation/', id: 'med-reconciliation', title: '薬剤照合の進め方', source: /#src-POLY$/, cited: '高齢者の医薬品適正使用の指針', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/情報源をそろえる/, /薬を分けて確認する/, /違いを区別する/, /不一致を記録する/]);
    await expect(f.locator('.steps__step').nth(1).locator('.criteria__group')).toHaveText(['処方薬', '市販薬', '頓用', '最近中止した薬']);
  } },
  { path: '/articles/multimorbidity-treatment-burden/', id: 'treatment-burden', title: '服薬負担を把握する観点', source: /#src-POLY$/, cited: '高齢者の医薬品適正使用の指針', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['治療に割く時間', '毎日の生活で調整しづらいこと']);
    await expect(f.locator('.editorial-figure__notes')).toContainText('複数の処方者が関わるとき');
  } },
  { path: '/articles/medication-adverse-event-timeline/', id: 'adverse-event-timeline', title: '副作用が疑われたときの時系列', source: /#src-POLY$/, cited: '高齢者の医薬品適正使用の指針', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/同じ時系列に置く/, /重なった出来事を並べる/, /区別して記録する/]);
    await expect(f.locator('.steps__step').nth(2).locator('.criteria__group')).toHaveText(['症状が出た日', '服薬の変更日', '担当者へ確認した内容']);
  } },
  { path: '/articles/deprescribing-conversation/', id: 'deprescribing-steps', title: '減薬の相談の流れ', source: /#src-POLY$/, cited: '高齢者の医薬品適正使用の指針', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/減らしたい薬と不安を聞く/, /利益と負担を話し合う/, /確認と見直しの予定を共有する/]);
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['処方者と相談した内容', '本人に伝えたこと', 'その後の経過']);
  } },
  { path: '/articles/taking-medications-daily/', id: 'medication-taking-barriers', title: '服薬でつまずく背景', source: /#src-POLY$/, cited: '高齢者の医薬品適正使用の指針', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['覚えにくさ', '包装を開けにくいこと', '飲み込みづらさ', '生活時間とのずれ']);
  } },
  { path: '/articles/medication-list-at-discharge/', id: 'discharge-med-list', title: '退院時の薬剤一覧に添えること', source: /#src-WHOTRANS$/, cited: 'Medication safety in transitions of care', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['新規', '再開', '変更', '中止']);
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['想定した期限', 'その後に確認する人']);
  } },  { path: '/articles/prefrailty-over-time/', id: 'prefrailty-items', title: '同じ区分でも中身が変わる例', source: /#src-JCHS$/, cited: '日本版CHS基準', check: async (f) => {
    const table = f.getByRole('table', { name: '同じ区分でも中身が変わる例' });
    await expect(table.locator('thead th')).toHaveText(['前回', '今回']);
    await expect(table.getByRole('cell')).toHaveText([/^身体活動/, /^歩行速度/, /^1項目/, /^1項目/]);
  } },
  { path: '/articles/cga-screening-depth/', id: 'cga-deepening', title: '短い評価から詳しい評価へ', source: /#src-CGA24$/, cited: '高齢者総合機能評価（CGA）に基づく診療・ケアガイドライン2024', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/見つけた変化を手がかりにする/, /検査を足す目的を共有する/, /チームで記録する/]);
    await expect(f.locator('.steps__step').nth(2).locator('.criteria__group')).toHaveText(['分かった困り事', '次に見る領域', '担当者']);
  } },
  { path: '/articles/cga-social-context/', id: 'social-support-check', title: '支援の状況を分けて聞く', source: /#src-ICOPE$/, cited: 'Integrated care for older people', check: async (f) => {
    await expect(f.locator('.criteria li')).toHaveText(['食事', '買い物', '通院']);
    await expect(f.locator('.editorial-figure__notes li').first()).toHaveText('支援の相手');
  } },
  { path: '/articles/functional-baseline/', id: 'baseline-history', title: '入院前の生活機能の聞き方', source: /#src-KATZ$/, cited: 'Katz Index of Independence', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/活動ごとに分けて尋ねる/, /誰がどこで確認したかを添える/, /退院に向けて順に記録する/]);
    await expect(f.locator('.steps__step').nth(0).locator('.criteria__group')).toHaveText(['家の中の移動', '入浴', '食事の準備', '買い物']);
  } },
  { path: '/articles/functional-goals/', id: 'goal-linking', title: '評価結果を生活目標につなぐ', source: /#src-ICOPE$/, cited: 'Integrated care for older people', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/続けたい活動と並べる/, /支援できる要素を挙げる/, /変化を確かめる場面を決める/]);
    await expect(f.locator('.criteria__group')).toHaveText(['歩行', '休憩の場所', '交通手段', '同行者']);
  } },
  { path: '/articles/cga-reassessment/', id: 'cga-recheck', title: '再評価で確かめること', source: /#src-ICOPE$/, cited: 'Integrated care for older people', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/生活で何が変わったかを確かめる/, /変化の理由を分けて考える/, /続けることと見直すことを確かめる/]);
    await expect(f.locator('.steps__step').nth(1).locator('.criteria__group')).toHaveText(['体力が戻った', '手すりを設置した効果', '入浴場所が変わった']);
  } },
  { path: '/articles/food-access-and-intake/', id: 'meal-preparation-check', title: '食事の準備から食べるまで', source: /#src-ESPEN$/, cited: 'ESPEN practical guideline', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['買い物', '調理', '容器の開封', '食事中の姿勢']);
    await expect(f.locator('.editorial-figure__notes li')).toHaveCount(4);
  } },
  { path: '/articles/eating-observation/', id: 'mealtime-observation', title: '食卓での観察から引き継ぎまで', source: /#src-ASHA$/, cited: 'Adult Dysphagia', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/困っている場面を具体化する/, /変化した段階を記録する/, /順に整理して引き継ぐ/]);
    await expect(f.locator('.steps__step').nth(2).locator('.criteria__group')).toHaveText(['食形態', '座り方', '必要な介助', '観察された変化']);
  } },
  { path: '/articles/delirium-multicomponent-care/', id: 'delirium-prevention-factors', title: '評価・調整する要素', source: /#src-DELIR$/, cited: 'Delirium: prevention, diagnosis', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['見当識', '移動', '睡眠', '聞こえ', '見え方']);
  } },
  { path: '/articles/cognition-informant-history/', id: 'informant-history', title: '家族などから聞く流れ', source: /#src-DEMENTIA$/, cited: 'Dementia: assessment', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/両方から聞く/, /活動の例を聞く/, /一致しない説明は両方を記録する/]);
    await expect(f.locator('.steps__step').nth(1).locator('.criteria__group')).toHaveText(['請求書の支払い', '通院の予定']);
  } },
  { path: '/articles/cognition-reversible-contributors/', id: 'cognition-contributors', title: '結果に影響しうる背景', source: /#src-DEMENTIA$/, cited: 'Dementia: assessment', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['せん妄', '気分の低下', '聞こえや見え方', '薬剤']);
    await expect(f.locator('.editorial-figure__notes li')).toHaveCount(5);
  } },
  { path: '/articles/dementia-carer-support/', id: 'carer-concerns', title: '家族介護者の困り事を聞く', source: /#src-DEMENTIA$/, cited: 'Dementia: assessment', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['家事や身体介助', '外出の調整', '夜間の見守り', '相談先が分からないこと']);
    await expect(f.locator('.editorial-figure__notes li')).toHaveCount(7);
  } },  { path: '/articles/fracture-liaison-service/', id: 'fls-handoff', title: '担当が異なるときに明確にすること', source: /#src-FLS$/, cited: 'Capture the Fracture', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['初回骨折の情報', '評価まで進んだか', '誰が経過を確認するか']);
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['再骨折予防の受診先', '連絡先']);
  } },
  { path: '/articles/low-intake-or-assimilation/', id: 'intake-or-assimilation', title: '摂取の低下を整理する', source: /#src-GLIM$/, cited: 'GLIM criteria', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['食べられる量が減る', '食べた栄養を吸収しにくい']);
    await expect(f.locator('.editorial-figure__notes li')).toHaveCount(7);
  } },
  { path: '/articles/napping-and-night-sleep/', id: 'nap-and-night', title: '昼寝と夜の睡眠を並べて見る', source: /#src-SLEEP$/, cited: '健康づくりのための睡眠ガイド2023', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['時刻', '長さ']);
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['どの活動中に眠くなるか', '本人が何に困るか', '夜に休めたか', '日中の生活が成り立っているか']);
  } },
  { path: '/articles/sleep-environment-in-care/', id: 'care-sleep-environment', title: '入院・入所での睡眠環境の確かめ方', source: /#src-SLEEP$/, cited: '健康づくりのための睡眠ガイド2023', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/自宅との違いを並べる/, /眠る時間帯と目が覚める介入を共有する/, /調整したあとに確かめる/]);
    await expect(f.locator('.steps__step').nth(0).locator('.criteria__group')).toHaveText(['寝る時刻', '照明や物音', '夜間に起きる理由', '日中の過ごし方']);
  } },
  { path: '/articles/hearing-loss-consultation/', id: 'hearing-consultation', title: '聞こえに合わせた面談の進め方', source: /#src-WHOHEAR$/, cited: 'Deafness and hearing loss', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/聞こえやすい条件を確かめる/, /本人の希望に合わせた方法を選ぶ/, /受け取った内容を確認する/]);
    await expect(f.locator('.steps__step').nth(0).locator('.criteria__group')).toHaveText(['距離', '向き', '環境']);
  } },
  { path: '/articles/sensory-aids-in-acute-care/', id: 'sensory-aids-handoff', title: '補助具の申し送り', source: /#src-DELIR$/, cited: 'Delirium: prevention, diagnosis', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['所在', '使える状態にあるか']);
    await expect(f.locator('.editorial-figure__notes li')).toHaveCount(5);
  } },
  { path: '/articles/vision-and-mobility/', id: 'vision-mobility-check', title: '移動場面で見え方を確かめる', source: /#src-WHOVIS$/, cited: 'Blindness and vision impairment', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['いつ', 'どの場所で']);
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['眼鏡の有無', '明るさ', '動線']);
  } },
  { path: '/articles/sensory-communication-materials/', id: 'accessible-materials', title: '説明資料を渡して確かめるまで', source: /#src-WHOVIS$/, cited: 'Blindness and vision impairment', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/受け取れる形式を聞く/, /読みやすいかを確かめる/, /伝わったかを尋ねる/]);
    await expect(f.locator('.steps__step').nth(0).locator('.criteria__group')).toHaveText(['大きめの文字', '見やすい配色', '短い文面', '読み上げ']);
  } },
  { path: '/articles/acp-revisiting/', id: 'acp-review', title: 'ACPを見直す流れ', source: /#src-ACP$/, cited: '「人生会議」してみませんか', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/前回の話し合いを確かめる/, /変えたい点と大切にしたいことを聞き分ける/, /変わりやすい点も確かめる/, /記録に残す/]);
    await expect(f.locator('.steps__step').nth(3).locator('.criteria__group')).toHaveText(['確認した日', '本人の言葉', '共有先']);
  } },
  { path: '/articles/acp-recording/', id: 'acp-record-items', title: '話し合いの記録で区別すること', source: /#src-ACPGL$/, cited: '人生の最終段階における医療・ケアの決定プロセスに関するガイドライン', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['本人の意思が確認できたか', '説明した選択肢', 'その場にいた人', '次に確認する事項']);
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['本人の希望', '文書の確認先', '更新された時期']);
  } },
  { path: '/articles/shared-decision-making/', id: 'sdm-steps', title: '選択肢を比べる流れ', source: /#src-SDM$/, cited: 'Shared decision making', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/大切にすることを確かめる/, /選べる方法を比べる/, /暮らしへの関わりを言葉にする/, /話し合いの後に確かめる/]);
    await expect(f.locator('.steps__step').nth(1).locator('.criteria__group')).toHaveText(['利益', '負担', '不確かさ']);
  } },
  { path: '/articles/home-transition-first-contact/', id: 'discharge-contacts', title: '退院時にそろえる情報', source: /#src-NICETRANS$/, cited: 'Transition between inpatient hospital settings', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['自宅や施設での支援を誰が行うか', '問題が起きたときに誰に相談するか']);
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['実際に可能な時間帯', '内容']);
  } },
  { path: '/articles/community-support-map/', id: 'community-support', title: '在宅の支援先の整理', source: /#src-ICOPE$/, cited: 'Integrated care for older people', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/困っている場面を把握する/, /相談先を書き出す/, /定期的に必要性を確かめる/]);
    await expect(f.locator('.steps__step').nth(1).locator('.criteria__group')).toHaveText(['連絡の窓口', '利用できる時間', '本人の希望']);
  } },
  { path: '/articles/unpaid-carer-capacity/', id: 'carer-capacity', title: '家族などの支援で確かめること', source: /#src-ICOPE$/, cited: 'Integrated care for older people', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['できること', '担いたいこと', '既に負担になっていること']);
    await expect(f.locator('.editorial-figure__notes li')).toHaveCount(5);
  } },
  { path: '/articles/social-participation-goals/', id: 'participation-goals', title: '社会参加の目標の扱い方', source: /#src-ICF$/, cited: 'How to use the ICF', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/意味を感じる活動から選ぶ/, /出づらくなった理由を聞く/, /参加の様子を確かめる/]);
    await expect(f.locator('.steps__step').nth(1).locator('.criteria__group')).toHaveText(['体調', '移動手段', '会場への出入り', '本人が参加を望むか']);
  } },  { path: '/articles/frailty-and-disability/', id: 'frailty-disability', title: 'フレイルと障害の見方の違い', source: /#src-FRAIL$/, cited: 'フレイルに関する日本老年医学会からのステートメント', check: async (f) => {
    const table = f.getByRole('table', { name: 'フレイルと障害の見方の違い' });
    await expect(table.locator('thead th')).toHaveText(['フレイル', '障害']);
    await expect(table.locator('th[scope="rowgroup"]')).toHaveText(['着目すること', '記録の分け方']);
    await expect(table.getByRole('cell')).toHaveText([/^病気などの負担/, /^いま実際に/, /^負担に対する脆弱性/, /^現在支援が必要な活動/]);
  } },
  { path: '/articles/sarcopenia-midlife/', id: 'midlife-age-bands', title: '50〜64歳を含む調査を読むとき', source: /#src-AWGS25$/, cited: 'Asian Working Group for Sarcopenia 2025', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/年齢区分を記録する/, /比べる前に確かめる/, /研究計画で測り方を揃える/]);
    await expect(f.locator('.steps__step').nth(1).locator('.criteria__group')).toHaveText(['年齢構成', '採用基準']);
    await expect(f.locator('.steps__step').nth(2).locator('.criteria__group')).toHaveText(['筋力', '筋量']);
  } },
  { path: '/articles/sarcopenic-obesity/', id: 'sarcopenic-obesity-concept', title: 'サルコペニア肥満の捉え方', source: /#src-SO$/, cited: 'ESPEN and EASO Consensus Statement', check: async (f) => {
    await expect(f).toContainText('合意文書は、次の両方が共存する状態をサルコペニア肥満として扱います');
    await expect(f.locator('.criteria__group')).toHaveText(['過剰な脂肪', '筋量・筋機能の低下']);
    // 定義なので、診断の判定と同じ見た目の枠は使わない
    await expect(f.locator('.criteria__decision')).toHaveCount(0);
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['脂肪の指標', '筋機能の指標', '筋量の補正法']);
  } },
  { path: '/articles/alive-at-home-outcome/', id: 'alive-at-home', title: '「自宅で生存」の数え方', source: /#src-CGAREV$/, cited: 'Comprehensive geriatric assessment for older adults admitted to hospital', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['生存している', '自宅で暮らしている']);
    await expect(f.locator('.criteria__decision')).toContainText('両方を満たす場合に');
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['追跡の時点', '入院時の住まい', '退院後の支援']);
  } },
  { path: '/articles/fall-risk-and-fracture-risk/', id: 'fall-fracture-risk', title: '転倒リスクと骨折リスクの違い', source: /#src-NICEFALL$/, cited: 'Falls: assessment and prevention in older people', check: async (f) => {
    const table = f.getByRole('table', { name: '転倒リスクと骨折リスクの違い' });
    await expect(table.locator('thead th')).toHaveText(['転倒リスク', '骨折リスク']);
    await expect(table.locator('th[scope="rowgroup"]')).toHaveText(['注目すること', '記録の分け方']);
    await expect(table.getByRole('cell')).toHaveText([/^転びやすさ/, /^骨の弱さ/, /^転倒の背景/, /^骨折後または骨について/]);
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['骨の評価', 'その後のフォローの課題']);
  } },
  { path: '/articles/low-bmi-and-malnutrition/', id: 'glim-phenotype', title: 'BMIと並べて見る情報', source: /#src-GLIM$/, cited: 'GLIM criteria', check: async (f) => {
    await expect(f).toContainText('次のそれぞれが低栄養診断に使う表現型の一つです');
    await expect(f.locator('.criteria__group')).toHaveText(['低BMI', '体重が減った経過', '筋肉量減少']);
    await expect(f.locator('.criteria__decision')).toHaveCount(0);
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['年齢や地域の区分', '身長・体重をどう把握したか']);
  } },
  { path: '/articles/albumin-and-nutrition/', id: 'albumin-reading', title: '低値をみたときに確かめること', source: /#src-ASPENALB$/, cited: 'An ASPEN Position Paper', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/栄養評価の情報を集める/, /炎症や疾患の影響を考える/, /採血時の状況を併記する/]);
    await expect(f.locator('.steps__step').nth(0).locator('.criteria__group')).toHaveText(['体重', '摂取量', '筋肉量']);
    await expect(f.locator('.steps__step').nth(2).locator('.criteria__group')).toHaveText(['採血時の病状', '最近の食事・体重の経過']);
  } },
  { path: '/articles/nutrition-and-hydration/', id: 'hydration-check', title: '水分について確かめること', source: /#src-ESPEN$/, cited: 'ESPEN practical guideline', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['飲み物を手に取れるか', '本人が好む飲み物が用意できるか', '飲み込みに困りがないか']);
    await expect(f.locator('.editorial-figure__notes dt')).toHaveText(/水分量の調整や嚥下の課題があるとき/);
  } },
  { path: '/articles/silent-aspiration/', id: 'beyond-coughing', title: 'むせのほかに記録すること', source: /#src-ASHA$/, cited: 'Adult Dysphagia', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['飲み込みに時間を要する', '口に残る', '途中で疲れる']);
    await expect(f.locator('.editorial-figure__notes dt')).toHaveText([/誤嚥を確認する必要があるとき/, /「むせなし」と書くとき/]);
  } },
  { path: '/articles/medication-cascade/', id: 'prescribing-cascade', title: '処方カスケードの連鎖', source: /#src-POLY$/, cited: '高齢者の医薬品適正使用の指針', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/薬物有害事象による症状が出る/, /症状が新しい病気などと解釈される/, /別の薬が追加される/]);
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['開始日', '用量変更', '症状の経過']);
  } },
  { path: '/articles/hypoactive-delirium/', id: 'hypoactive-signs', title: '静かな変化の捉え方', source: /#src-DELIR$/, cited: 'Delirium: prevention, diagnosis', check: async (f) => {
    await expect(f.locator('.criteria__group')).toHaveText(['反応がゆっくりになる', '動きが減る', '会話から引いていく']);
    await expect(f.locator('.editorial-figure__notes li')).toHaveText(['眠気', '食事量', '注意の向き方']);
  } },
  { path: '/articles/sleep-restfulness/', id: 'sleep-time-restfulness', title: '時間と休養感から睡眠を聞き取る', source: /#src-SLEEP$/, cited: '健康づくりのための睡眠ガイド2023', check: async (f) => {
    await expect(f.getByRole('heading', { level: 3 })).toHaveText([/長さと休めた感覚を分けて聞く/, /時間だけでは分からない変化を確かめる/, /経過を共有する/]);
    await expect(f.locator('.steps__step').nth(0).locator('.criteria__group')).toHaveText(['何時間眠ったか', '起きたときに休めたと感じるか']);
    await expect(f.locator('.steps__step').nth(1).locator('.criteria__group')).toHaveText(['夜間の中途覚醒', '日中の眠気', '生活への影響']);
  } },
  { path: '/articles/intrinsic-capacity/', id: 'capacity-environment', title: '能力と環境を分けて記録する', source: /#src-ICOPE$/, cited: 'Integrated care for older people', check: async (f) => {
    const table = f.getByRole('table', { name: '能力と環境を分けて記録する' });
    await expect(table.locator('thead th')).toHaveText(['本人の能力', '活動を支える環境']);
    await expect(table.locator('th[scope="rowgroup"]')).toHaveText(['把握すること', '例']);
    await expect(table.getByRole('cell')).toHaveText([/^移動、認知、感覚/, /^本人が暮らす環境/, /^歩く力に変化がある/, /^近くに休める場所/]);
  } },
];

/**
 * 夜の配色と印刷での図表。夜の配色に切り替わってもコントラストを保つこと。
 * 印刷では、夜の配色の端末からでも白地・黒字に戻り、改ページで図表が崩れにくい設定であること
 * （見出しと導入文を本体から離さない。冒頭の条件と表の図は Firefox でも効くよう見出しから本体までをまとめて避ける。
 * 手順は矢印ごと次のページへ送る。1ページに収まらない表は、行とまとまりの途中で切らない）。
 * 実際の改ページの位置は Chromium の PDF で確かめた（docs/status.md）。ここでは設定を確かめる。
 */
async function expectNightAndPrint(page: Page, f: Locator, id: string) {
  // 種類（steps・criteria・table）。本文の途中の印（--inline）はクラスの順によらず除く
  const kind = await f.evaluate((el) => [...el.classList].find((name) => name.startsWith('editorial-figure--') && name !== 'editorial-figure--inline')!.slice('editorial-figure--'.length));
  const inline = await f.evaluate((el) => el.classList.contains('editorial-figure--inline'));
  const day = await f.evaluate((el) => getComputedStyle(el).color);
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await f.evaluate((el) => getComputedStyle(el).color)).not.toBe(day);
  const night = await new AxeBuilder({ page }).include(`#${id}`).withTags(WCAG_TAGS).analyze();
  expect(night.violations.map((v) => v.id)).toEqual([]);
  await page.emulateMedia({ media: 'print', colorScheme: 'dark' });
  const print = await f.evaluate((root) => {
    const all = [root, ...root.querySelectorAll('*')];
    const style = (el: Element | null, pseudo?: string) => (el ? getComputedStyle(el, pseudo) : null);
    const items = [...root.querySelectorAll('.steps__item')];
    return {
      color: getComputedStyle(root).color,
      // 背景は白か透明（暗い面や色の付いた面が残らない）
      shaded: all.map((el) => getComputedStyle(el).backgroundColor).filter((bg) => bg !== 'rgba(0, 0, 0, 0)' && bg !== 'rgb(255, 255, 255)'),
      heading: style(root.querySelector(':scope > .editorial-figure__main > :is(h2, h3)'))!.breakAfter,
      lead: root.querySelector('.editorial-figure__lead') ? `${style(root.querySelector('.editorial-figure__lead'))!.breakAfter} ${style(root.querySelector('.editorial-figure__lead'))!.breakInside}` : 'avoid avoid',
      figure: getComputedStyle(root).breakInside,
      main: style(root.querySelector('.editorial-figure__main'))!.breakInside,
      // 図の本体があり、見出し・導入文・本体がまとまりの中に、注記はまとまりの外にある（Firefox で見出しを本体から離さないため）
      wrapped: root.querySelector('.steps, .editorial-figure__frame, table') !== null
        && [root.querySelector(':is(h2, h3)'), root.querySelector('.editorial-figure__lead'), root.querySelector('.steps, .editorial-figure__frame, table')]
          .every((el) => el === null || el.closest('.editorial-figure__main') !== null)
        && root.querySelector('.editorial-figure__main .editorial-figure__notes') === null,
      // 表のまとまり（食事・飲料など）が複数あれば、まとまりの途中で切らず、まとまりの名前を次の行から離さない
      groups: [...root.querySelectorAll('.quick-table tbody')].filter((_, __, all) => all.length > 1).map((el) => getComputedStyle(el).breakInside).filter((value) => value !== 'avoid'),
      labels: [...root.querySelectorAll('.quick-table__group')].map((el) => getComputedStyle(el).breakAfter).filter((value) => value !== 'avoid'),
      parts: [...root.querySelectorAll('.editorial-figure__frame, .editorial-figure__notes > div, .steps__item, tr')].map((el) => getComputedStyle(el).breakInside).filter((value) => value !== 'avoid'),
      // 手順の間の矢印は、次の手順の li の中（上の余白）に描かれている
      arrows: items.slice(1).filter((li) => {
        const top = parseFloat(getComputedStyle(li, '::before').top);
        return !(top >= 0 && top < parseFloat(getComputedStyle(li).paddingTop));
      }).map((li) => li.textContent!.trim().slice(0, 20)),
    };
  });
  // 背の高い手順図と、本文の途中の表の図は、まとめると大きな空白が出るので手順・行・まとまりごとに避ける（main は auto）。
  // 条件の図は枠を切らないので、本文の途中でもまとめる
  expect(print).toEqual({ color: 'rgb(0, 0, 0)', shaded: [], heading: 'avoid', lead: 'avoid avoid', figure: 'auto', main: kind === 'steps' || (inline && kind === 'table') ? 'auto' : 'avoid', wrapped: true, groups: [], labels: [], parts: [], arrows: [] });
  const paper = await new AxeBuilder({ page }).include(`#${id}`).withTags(WCAG_TAGS).analyze();
  expect(paper.violations.map((v) => v.id)).toEqual([]);
  await page.emulateMedia({ media: 'screen', colorScheme: 'light' });
}

/** 見出しの列を広く取る表（headerWidth: 'wide'）で、見出しの列が表の半分より広いこと。 */
async function expectWideHeader(table: Locator) {
  const ratio = await table.evaluate((el) => el.querySelector('thead th')!.getBoundingClientRect().width / el.getBoundingClientRect().width);
  expect(ratio).toBeGreaterThan(0.5);
}

for (const width of [320, 390, 1440]) {
  for (const figure of figures) {
    test(`${figure.id} figure follows the lead at ${width}px`, async ({ page }) => {
      test.skip(entry.length === 0);
      await page.setViewportSize({ width, height: 850 });
      await page.goto(figure.path);
      await expect(page.locator('.editorial-article__status')).toContainText(EDITORIAL_LABEL);
      const f = page.locator(`#${figure.id}`);
      if (figure.follows) {
        const before = (await f.locator('xpath=preceding-sibling::*[1]').textContent()) ?? '';
        expect(before.slice(0, figure.follows.length)).toBe(figure.follows);
      } else {
        // AWGS 2025 は早見表を結論の直後に置き、条件の図は基準値の表の後に置く（2026-12-31）
        // GLIM と CFS も早見表を先に置き、図は初版の導入文の直後に置く（2026-12-31）
        const before = figure.id === 'awgs-criteria' ? '#thresholds' : ['glim-flow', 'cfs-record'].includes(figure.id) ? '.editorial-article__intro' : '.editorial-article__lead';
        await expect(page.locator(`${before} + .editorial-figure`)).toHaveAttribute('id', figure.id);
      }
      await expect(f.getByRole('heading', { level: figure.follows ? 3 : 2 })).toHaveText(figure.title);
      await figure.check(f);
      // 図表の中の要素が、図表の幅（viewport が真なら画面の幅も）を越えない。
      const figureOverflow = (viewport: boolean) => f.evaluate((root, viewport) => {
        const box = root.getBoundingClientRect().right;
        const right = (viewport ? Math.min(box, innerWidth) : box) + 1;
        return [...root.querySelectorAll('*')].filter((el) => el.getBoundingClientRect().right > right).map((el) => el.outerHTML.slice(0, 80));
      }, viewport);
      expect(await figureOverflow(true)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      // 引用番号だけのまとまり（強調の後など、文末の語を持たないもの）は、番号同士を分けて折り返さない。
      const split = await f.locator('.figure-line__cites').evaluateAll((ends) => ends.filter((el) => new Set([...el.getClientRects()].map((r) => Math.round(r.top))).size > 1).length);
      expect(split).toBe(0);
      // そのまとまりが、前の文字と別の行に単独で送られない（文末の語のまとまりは、語ごと次の行に送ってよい）。
      const lone = await f.locator('.figure-line__cites').evaluateAll((ends) => ends.filter((el) => {
        const range = document.createRange();
        range.setStart(el.closest('p, li, dd, dt, td, th, h3, div')!, 0);
        range.setEndBefore(el);
        const before = [...range.getClientRects()].filter((r) => r.width > 0.5).at(-1);
        const first = el.getClientRects()[0];
        return before !== undefined && first !== undefined && first.top > before.top + before.height / 2;
      }).map((el) => el.closest('p, li, dd, dt, td, th, h3, div')!.textContent!.trim().slice(-20)));
      expect(lone).toEqual([]);
      // 文末の語と引用番号のまとまり（inline-block）は、通常の文字の大きさでは中で折り返さない。
      const wrapped = await f.locator('.figure-line__end').evaluateAll((ends) => ends.filter((el) => {
        const style = getComputedStyle(el);
        const line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2;
        return el.getBoundingClientRect().height > line * 1.5;
      }).map((el) => el.textContent));
      expect(wrapped).toEqual([]);
      // 引用番号の付いた文や項目で、最後の行に「す。」「ます。」などの数文字だけが残らない。
      // 閉じ括弧・句読点を除いて3文字以上（表のセルは語の2文字以上）。引用番号だけの行は上の試験で確かめる。
      const short = await f.evaluate((root) => {
        const blocks = new Set([...root.querySelectorAll('.figure-line__end, .figure-line__cites')].map((el) => el.closest('p, li, dd, dt, td, th, h3, div')!));
        return [...blocks].flatMap((block) => {
          const chars: { c: string; top: number; bottom: number }[] = [];
          const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
            if (node.parentElement!.closest('.cite, .visually-hidden')) continue;
            // 1文字ずつ（拡張領域の漢字などの2単位の文字も1文字として）位置を取る
            let offset = 0;
            for (const c of node.data) {
              if (!/\s/u.test(c)) {
                const range = document.createRange();
                range.setStart(node, offset);
                range.setEnd(node, offset + c.length);
                const rect = range.getClientRects()[0];
                if (rect) chars.push({ c, top: rect.top, bottom: rect.bottom });
              }
              offset += c.length;
            }
          }
          const last = chars.at(-1);
          if (!last) return [];
          const line = chars.filter((x) => x.top < last.bottom - 2 && x.bottom > last.top + 2);
          const visible = line.filter((x) => !/[）」』〕】〉》］｝。、・：；！？…‥)\].,:;!?]/u.test(x.c)).length;
          return line.length < chars.length && visible < (block.matches('td, th') ? 2 : 3) ? [chars.map((x) => x.c).join('').slice(-20)] : [];
        });
      });
      expect(short).toEqual([]);
      const axe = await new AxeBuilder({ page }).include(`#${figure.id}`).withTags(WCAG_TAGS).analyze();
      expect(axe.violations.map((v) => v.id)).toEqual([]);
      if (width === 390) await expectNightAndPrint(page, f, figure.id);
      const cite = f.getByRole('link', { name: /^出典/ }).first();
      const target = await cite.getAttribute('href');
      await cite.click();
      await expect(page).toHaveURL(figure.source);
      await expect(page.locator(target!)).toBeInViewport();
      await expect(page.locator(target!)).toContainText(figure.cited);
      // 文字を200%に拡大しても、最も狭い幅で図表の中身が図表の枠を越えない（CSS の font-size で代用。ページ全体の幅は下の試験で確かめる）。
      if (width === 320) {
        await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
        expect(await figureOverflow(false)).toEqual([]);
      }
    });
  }
}

// 文字を200%に拡大しても、図表のあるページが最も狭い幅で横にはみ出さない（CSS の font-size で代用）。
test('figure pages keep their width at 320px with 200% text', async ({ page }) => {
  test.skip(entry.length === 0);
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 320, height: 850 });
  const wide: string[] = [];
  for (const path of new Set(figures.map((figure) => figure.path))) {
    await page.goto(path);
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    if (await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) > 0) wide.push(path);
  }
  expect(wide).toEqual([]);
});

for (const width of [320, 1440]) {
  test(`J-CHS editorial first edition at ${width}px`, async ({ page }) => {
    test.skip(entry.length === 0);
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/reference/frailty/');
    await page.locator('.quick-criteria a').click();
    await expect(page).toHaveURL(/\/reference\/frailty\/j-chs-2020\/$/);
    await expect(page.locator('.editorial-article__status')).toContainText(EDITORIAL_LABEL);
    const flow = page.locator('#assessment-flow');
    await expect(flow.locator('#quick-items tbody tr')).toHaveCount(5);
    await expect(flow.locator('#quick-bands tbody th')).toHaveText(['0項目', '1〜2項目', '3〜5項目']);
    const source = flow.getByRole('link', { name: /^出典/ }).first();
    await source.click();
    await expect(page).toHaveURL(/#src-JCHS$/);
    await expect(page.locator('#src-JCHS')).toContainText('配布版230427ver');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    const axe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(axe.violations.map((v) => v.id)).toEqual([]);
  });
}

// 編集初版の改訂（ADR-0021）：基準値の表・本文段落とも、承認された版と表示を照合する。
const revisionPublication = entry.length ? loadEditorialPublication() : null;
const approvedPageRevisions = revisionPublication ? loadEditorialRevisions(revisionPublication.pages, revisionPublication.sources) : null;
const revised = entry.flatMap((p) => {
  const approval = revisionApprovalFor(loadRevisionRecord(), p.article);
  const revision = approvedPageRevisions?.get(p.article.slug);
  return approval && revision ? [{ path: p.path, approval, revision }] : [];
});
for (const width of [320, 1280]) {
  test(`approved editorial revisions show their exact content at ${width}px`, async ({ page }) => {
    test.skip(revised.length === 0);
    await page.setViewportSize({ width, height: 850 });
    for (const { path, approval, revision } of revised) {
      await page.goto(path);
      const isThreshold = 'thresholds' in revision;
      const section = page.locator(isThreshold ? '#thresholds' : 'article[data-editorial-edition]');
      await expect(section).toHaveAttribute('data-revision', approval.sha256);
      if ('body' in revision) {
        for (const patch of revision.body.patches) {
          for (const paragraph of patch.paragraphs) {
            await expect(page.locator('.editorial-article__body > p').filter({ hasText: paragraph.text })).toBeVisible();
            if (paragraph.heading) await expect(page.getByRole('heading', { name: paragraph.heading, exact: true })).toBeVisible();
          }
        }
        for (const source of revision.body.sources) await expect(page.locator(`#src-${source.source_id}`)).toContainText(source.citation);
      }
      await expect(page.locator('.editorial-article__status')).toContainText(`${approval.approved_on} 改訂`);
      await expect(page.locator('body')).not.toContainText('公開前の確認用');
      // 表の出典の番号は、同じページの出典の一覧に行き着く
      for (const href of await section.locator('a.cite').evaluateAll((as) => as.map((a) => a.getAttribute('href')))) {
        await expect(page.locator(href!)).toHaveCount(1);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      const axe = await new AxeBuilder({ page }).include(isThreshold ? '#thresholds' : 'article[data-editorial-edition]').withTags(WCAG_TAGS).analyze();
      expect(axe.violations.map((v) => v.id)).toEqual([]);
    }
  });
}
