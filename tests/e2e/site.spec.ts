import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { CORNERS, loadIssues } from '../../pipeline/issues.ts';
import { pathForSlug } from '../../pipeline/reference/catalog.ts';

// 件数はプレビュー用スナップショットから求める（取込件数が変わってもテストを書き換えない）
const SNAP = JSON.parse(readFileSync(new URL('../../data/snapshots/preview/snapshot.json', import.meta.url), 'utf8')) as {
  evidence: { evidence_id: string; topics: string[] }[]; concepts?: { slug: string; human_approved: boolean }[]; perspectives?: { slug: string }[];
  articles: { slug: string; human_approved: boolean }[]; topics: { topic_id: string }[];
};
// Reference のページは目録の恒久URL（ADR-0013）。論説も同じスナップショットから
const CONCEPT_PAGES = (SNAP.concepts ?? []).map((c) => pathForSlug(c.slug));
const PERSPECTIVE_PAGES = (SNAP.perspectives ?? []).map((p) => `/perspectives/${p.slug}/`);
const TOTAL = SNAP.evidence.length;
const CGA = SNAP.evidence.filter((e) => e.topics.includes('cga')).length;

const PAGES = ['/', '/evidence/', '/evidence/GME-000001/', '/topics/', '/topics/polypharmacy/', '/learn/', '/learn/specimen-walk/', '/about/', '/corrections/', '/methods/', '/internal/', '/internal/quality/', '/internal/sources/', '/internal/design/', '/reference/', '/perspectives/', ...CONCEPT_PAGES, ...PERSPECTIVE_PAGES];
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
  const count = page.locator('#result-count');
  // 索引の読み込みと入力の待ち（200ms）の後の描画を待つ：「全体N件中 M件が該当」で 0 < M < N になるまで
  const narrowed = async () => {
    const m = (await count.textContent())?.match(/(\d+)件中 (\d+)件が該当/);
    return m ? Number(m[2]) > 0 && Number(m[2]) < Number(m[1]) : false;
  };
  const row = (id: string) => page.locator(`#ev-list a[href="/evidence/${id}/"]`);
  const hits = async () => Number((await count.textContent())?.match(/中 (\d+)件が該当/)?.[1] ?? NaN);

  // 英語の題だけの研究（不適切処方の削減）が「多剤併用」で出る。辞書がなければ出ない（tests/unit/search-eval.test.ts）
  await page.fill('#f-q', '多剤併用');
  await expect(page).toHaveURL(/\?q=/);
  await expect.poll(narrowed).toBe(true);
  await expect(row('GME-000038')).toHaveCount(1);
  const poly = await hits();

  // 空白で区切ると AND：有病率の研究だけに絞られ、上の研究は外れる
  await page.fill('#f-q', '多剤併用 有病率');
  await expect.poll(hits).toBeLessThan(poly);
  await expect.poll(hits).toBeGreaterThan(0);
  await expect(row('GME-000019')).toHaveCount(1);
  await expect(row('GME-000038')).toHaveCount(0);

  // 略語
  await page.fill('#f-q', 'CGA');
  await expect(page).toHaveURL(/\?q=CGA/);
  await expect.poll(narrowed).toBe(true);
});

test('search: typing before the index loads keeps the list, then applies the query (UI-03)', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((r) => { release = r; });
  await page.route('**/evidence/index.json', async (route) => { await held; await route.continue(); });
  await page.goto('/evidence/');
  const rows = page.locator('#ev-list > li');
  const initial = await rows.count();
  expect(initial).toBeGreaterThan(1);
  await page.fill('#f-q', '多剤併用 有病率');
  await page.waitForTimeout(400); // 入力の待ち（200ms）を過ぎても、読み込み前は一覧を消さない
  await expect(rows).toHaveCount(initial);
  await expect(page.locator('#result-count')).not.toContainText('0件中 0件');
  release();
  await expect.poll(() => rows.count()).toBeLessThan(initial);
  await expect(page.locator('#ev-list a[href="/evidence/GME-000019/"]')).toHaveCount(1);
  await expect(page.locator('#f-q')).toHaveValue('多剤併用 有病率');
  await expect(page).toHaveURL(/\?q=/);
});

test('search: clearing the conditions before the index loads is not undone by the URL (UI-03)', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((r) => { release = r; });
  await page.route('**/evidence/index.json', async (route) => { await held; await route.continue(); });
  await page.goto(`/evidence/?q=${encodeURIComponent('多剤併用 有病率')}`);
  const rows = page.locator('#ev-list > li');
  const initial = await rows.count();
  await page.click('#f-reset');
  release();
  await expect(page.locator('#result-count')).toContainText(`${initial}件が該当`);
  await expect(rows).toHaveCount(initial);
  await expect(page.locator('#f-q')).toHaveValue('');
  await expect(page).not.toHaveURL(/[?&]q=/);
});

test('search: conditions with only one possible value are not offered (UI-03)', async ({ page }) => {
  await page.goto('/evidence/');
  await page.locator('#advanced-filters summary').click();
  // 試作の研究の原文はすべて英語：言語の条件は選んでも結果が変わらないため出さない。研究デザイン・出版年は複数ある
  await expect(page.locator('#f-lang')).toHaveCount(0);
  await expect(page.locator('#f-design')).toBeVisible();
  await expect(page.locator('#f-year')).toBeVisible();
});

test('search from the home page searches every kind and hands studies over to the study list', async ({ page }) => {
  await page.goto('/');
  await page.fill('#hero-q', '35521829');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/search\/\?q=35521829/);
  const studies = page.getByRole('region', { name: '研究' });
  await expect(studies.locator('.site-hit')).toHaveCount(1);
  await studies.getByRole('link', { name: /研究一覧で/ }).click();
  await expect(page).toHaveURL(/\/evidence\/\?q=35521829/);
  await expect(page.locator('#ev-list > li')).toHaveCount(1);
});

test('search narrows to one kind, keeps it in the URL, and says when nothing matches', async ({ page }) => {
  await page.goto('/search/?q=%E3%83%95%E3%83%AC%E3%82%A4%E3%83%AB');
  await expect(page.getByRole('region', { name: 'テーマ' }).locator('.site-hit').first()).toBeVisible();
  await page.getByRole('radio', { name: /^テーマ/ }).check();
  await expect(page).toHaveURL(/kind=topic/);
  await expect(page.getByRole('region', { name: '研究' })).toHaveCount(0);
  await page.fill('#s-q', 'zzzzqqq');
  await page.keyboard.press('Enter');
  await expect(page.locator('#s-status')).toContainText('該当するものはありません');
});

test('a search asked for before the search data arrives runs once it arrives, with the words and kind chosen meanwhile', async ({ page }) => {
  // 索引の到着を止めておき、その間に語と種類を変えて検索する（URL の値で上書きしない・検索を黙って捨てない）
  let release!: () => void;
  const held = new Promise<void>((r) => { release = r; });
  await page.route('**/search/index.json', async (route) => { await held; await route.continue(); });
  await page.goto('/search/?q=zzzzqqq&kind=topic');
  await expect(page.locator('#s-status')).toHaveText('検索データを読み込んでいます…');
  await page.getByRole('radio', { name: /^すべて/ }).check();
  await page.fill('#s-q', 'フレイル');
  await page.keyboard.press('Enter');
  release();
  await expect(page.getByRole('region', { name: 'テーマ' }).locator('.site-hit').first()).toBeVisible();
  await expect(page.locator('#s-q')).toHaveValue('フレイル');
  await expect(page.getByRole('radio', { name: /^すべて/ })).toBeChecked();
  await expect(page).toHaveURL(/\?q=%E3%83%95%E3%83%AC%E3%82%A4%E3%83%AB$/);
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
  // 模式データ（架空の研究。ADR-0016）の 97.5% 片側の区間と、原典の不一致の注記
  await page.goto('/evidence/?q=99900002');
  await expect(page.locator('#ev-list > li')).toHaveCount(1);
  await page.locator('#ev-list .ev-row__title a').click();
  await expect(page.locator('table.outcomes')).toContainText('97.5%片側CI 0.92〜∞');
  await expect(page.locator('.outcome-notes')).toContainText('本文の表と抄録で区間の下限が異なる（架空の不一致）');
  await expect(page.locator('.outcome-notes a').first()).toHaveAttribute('href', 'https://example.org/specimen/99900002');
  // 架空の PMID・DOI は存在しない原典へリンクしない（識別子は文字だけ）
  await expect(page.locator('ul.ids')).toContainText('99900002');
  await expect(page.locator('ul.ids a')).toHaveCount(0);
  await expect(page.locator('a[href*="pubmed.ncbi.nlm.nih.gov/999"], a[href*="doi.org/10.5555"]')).toHaveCount(0);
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

test('home and navigation lead to the three pillars (Reference / Evidence / Perspective)', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'ひらかれた老年医学へ。' })).toBeVisible();
  // 主な概念は題の下で一つずつ示す（テーマの下位に置かない）
  const concepts = page.getByRole('navigation', { name: /^基本概念・基準を引く/ });
  await expect(concepts.getByRole('link', { name: 'サルコペニア' })).toHaveAttribute('href', /^\/reference\/(#sarcopenia|sarcopenia\/)$/);
  await expect(page.getByRole('region', { name: '最新研究' })).toBeVisible();
  await expect(page.getByRole('region', { name: '論説' })).toBeVisible();
  // 標語は理念の節に1回だけ（題・フッターでは繰り返さない）
  await expect(page.getByText('老年医学は、専門医だけでは完結しない。')).toHaveCount(1);
  await expect(page.getByRole('heading', { name: '老年医学は、専門医だけでは完結しない。' })).toHaveCount(1);
  await page.getByRole('navigation', { name: '主要' }).getByRole('link', { name: '基本概念・基準' }).click();
  await expect(page).toHaveURL(/\/reference\/$/);
  await expect(page.getByRole('heading', { level: 1, name: '基本概念・基準' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: '主要' }).getByRole('link', { name: '基本概念・基準' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('navigation', { name: 'パンくずリスト' })).toBeVisible();
  await page.goto('/perspectives/');
  await expect(page.getByRole('heading', { level: 1, name: '論説' })).toBeVisible();
  await expect(page.getByText('AIの下書きを専門家の意見として扱いません')).toBeVisible();
});

test('every page has a canonical URL and structured data that parses', async ({ page }) => {
  for (const p of ['/', '/reference/', '/perspectives/', '/topics/', '/learn/', '/evidence/', `/evidence/${SNAP.evidence[0]!.evidence_id}/`, ...CONCEPT_PAGES.slice(0, 3)]) {
    await page.goto(p);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', new RegExp(`${p.replace(/\//g, '\\/')}$`));
    for (const json of await page.locator('script[type="application/ld+json"]').allTextContents()) expect(() => JSON.parse(json)).not.toThrow();
  }
});

test('topic and article pages carry breadcrumbs; Article data only for approved versions', async ({ page }) => {
  const lds = async () => (await page.locator('script[type="application/ld+json"]').allTextContents()).map((j) => JSON.parse(j) as { '@type': string; itemListElement?: { name: string }[] });
  const topic = SNAP.topics[0]!;
  await page.goto(`/topics/${topic.topic_id}/`);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', new RegExp(`/topics/${topic.topic_id}/$`));
  await expect(page.getByRole('navigation', { name: 'パンくずリスト' }).getByRole('link', { name: 'テーマ' })).toBeVisible();
  expect((await lds()).find((x) => x['@type'] === 'BreadcrumbList')!.itemListElement!.map((x) => x.name).slice(0, 2)).toEqual(['ホーム', 'テーマ']);
  const article = SNAP.articles[0];
  test.skip(!article, 'no articles in this preview snapshot');
  await page.goto(`/learn/${article!.slug}/`);
  await expect(page.getByRole('navigation', { name: 'パンくずリスト' }).getByRole('link', { name: '読みもの' })).toBeVisible();
  const ld = await lds();
  expect(ld.find((x) => x['@type'] === 'BreadcrumbList')!.itemListElement).toHaveLength(3);
  expect(ld.some((x) => x['@type'] === 'Article')).toBe(article!.human_approved);
});

test('a research page carries breadcrumb structured data ending in its title', async ({ page }) => {
  const id = SNAP.evidence[0]!.evidence_id;
  await page.goto(`/evidence/${id}/`);
  const ld = (await page.locator('script[type="application/ld+json"]').allTextContents()).map((j) => JSON.parse(j) as { '@type': string; itemListElement?: { name: string }[] });
  const crumbs = ld.find((x) => x['@type'] === 'BreadcrumbList')!.itemListElement!.map((x) => x.name);
  expect(crumbs.slice(0, 2)).toEqual(['ホーム', '最新研究']);
  expect(crumbs[2]).toBe((await page.getByRole('heading', { level: 1 }).textContent())!.trim());
});

test('a draft concept page states it is unreviewed and keeps criteria tables keyboard-scrollable', async ({ page }) => {
  test.skip(CONCEPT_PAGES.length === 0, 'no concept drafts in this preview snapshot');
  await page.goto(CONCEPT_PAGES[0]!);
  const draft = !(SNAP.concepts ?? [])[0]!.human_approved;
  if (draft) await expect(page.getByRole('note').filter({ hasText: '人の監修を受けていません' })).toBeVisible();
  const region = page.locator('.table-scroll').first();
  if (await region.count()) {
    await region.focus();
    await expect(region).toBeFocused();
  }
  await page.getByRole('navigation', { name: /の内容$/ }).getByRole('link', { name: '原典' }).click();
  await expect(page).toHaveURL(/#sources$/);
});

// UI-08・UI-09・UI-07（2026-12-02）：テーマから公開の目録へ戻れること、領域の数が目録と一致すること、基準の用途を区別すること
test('topics lead to the Reference catalog, the home counts the domains it lists, and criteria show their use', async ({ page }) => {
  await page.goto('/topics/frailty/');
  // テーマのページは種類ごとの節（横断検索と同じ種類名）。冒頭の「このテーマにあるもの」から各節へ移れる
  const ref = page.getByRole('region', { name: '基本概念・基準' });
  const frailtyPages = CONCEPT_PAGES.filter((path) => path.startsWith('/reference/frailty/'));
  if (frailtyPages.length) {
    for (const path of frailtyPages) await expect(ref.locator(`a[href="${path}"]`)).toBeVisible();
  } else {
    await expect(ref.getByRole('link', { name: 'フレイルの目次' })).toHaveAttribute('href', '/reference/#frailty');
    await expect(ref).toContainText('本文は監修中');
  }
  const contents = page.getByRole('navigation', { name: 'このテーマにあるもの' });
  await expect(contents.getByRole('link', { name: /^基本概念・基準/ })).toHaveAttribute('href', '#reference');
  // トップ：テーマの索引のリンクはテーマのページだけ。基準の領域は題の下の「基本概念・基準を引く」から、目次の該当箇所か領域のページへ。数の主張はしない
  await page.goto('/');
  const index = page.getByRole('region', { name: 'テーマから探す' });
  await expect(index.getByRole('link', { name: 'フレイルと生活機能' })).toHaveAttribute('href', '/topics/frailty/');
  for (const href of await index.getByRole('link').evaluateAll((els) => els.map((e) => e.getAttribute('href')))) expect(href).toMatch(/^\/topics\/([a-z-]+\/)?$/);
  for (const href of await page.getByRole('navigation', { name: /^基本概念・基準を引く/ }).getByRole('link').evaluateAll((els) => els.map((e) => e.getAttribute('href')))) expect(href).toMatch(/^\/reference\/(#[a-z-]+|[a-z-]+\/)$/);
  await expect(index.locator('.home-topics__lead')).not.toContainText('領域');
  await page.goto('/reference/');
  const row = (title: string) => page.locator('.ref-cluster__pages li').filter({ has: page.getByText(title, { exact: true }) }).locator('.ref-cluster__type');
  await expect(row('嚥下調整食分類2021（学会分類2021）')).toHaveText('食形態分類');
  await expect(row('AGS Beers 基準 2023')).toHaveText('処方適正化基準');
  await expect(row('AWGS 2025診断基準')).toHaveText('診断基準');
});

// 2026-12-05：公開データの利用条件は CC BY 4.0（本人決定）。公開版にも /data/ があり、版と利用条件を添え、理念と編集方針のページで案内する
test('the public data carries its version and license, and the about page explains it', async ({ page, request }) => {
  const res = await request.get('/data/index.json');
  expect(res.ok()).toBe(true);
  const meta = (await res.json()).meta;
  // e2e は試作版のビルド。公開版の channel・範囲は漏えい検査（scripts/verify-public-build.ts）が確かめる
  expect(meta).toMatchObject({ license: { id: 'CC-BY-4.0' }, attribution: '老年医学マガジン編集部' });
  expect(meta.content_hash).toMatch(/^[0-9a-f]{64}$/);
  await page.goto('/about/');
  const data = page.locator('#data');
  await expect(data.getByRole('link', { name: /CC BY 4\.0/ })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/deed.ja');
  await expect(data.getByRole('link', { name: /evidence\.csv/ })).toHaveAttribute('href', '/data/evidence.csv');
  await expect(page.getByRole('navigation', { name: 'このページの目次' }).getByRole('link', { name: '公開データ' })).toHaveAttribute('href', '#data');
});

// 2026-12-02：誤りのご指摘はサイト内のフォーム（Netlify のフォーム機能）。運営者は編集部名
// 2026-12-08 再評価 REV-02：画面は data/site/organization.json の受付状態と一致させる。準備中は送信できる外観を出さない
const ORG = JSON.parse(readFileSync(new URL('../../data/site/organization.json', import.meta.url), 'utf8')) as { corrections: { form_status?: string } };
test('the corrections page matches the form status: no form while preparing', async ({ page }) => {
  test.skip(ORG.corrections.form_status === 'accepting');
  await page.goto('/about/');
  await expect(page.locator('#operator')).toContainText('老年医学マガジン編集部');
  await expect(page.locator('#corrections')).toContainText('受付フォームは、準備中です。');
  await page.locator('#operator').getByRole('link', { name: '受付フォーム（準備中）' }).click();
  await expect(page).toHaveURL(/\/corrections\/$/);
  await expect(page.getByText('フォームでの受付は、準備中です。')).toBeVisible();
  await expect(page.locator('form')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '送信する' })).toHaveCount(0);
  await expect(page.getByRole('contentinfo').getByRole('link', { name: '誤りのご指摘' })).toHaveAttribute('href', '/corrections/');
  await page.goto('/corrections/thanks/');
  await expect(page.getByRole('heading', { level: 1, name: 'フォームでの受付は、準備中です' })).toBeVisible();
  await expect(page.getByText('受け付けました')).toHaveCount(0);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
});

test('readers can report an error through the site form, reached from the about page and the footer', async ({ page }) => {
  test.skip(ORG.corrections.form_status !== 'accepting');
  await page.goto('/about/');
  await expect(page.locator('#operator')).toContainText('老年医学マガジン編集部');
  await page.locator('#operator').getByRole('link', { name: '受付フォーム', exact: true }).click();
  await expect(page).toHaveURL(/\/corrections\/$/);
  const form = page.locator('form[name="corrections"]');
  await expect(form).toHaveAttribute('data-netlify', 'true');
  await expect(form).toHaveAttribute('method', /post/i);
  await expect(form).toHaveAttribute('action', '/corrections/thanks/');
  await expect(form.locator('input[name="form-name"]')).toHaveValue('corrections');
  await expect(page.getByLabel('どこが、どのように誤っているか（必須）')).toHaveAttribute('required', '');
  await expect(page.getByText('患者さんを特定できる情報')).toBeVisible();
  await expect(page.getByRole('contentinfo').getByRole('link', { name: '誤りのご指摘' })).toHaveAttribute('href', '/corrections/');
  await page.goto('/corrections/thanks/');
  await expect(page.getByRole('heading', { level: 1, name: 'ご指摘を受け付けました' })).toBeVisible();
});

// 月号（ADR-0017）：試作版では準備中の号のページも作り、未公開と明示する。収録がなければコーナーごとに「まだありません」
test('issues: the December 2026 issue follows its committed state (preparation label, empty corners)', async ({ page }) => {
  // 試作版では準備中の号もフッターからたどれる（監修前の号を確かめる入口。公開版は公開済みの号があるときだけ）
  await page.goto('/');
  await page.getByRole('contentinfo').getByRole('link', { name: '月号（目次）' }).click();
  await expect(page).toHaveURL(/\/issues\/$/);
  await expect(page.locator('.issues-preparing')).toContainText('2026年12月号');
  await page.goto('/issues/2026-12/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('2026年12月号');
  // 期待値は data/issues/2026-12.json から作る（収録や公開の状態が変わっても試験を書き換えない）
  const dec = loadIssues('data/issues').find((i) => i.issue_id === '2026-12')!;
  if (dec.status === 'in_preparation') await expect(page.locator('.issue-meta__prep')).toHaveText('準備中（未公開。試作版でだけ表示）');
  else await expect(page.locator('.issue-meta__prep')).toHaveCount(0);
  await expect(page.locator('.issue-empty')).toHaveCount(CORNERS.filter((c) => dec.corners[c].length === 0).length);
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(r.violations.map((v) => v.id)).toEqual([]);
});
