import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

// 次に進む道（公開は保留。確認用のビルドだけ）。公開版に漏れないことと、全ページのリンク・往復・計算後の道を確かめる
const build = process.env['QUALITY_BUILD'] ?? 'public';
const HUB = '/reference/scales-and-criteria/';
test.skip(build === 'specimen');

if (build === 'public') test('the reader paths stay out of the public build', async ({ page }) => {
  for (const path of ['/', '/articles/', '/articles/hypoactive-delirium/', '/reference/', '/reference/dementia/', '/tools/', '/tools/j-chs-2020/', '/tools/awgs-2025/', '/topics/frailty/', '/search/', '/404.html']) {
    expect(await (await page.request.get(path)).text(), path).not.toMatch(/onward|次に確かめること|結果を読むために/);
  }
  expect(await (await page.request.get('/search/index.json')).text()).not.toContain('/tools/');
});

if (build === 'held') {
  test('every internal link and fragment resolves, and no reading is a dead end or out of reach', () => {
    const root = 'dist-revision-preview';
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.html'));
    const urlOf = (f: string) => `/${f.replace(/(^|\/)index\.html$/, '$1')}`;
    const html = new Map(files.map((f) => [urlOf(f), readFileSync(`${root}/${f}`, 'utf8')]));
    const ids = new Map([...html].map(([u, h]) => [u, new Set([...h.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]!))]));
    const hrefs = (h: string) => [...h.matchAll(/<a\s[^>]*?href="([^"]+)"/g)].map((m) => m[1]!.replaceAll('&amp;', '&'));
    const main = new Map([...html].map(([u, h]) => [u, hrefs(h.slice(h.indexOf('<main'), h.indexOf('</main>')))]));
    const bad: string[] = [];
    for (const [u, h] of html) for (const href of hrefs(h)) {
      if (!/^[/#]/.test(href)) continue;
      const [path = '', hash] = href.split('#');
      const target = path.split('?')[0] || u;
      if (ids.has(target) ? hash && !ids.get(target)!.has(hash) : !existsSync(root + target)) bad.push(`${u} → ${href}`);
    }
    expect(bad).toEqual([]);
    const depth = new Map([['/', 0]]);
    for (const u of depth.keys()) for (const href of main.get(u) ?? []) {
      const v = href.split(/[?#]/)[0]!;
      if (html.has(v) && !depth.has(v)) depth.set(v, depth.get(u)! + 1);
    }
    const reading = [...html.keys()].filter((u) => /^\/(articles|reference|tools)\//.test(u));
    expect(reading.length).toBeGreaterThan(100);
    for (const u of reading) {
      expect(depth.get(u) ?? 99, u).toBeLessThanOrEqual(2);
      expect([...main].filter(([from, links]) => from !== u && links.some((l) => l.split(/[?#]/)[0] === u)).length, u).toBeGreaterThanOrEqual(u.startsWith('/tools/') ? 1 : 2); // ツールは、全ページのヘッダーから開く一覧が入口
      expect(html.get(u), u).toMatch(/class="onward[^"]* no-print"/);
      // 入力や患者の情報を URL に載せる道はない
      expect(main.get(u)!.filter((l) => l.startsWith('/') && l.includes('?')), u).toEqual([]);
    }
  });

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });
    const follow = async (page: Page, name: RegExp | string, url: string) => {
      await page.locator('main .onward').getByRole('link', { name }).first().click();
      await expect(page).toHaveURL((u) => u.pathname + u.hash === url);
    };
    test('each area of the scale index and the reference index ends with one reading', async ({ page }) => {
      for (const [path, areas] of [[HUB, '.scales__group'], ['/reference/', '.ref-cluster']] as const) {
        await page.goto(path);
        const n = await page.locator(areas).count();
        expect(n).toBeGreaterThanOrEqual(4);
        for (let i = 0; i < n; i++) {
          const area = page.locator(areas).nth(i);
          await expect(area.locator('.onward__list a')).toHaveCount(1);
          await expect(area.locator('.onward__list a')).toHaveAttribute('href', /^\/articles\/[^/#]+\/$/);
          await expect(area.locator(':scope > :last-child .onward')).toHaveCount(1);
        }
      }
    });
    test('reading → criteria → tool → reading → scale index → reading', async ({ page }) => {
      await page.goto('/articles/prefrailty-over-time/');
      await follow(page, '5項目の測り方をそろえる', '/reference/frailty/j-chs-2020/');
      await page.goto('/reference/frailty/j-chs-2020/');
      await page.locator('main').getByRole('link', { name: /計算ツールで判定する/ }).first().click();
      await expect(page).toHaveURL(/\/tools\/j-chs-2020\/$/);
      await follow(page, 'プレフレイルの判定を続けて見るときの注意点', '/articles/prefrailty-over-time/');
      await page.goto('/articles/prefrailty-over-time/');
      await follow(page, 'J-CHSの要点に戻る', `${HUB}#j-chs`);
      await expect(page.locator('#j-chs')).toBeInViewport();
      await page.goto(HUB);
      await follow(page, 'フレイルの解説', '/articles/#frailty');
      await expect(page.locator('#frailty')).toBeInViewport();
      await page.goto('/articles/');
      await follow(page, 'J-CHS 2020で判定する', '/tools/j-chs-2020/');
    });
  });

  test('J-CHS: the way on sits right under the result, is the same for any result, and carries nothing', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const requests: string[] = [];
    await page.goto('/tools/j-chs-2020/');
    page.on('request', (r) => requests.push(`${r.url()} ${r.postData() ?? ''}`));
    const links = () => page.locator('.ctool__result .onward a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    const before = await links();
    expect(before).toEqual(['/reference/frailty/j-chs-2020/#edge-cases', '#sources', '/articles/prefrailty-over-time/', `${HUB}#j-chs`]);
    const items = page.locator('[data-item]');
    const pick = async (n: number, label: string) => items.nth(n).getByRole('radio', { name: label, exact: true }).click();
    for (let i = 0; i < 5; i++) await pick(i, '該当');
    await expect(page.locator('[data-out="verdict"]')).toHaveText('フレイル');
    for (let i = 1; i < 5; i++) await pick(i, '非該当');
    await expect(page.locator('[data-out="verdict"]')).toHaveText('プレフレイル');
    await pick(0, '非該当');
    await expect(page.locator('[data-out="verdict"]')).toHaveText('ロバスト（健常）');
    expect(await links()).toEqual(before);
    expect(requests).toEqual([]);
    expect(new URL(page.url()).search).toBe('');
    // 下端の帯に隠れず、行ごとに押せる高さがある
    const last = page.locator('.ctool__result .onward a').last();
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport({ ratio: 1 });
    await last.click();
    expect(page.url()).toMatch(new RegExp(`${HUB}#j-chs$`));
  });

  test('AWGS: recalculation still follows the inputs, and the way on stays the same', async ({ page }) => {
    await page.goto('/tools/awgs-2025/');
    const links = () => page.locator('.ttool__result .onward a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    const before = await links();
    expect(before).toEqual(['/reference/sarcopenia/awgs-2025/#edge-cases', '#sources', '/reference/physical-function/grip-strength/', `${HUB}#awgs`]);
    await page.fill('#tt-age', '82');
    await page.locator('label:has(input[value="female"])').click();
    await page.fill('#tt-grip', '17');
    await expect(page.locator('[data-out="grip-state"]')).toHaveText('該当');
    await page.fill('#tt-grip', '18');
    await expect(page.locator('[data-out="grip-state"]')).toHaveText('非該当');
    expect(await links()).toEqual(before);
    expect(new URL(page.url()).search).toBe('');
    await page.getByRole('button', { name: '入力を消す' }).click();
    await expect(page.locator('[data-out="grip-state"]')).toHaveText('未評価');
  });

  test('search: each abbreviation finds its article and the index, and an empty result still has a way on', async ({ page }) => {
    await page.goto('/search/');
    await expect(page.locator('.onward').getByRole('link', { name: '尺度・基準の一覧' })).toBeVisible();
    for (const [q, path] of [['CFS', '/reference/frailty/clinical-frailty-scale/'], ['J-CHS', '/reference/frailty/j-chs-2020/'], ['Fried', '/reference/frailty/fried-phenotype/'], ['KCL', '/reference/frailty/kihon-checklist/'], ['MNA-SF', '/reference/malnutrition/mna-sf/'], ['GLIM', '/reference/malnutrition/glim/'], ['AWGS', '/reference/sarcopenia/awgs-2025/'], ['EWGSOP2', '/reference/sarcopenia/ewgsop2/'], ['Barthel', '/reference/cga/barthel-index/'], ['計算 フレイル', '/tools/j-chs-2020/']]) {
      await page.goto(`/search/?q=${encodeURIComponent(q!)}`);
      await expect(page.locator(`#s-results a[href="${path}"]`), q).toBeVisible();
      if (!q!.includes(' ')) await expect(page.locator(`#s-results a[href="${HUB}"]`), q).toBeVisible();
    }
    await page.goto('/search/?q=zzzz');
    await expect(page.locator('#s-status')).toContainText('該当するものはありません');
    await expect(page.locator('.onward a')).toHaveCount(4);
  });

  const SAMPLE = ['/', '/articles/', '/articles/hypoactive-delirium/', '/reference/', '/reference/physical-function/', '/reference/frailty/clinical-frailty-scale/', '/reference/frailty/frailty-index/', '/tools/', '/tools/j-chs-2020/', '/tools/awgs-2025/', '/topics/frailty/', '/search/', '/perspectives/', '/404.html'];
  for (const scheme of ['light', 'dark'] as const) {
    for (const path of SAMPLE) test(`${path} fits 320–1440px and enlarged text, room to press, WCAG (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(path);
      const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      for (const width of [320, 390, 768, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await overflow(), `${width}px`).toBeLessThanOrEqual(0);
        const small = await page.locator('.onward a').evaluateAll((as) => as.filter((a) => a.getBoundingClientRect().height < 44).map((a) => a.textContent));
        expect(small, `${width}px`).toEqual([]);
      }
      await page.setViewportSize({ width: 390, height: 844 });
      const axe = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(axe.violations.map((v) => `${v.id} ${v.nodes[0]?.target}`)).toEqual([]);
      const first = page.locator('.onward a').first();
      await first.focus();
      await expect(first).toBeFocused();
      expect(await first.evaluate((a) => getComputedStyle(a).outlineStyle)).not.toBe('none');
      await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
      await page.setViewportSize({ width: 320, height: 844 });
      expect(await overflow(), 'text 200%').toBeLessThanOrEqual(0);
      await page.emulateMedia({ media: 'print' });
      for (const nav of await page.locator('.onward').all()) await expect(nav).toBeHidden();
    });
  }
}
