import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { loadEditorialPublication } from '../../pipeline/editorial-publication';
import { loadEditorialRevisions } from '../../pipeline/editorial-revision';
import { ruleFromThresholds } from '../../pipeline/tools/threshold';

const specimen = process.env['QUALITY_BUILD'] === 'specimen';
const editorial = specimen ? [] : loadEditorialPublication().pages;
const pages = ['/', '/search/', '/reference/', '/perspectives/', '/evidence/', '/learn/', '/topics/', '/topics/cga/', '/privacy/', '/terms/', ...(specimen ? [
  '/search/?q=%E8%A1%A8%E7%A4%BA',
  '/evidence/SPECIMEN-001/', '/learn/layout-reading/',
  '/reference/specimen/', '/reference/specimen/criteria-2/', '/reference/specimen/criteria-1/', '/reference/specimen/comparison/', '/perspectives/specimen-review/',
] : [])];
for (const width of [320, 390, 720, 1440]) {
  test(`${width}px: reflow, focus, and WCAG rules (${specimen ? 'synthetic' : 'public empty'})`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
    for (const p of pages) {
      await page.goto(p);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), p).toBeLessThanOrEqual(0);
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(r.violations.map((v) => `${p}: ${v.id} ${v.nodes[0]?.target}`)).toEqual([]);
    }
    await page.goto('/');
    await page.keyboard.press('Tab');
    await expect(page.locator(':focus')).toHaveText('本文へ移動');
    await page.keyboard.press('Enter');
    await expect(page.locator('main')).toBeFocused();
  });
}

// 2026-12-08 再評価 REV-06：主要ナビの名前は語の途中で折り返さない（320px で「最新研／究」「読みも／の」になっていた）。
// 入りきらないとき（文字の拡大など）は項目ごとに次の行へ送り、横にはみ出さず、押せる大きさと「見た目の順＝Tab の順」を保つ。
// AUD-03：ヘッダーの入口は公開版と同じにし、試作版だけの入口（編集・レビューなど）は試作の帯に置く。模式画面でも公開後のヘッダーを確かめられる
for (const width of [320, 352, 360, 390]) {
  for (const zoom of [false, true]) {
    test(`${width}px${zoom ? ', text 200%' : ''}: main navigation labels never break inside a word (${specimen ? 'synthetic' : 'public empty'})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      // six：承認済みの論説が加わって1項目増えたときの並び（いまの公開データにはないため、トップで項目を1つ足して確かめる）。
      // 2026-12-18：公開版は「ツール」を加えて6項目。論説が加わると7項目になり、1行4項目の2段（nav--wrap は7項目以上で付く）
      const cases: [string, boolean][] = [['/', false], ['/', true], ['/evidence/', false], ...(specimen ? [['/evidence/SPECIMEN-001/', false] as [string, boolean]] : [])];
      for (const [p, six] of cases) {
        await page.goto(p); await page.evaluate(() => document.fonts.ready);
        if (zoom) await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
        if (six) await page.evaluate(() => {
          const ul = document.querySelector('nav[aria-label="主要"] ul')!;
          const li = ul.children[1]!.cloneNode(true) as HTMLElement;
          li.querySelector('a')!.setAttribute('href', '/perspectives/'); li.querySelector('a')!.setAttribute('aria-label', '論説');
          for (const x of li.querySelectorAll('.nav__label, .nav__short')) x.textContent = '論説';
          ul.insertBefore(li, ul.children[2]!); if (ul.children.length > 6) ul.classList.add('nav--wrap');
        });
        const r = await page.evaluate(() => {
          const vw = document.documentElement.clientWidth;
          const items = [...document.querySelectorAll<HTMLElement>('nav[aria-label="主要"] a')].map((a) => {
            // 表示中の名前（狭い画面では短い名前）。名前はフレックスの項目（ブロック）になるため、文字の範囲の矩形から行の数を数える
            const label = [...a.querySelectorAll<HTMLElement>('span')].find((x) => getComputedStyle(x).display !== 'none' && x.getClientRects().length) ?? a;
            const range = document.createRange(); range.selectNodeContents(label);
            const lines = new Set([...range.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top))).size;
            const b = a.getBoundingClientRect();
            // 文字がリンクの枠からはみ出していないか（折り返さない設定のまま枠が狭いと、隣の項目に重なる）
            const t = range.getBoundingClientRect();
            return { text: label.textContent!.trim(), lines, spill: t.left < b.left - 0.5 || t.right > b.right + 0.5, h: b.height, left: b.left, right: b.right, top: b.top };
          });
          return { vw, items, previewLinks: [...document.querySelectorAll('nav[aria-label="試作版だけの入口"] a')].map((a) => a.textContent!.trim()) };
        });
        const at = `${p}${six ? ' (6 items)' : ''} at ${width}px${zoom ? ' (text 200%)' : ''}`;
        expect(r.items.length, at).toBeGreaterThanOrEqual(six ? 6 : 5);
        expect(r.items.filter((i) => i.lines !== 1).map((i) => i.text), `${at}: labels broken inside a word`).toEqual([]);
        expect(r.items.filter((i) => i.spill || i.right > r.vw + 0.5 || i.h < 43.5).map((i) => `${i.text} spill=${i.spill} right=${i.right} h=${i.h}`), at).toEqual([]);
        // 見た目の順（行ごとに左から右）が DOM の順（Tab・読み上げの順）と同じ
        r.items.forEach((i, k) => { if (k) { const prev = r.items[k - 1]!; expect(i.top > prev.top + 1 || (Math.abs(i.top - prev.top) <= 1 && i.left >= prev.right - 0.5), `${at}: ${prev.text} → ${i.text}`).toBe(true); } });
        // 6項目までは、拡大しなければ1段に収まる（ヘッダーを2段にしない）
        if (!zoom && r.items.length <= 6) expect(new Set(r.items.map((i) => Math.round(i.top))).size, `${at}: one row`).toBe(1);
        // 7項目以上は、拡大しなければ4項目ずつの2段
        if (!zoom && r.items.length >= 7) expect(new Set(r.items.map((i) => Math.round(i.top))).size, `${at}: two rows`).toBe(2);
        expect(r.items.map((i) => i.text), at).not.toContain('編集・レビュー');
        expect(r.previewLinks, at).toEqual(specimen ? expect.arrayContaining(['編集・レビュー']) : []);
      }
    });
  }
}

// 2026-12-08 再評価 REV-01：基本概念の本文が1件も公開されていないあいだは、入口の近くにそのことを一文で示す（入口ごとに長い札は付けない）
test('home concept links say plainly when no text is published yet', async ({ page }) => {
  test.skip(specimen || editorial.length > 0);
  await page.goto('/');
  const concepts = page.getByRole('navigation', { name: /^基本概念・基準を引く/ });
  await expect(concepts.getByText('本文は準備中です。いまは各領域の目次をご覧いただけます。')).toBeVisible();
  await expect(concepts.getByText('本文は準備中', { exact: true })).toHaveCount(0);
});

// P0（2026-12-03）：スマートフォンでヒーローが高くなりすぎない。題・説明・入口のあとに、次の節の見出しが最初の画面に入る
for (const width of [320, 390]) {
  test(`${width}px: the hero stays short and the next section starts on the first screen (${specimen ? 'synthetic' : 'public empty'})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    // 読者別の入口（2026-12-11）の分を除いて、題と説明の高さは従来どおり。入口は札にせず低く並べる
    // 2026-12-17：ツールの節があるときは行き先が三つ（狭い画面では縦に積むので、その1行分だけ高くなってよい）
    const hero = await page.locator('.hero').boundingBox();
    const audience = await page.locator('.audience').boundingBox();
    const routes = await page.locator('.audience__route').count();
    expect(audience!.height, 'audience entries').toBeLessThanOrEqual(routes > 2 ? 210 : 160);
    expect(hero!.height - audience!.height).toBeLessThanOrEqual(400);
    const next = await page.locator('main h2').first().boundingBox();
    expect(next!.y + next!.height, 'first section heading').toBeLessThanOrEqual(844);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('ひらかれた老年医学へ。');
  });
}

// 文字の拡大（ブラウザの文字サイズ200%相当）でも横にはみ出さず、題と入口が読める。
// 幅は 320・360・390px（2026-12-06：表示見本の版で、基本概念・基準の目次の行が 320px で約50px・360px で約10px、
// トップの研究の行が 320px で約5px はみ出していた。390px だけでは見逃した）
for (const width of [320, 360, 390]) {
  test(`${width}px, text enlarged to 200%: home, search and reference stay readable without horizontal scroll (${specimen ? 'synthetic' : 'public empty'})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    for (const p of ['/', '/search/', '/reference/']) {
      await page.goto(p);
      await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
      const r = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        // はみ出した要素を失敗の説明に出す（最も外側の数件。祖先で切り取られる挿絵などは除く）
        const clipped = (e: Element) => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).overflowX !== 'visible') return true; return false; };
        const over = [...document.querySelectorAll('main *')].filter((e) => e.getClientRects().length && e.getBoundingClientRect().right > vw + 0.5 && !clipped(e))
          .filter((e, _, all) => !all.includes(e.parentElement!)).slice(0, 3)
          .map((e) => `${e.tagName.toLowerCase()}${e.className && typeof e.className === 'string' ? `.${e.className.trim().split(/\s+/).join('.')}` : ''}`);
        return { overflow: document.documentElement.scrollWidth - innerWidth, over };
      });
      expect(r.overflow, `${p} at ${width}px: ${r.over.join(', ')}`).toBeLessThanOrEqual(0);
    }
  });
}

// トップの「基本概念・基準を引く」（2026-12-12 再設計。以前の「名前は一行」の方針は、整列・読みやすさ・増やせることを優先して改めた）：
// 札は格子に並べる。列の幅・行の上端と高さ・図像と名前と基準の名前の位置がそろい、最後の行も伸びない。並びは文書の順のまま（見た目・キーボード・読み上げで同じ）。
// 名前は省略・切り捨てをせず、小さくしすぎない（名前 16px・基準の名前 13px 以上）。長い名前は欄の中で折り返してよいが、欄からも画面からもはみ出さない。
// 目次を準備中の領域はリンクにせず、名前だけを札より小さな補助の字で続けて並べる（2026-12-17。以前は札の列と同じ位置に1行1領域）。
// 幅は 320〜1440px を 4px ごとに見る（列の数が変わる境目を見逃さない）。列の数の決定（PC 4列・中間 3列・タブレット 2列・スマートフォン 2列・360px 以下 1列）もここで固定する。
// 2026-12-18 Phase 2：スマートフォン（48rem 未満）は札を詰めて2列にする。札の中は図像と名前を1行目にそろえ、基準の名前は図像の下から欄の幅いっぱいに置く
// （図像の横の狭い幅で3行に折り返さない）。2列のあいだ（368px 以上）は名前を 15px にする（ポリファーマシーが欄の中で切れずに入る大きさ）
test('home concept grid keeps equal columns, aligned rows and starts, document order, and full names', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const inspect = () => page.locator('.home-concepts').evaluate((section) => {
    const list = section.querySelector('.home-concepts__list')!;
    const lr = list.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const px = (n: number) => Math.round(n);
    // スマートフォンの札（基準の名前を図像の下に置く）と、名前を 15px にする幅（2列のあいだ）
    const compact = vw < 768;
    const minName = compact && vw >= 368 ? 15 : 16;
    const items = [...list.children].map((li, i) => {
      const name = li.querySelector('.home-concepts__name') as HTMLElement;
      const labels = li.querySelector('.home-concepts__labels') as HTMLElement | null;
      const glyph = li.querySelector('svg.glyph')!;
      const b = li.getBoundingClientRect(); const n = name.getBoundingClientRect(); const g = glyph.getBoundingClientRect();
      const cut = (e: HTMLElement) => e.scrollWidth > e.clientWidth + 1 || getComputedStyle(e).textOverflow === 'ellipsis' || getComputedStyle(e).webkitLineClamp !== 'none';
      return {
        i, name: name.textContent ?? '', top: px(b.top), left: px(b.left), right: b.right, width: px(b.width), height: px(b.height),
        glyphX: px(g.left - b.left), nameX: px(n.left - b.left), nameY: px(n.top - b.top),
        labelsX: labels ? px(labels.getBoundingClientRect().left - b.left) : null,
        cut: cut(name) || (labels ? cut(labels) : false),
        small: parseFloat(getComputedStyle(name).fontSize) < minName * parseFloat(getComputedStyle(document.documentElement).fontSize) / 16
          || (labels ? parseFloat(getComputedStyle(labels).fontSize) < 13 : false),
      };
    });
    const visual = [...items].sort((a, b) => a.top - b.top || a.left - b.left).map((x) => x.i);
    const columns = [...new Set(items.map((x) => x.left))].sort((a, b) => a - b);
    const rows = new Map<number, typeof items>();
    for (const x of items) rows.set(x.top, [...(rows.get(x.top) ?? []), x]);
    const spread = (a: number[]) => Math.max(...a) - Math.min(...a);
    // 目次を準備中の領域（2026-12-17）：札の格子には並べず、札の名前より小さな補助の字で続けて並べる（引ける札より目立たせない）
    const nameSize = parseFloat(getComputedStyle(section.querySelector('.home-concepts__name')!).fontSize);
    const planned = [...section.querySelectorAll('.home-concepts__planned-list > li')].map((li) => parseFloat(getComputedStyle(li).fontSize));
    const badges = [...document.querySelectorAll('.anatomy__badge')].map((e) => e.getBoundingClientRect().right);
    return {
      columns: columns.length,
      unequalWidths: spread(items.map((x) => x.width)) > 1,
      raggedRows: [...rows.values()].some((r) => spread(r.map((x) => x.height)) > 1),
      unalignedStarts: spread(items.map((x) => x.glyphX)) > 1 || spread(items.map((x) => x.nameX)) > 1 || spread(items.map((x) => x.nameY)) > 1
        || items.some((x) => x.labelsX !== null && Math.abs(x.labelsX - (compact ? x.glyphX : x.nameX)) > 1),
      outOfOrder: visual.some((v, k) => v !== k),
      overflow: items.filter((x) => x.right > lr.right + 0.5 || x.left < lr.left - 0.5).map((x) => x.name),
      cut: items.filter((x) => x.cut).map((x) => x.name),
      small: items.filter((x) => x.small).map((x) => x.name),
      plannedProminent: planned.filter((x) => x >= nameSize).length,
      plannedLinks: section.querySelectorAll('.home-concepts__planned a').length,
      badgeOverflow: badges.some((r) => r > vw + 0.5),
    };
  });
  const ok = { unequalWidths: false, raggedRows: false, unalignedStarts: false, outOfOrder: false, overflow: [], cut: [], small: [], plannedProminent: 0, plannedLinks: 0, badgeOverflow: false };
  for (let width = 320; width <= 1440; width += 4) {
    await page.setViewportSize({ width, height: 844 });
    const { columns, ...r } = await inspect();
    expect(r, `${width}px`).toEqual(ok);
    if ([360, 376, 392, 432, 768, 1024, 1440].includes(width)) expect(columns, `columns at ${width}px`).toBe({ 360: 1, 376: 2, 392: 2, 432: 2, 768: 2, 1024: 3, 1440: 4 }[width]);
  }
  // 文字を200%に拡大：列が減るだけで、整列・順・はみ出さないことは同じ
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  for (const width of [320, 360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    const { columns: _columns, ...r } = await inspect();
    expect(r, `${width}px, text 200%`).toEqual(ok);
  }
});

// 下線つきの文字リンクは UI に使わない（2026-12-06 本人決定。docs/design/direction.md §5 の6「リンクの見せ方」）。
// 下線が残ってよいのは本文の文中のリンク（.prose・.text-links・.page-head__lead・.note の中）だけ。挿絵リンク・矢印の印はそこでも下線なし。
// 下線を外したまま目印のないリンク（色だけの文字）も失敗にする：挿絵リンク・矢印の印・見出し・ナビ・パンくず・原典の番号（.cite）のどれかか、
// 題の一覧のように「題が行を占める」リンク。題のリンクと同じ行に地の文を置くときは、大きさか書体を変える（色だけで見分けさせない。WCAG 1.4.1）。
// 太さは目印に数えない（2026-12-12 タイポグラフィの改善）：中字（500）は游ゴシック UI・明朝・標準の Android など中字の字形がない環境では
// 普通の太さで描かれ、擬似ボールドも止めているため。direction.md §3「文字の太さ」・§5 の6
test(`links are glyph links, arrows or title lines, and underlined only in running text (${specimen ? 'synthetic' : 'public empty'})`, async ({ page }) => {
  const problems: string[] = []; // 全ページ分を集めてから判定する（最初の1ページで止めない）
  for (const p of [...pages, '/about/', '/corrections/', '/methods/', '/issues/', ...(specimen ? ['/issues/2026-11/'] : [])]) {
    await page.goto(p);
    // 検索結果は読み込み後に JS が描く。結果（または該当なし）が出てから調べる
    if (p.includes('?q=')) await page.waitForFunction(() => /「/.test(document.getElementById('s-status')?.textContent ?? ''));
    const bad = await page.evaluate(() => {
      const runningText = '.prose, .text-links, .page-head__lead, .note';
      const underlined = (el: Element) => getComputedStyle(el).textDecorationLine.includes('underline');
      const label = (a: Element) => `${(a.textContent ?? '').trim().slice(0, 24)} (${a.parentElement?.className || a.parentElement?.tagName})`;
      const links = [...document.querySelectorAll('a[href]')].filter((a) => a.getClientRects().length > 0);
      const stray = links
        .filter((a) => underlined(a) || [...a.querySelectorAll('*')].some(underlined))
        .filter((a) => !a.closest(runningText) || a.matches('.glyph-link, .arrow-link'))
        .map((a) => `下線：${label(a)}`);
      const unmarked = links
        .filter((a) => (a.textContent ?? '').trim() !== '' && !a.closest(runningText))
        .filter((a) => !a.matches('.glyph-link, .arrow-link, .button, .section-head__more, .cite, .ftable__cite, .skip-link, .masthead'))
        .filter((a) => !a.closest('h1, h2, h3, h4, nav, .crumbs'))
        // 図像を添えたリンク（.glyph-link と同じ「図像＋名前」。記事の小見出しラベルのテーマなど）
        .filter((a) => ![...a.querySelectorAll('svg.glyph')].some((g) => g.getClientRects().length > 0))
        .filter((a) => {
          // リンクを含む行のまとまり（インラインでない最初の祖先）で、リンクと同じ行に並ぶ地の文を探す
          let blk = a.parentElement;
          while (blk && /^(inline|contents)/.test(getComputedStyle(blk).display)) blk = blk.parentElement;
          if (!blk) return false;
          const lines = [...a.getClientRects()];
          const sameLine = (r: DOMRect) => lines.some((l) => r.top < l.bottom - 2 && r.bottom > l.top + 2);
          const ls = getComputedStyle(a);
          const walker = document.createTreeWalker(blk, NodeFilter.SHOW_TEXT);
          while (walker.nextNode()) {
            const node = walker.currentNode as Text;
            const t = node.parentElement;
            if (!t || !(node.textContent ?? '').trim() || t.closest('a, .status, .visually-hidden, [aria-hidden="true"]')) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            if (![...range.getClientRects()].some(sameLine)) continue;
            const ts = getComputedStyle(t);
            // 同じ行・同じ大きさ・同じ書体の地の文があれば、リンクは色（と描かれないかもしれない太さ）でしか見分けられない
            if (ts.fontSize === ls.fontSize && ts.fontFamily === ls.fontFamily) return true;
          }
          return false;
        })
        .map((a) => `目印なし：${label(a)}`);
      return [...stray, ...unmarked];
    });
    problems.push(...bad.map((b) => `${p} ${b}`));
  }
  expect(problems).toEqual([]);
});

// 文字の太さは4段（docs/design/direction.md §3「文字の太さ」、2026-12-12）。あらゆる要素を太字にしない：
// 700 はトップの大見出しと誌名だけ、600 は見出し（h1〜h4）・本文の強調（strong・b）・図表の題などの決めた部品だけ。
// 太い字形のない環境で擬似ボールドにしない（font-synthesis-weight: none）。許すのは強調と、太さを据え置いた大見出し・誌名だけ。
// 読ませる文字は 13px 以上（誌名の英語表記は誌名の一部として据え置く）。
// 見出しは、すぐ後の文字と大きさ・色・書体のどれかで見分けられること（太さは数えない：中字・太字の字形がない環境では本文の太さで描かれる）。
// 内部ページ（試作版だけ）も同じ規則。太さの見本（.sp-weights）と見本の題・指標の数値は、見本・数値として 600/700 を許す
test(`font weights stay on the four-step scale and avoid synthetic bold (${specimen ? 'synthetic' : 'public empty'})`, async ({ page }) => {
  const problems: string[] = []; // 全ページ分を集めてから判定する
  const internal = specimen ? ['/internal/', '/internal/design/', '/internal/quality/', '/internal/sources/'] : [];
  for (const p of [...pages, '/about/', '/corrections/', '/methods/', '/issues/', ...(specimen ? ['/issues/2026-11/'] : []), ...internal]) {
    await page.goto(p);
    if (p.includes('?q=')) await page.waitForFunction(() => /「/.test(document.getElementById('s-status')?.textContent ?? ''));
    const bad = await page.evaluate(() => {
      const bold = '.hero__title, .masthead__name, .site-footer__name, .sp-weights__bold';
      const semibold = 'h1, h2, h3, h4, strong, b, .ftable__title, .publication-empty__title, .statement, .kpis dd, .sp-2xl, .sp-xl, .sp-weights__semibold';
      const out: string[] = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const seen = new Set<Element>();
      while (walker.nextNode()) {
        const el = walker.currentNode.parentElement;
        if (!el || seen.has(el) || !(walker.currentNode.textContent ?? '').trim()) continue;
        seen.add(el);
        if (el.closest('script, style, svg, .visually-hidden') || el.getClientRects().length === 0) continue;
        const cs = getComputedStyle(el);
        const w = Number(cs.fontWeight);
        const label = `${(el.textContent ?? '').trim().slice(0, 20)} (${el.tagName.toLowerCase()}.${el.className})`;
        if (![400, 500, 600, 700].includes(w)) out.push(`段の外 ${w}：${label}`);
        if (w >= 700 && !el.closest(bold)) out.push(`700：${label}`);
        if (w === 600 && !el.closest(semibold)) out.push(`600：${label}`);
        if (cs.fontSynthesisWeight !== 'none' && !el.closest(`strong, b, ${bold}`)) out.push(`擬似ボールドを許可：${label}`);
        if (parseFloat(cs.fontSize) < 13 && !el.closest('.masthead__tag, .cite, sup')) out.push(`${cs.fontSize}：${label}`);
      }
      // 見出しとすぐ後の文字のまとまり：大きさ（1px 未満の差は同じとみなす）・色・書体のどれも同じなら、太さでしか見分けられない
      for (const h of document.querySelectorAll('h1, h2, h3, h4')) {
        if (h.closest('.visually-hidden') || h.getClientRects().length === 0) continue;
        let next = h.nextElementSibling;
        while (next && (next.getClientRects().length === 0 || !(next.textContent ?? '').trim())) next = next.nextElementSibling;
        if (!next) continue;
        // 続くまとまりの最初の文字の要素で比べる
        const walker = document.createTreeWalker(next, NodeFilter.SHOW_TEXT);
        let t: Element | null = null;
        while (walker.nextNode()) { if ((walker.currentNode.textContent ?? '').trim()) { t = walker.currentNode.parentElement; break; } }
        // 枠や面のある部品（挿絵リンク・ボタン・状態ラベル）は、その枠で見出しと見分けられる
        if (!t || t.closest('.glyph-link, .button, .status')) continue;
        const hs = getComputedStyle(h);
        const ts = getComputedStyle(t);
        if (Math.abs(parseFloat(hs.fontSize) - parseFloat(ts.fontSize)) < 1 && hs.color === ts.color && hs.fontFamily === ts.fontFamily) {
          out.push(`見出しが続く文字と大きさ・色・書体で見分けられない：${(h.textContent ?? '').trim().slice(0, 20)} (${h.tagName.toLowerCase()}.${h.className})`);
        }
      }
      return out;
    });
    problems.push(...bad.map((b) => `${p} ${b}`));
  }
  expect(problems).toEqual([]);
});

// 夜の配色（prefers-color-scheme: dark）も同じ WCAG 規則で確かめる（docs/design/direction.md：暖色の暗色）
for (const width of [390, 1440]) {
  test(`${width}px dark scheme: WCAG rules (${specimen ? 'synthetic' : 'public empty'})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
    for (const p of pages) {
      await page.goto(p);
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(r.violations.map((v) => `${p}: ${v.id} ${v.nodes[0]?.target}`)).toEqual([]);
    }
  });
}

test('public screens follow the available articles and avoid empty research filters', async ({ page }) => {
  test.skip(specimen);
  await page.goto('/');
  await expect(page.getByRole('search')).toHaveCount(editorial.length > 0 ? 1 : 0);
  await expect(page.getByText('公開中の研究はまだありません。')).toBeVisible();
  // ヒーローは題と説明だけ（ナビと同じ行き先のリンクを重ねない。次の行動は直後の「基本概念・基準を引く」。公開方針は理念の節で一度だけ）
  // 2026-12-11：題の直下に読者別の入口（このページの節へのリンクだけ）を置く。2026-12-12：一般向けはリンクを置かず「準備中」とだけ示す
  // 2026-12-17：ツールの節があるときは、その節への行き先も（引く・使う・読む）
  expect(await page.locator('.hero a').evaluateAll((els) => els.map((e) => e.getAttribute('href')))).toEqual(editorial.length > 0 ? ['#concepts', '#tools', '#latest'] : ['#concepts', '#latest']);
  await expect(page.getByText('医学監修の有無は各ページに表示します。')).toHaveCount(1);
  // 公開0件：検索欄・検索への導線は出さない。題の直後の「基本概念・基準を引く」から基準の領域（目次の該当箇所）へたどれる。未承認ページへのリンクはない。制作の予定は書かない
  await expect(page.locator('.header-search')).toHaveCount(0);
  const sarcopenia = editorial.find((p) => p.article.reference_id === 'sarcopenia');
  const sarcopeniaHref = sarcopenia?.path ?? '/reference/#sarcopenia';
  await expect(page.getByRole('navigation', { name: /^基本概念・基準を引く/ }).getByRole('link', { name: /^サルコペニア/ })).toHaveAttribute('href', sarcopeniaHref);
  await expect(page.getByText(/目次を作ります|掲載予定/)).toHaveCount(0);
  // 索引の札からサルコペニアの領域へのリンクは1つ（「臨床で使えるツール」のカードは別の節、「主な基準・評価法」の近道は札の外の列。2026-12-17）
  await expect(page.locator('.home-concepts__list a[href^="/reference/sarcopenia"]')).toHaveCount(sarcopenia ? 1 : 0);
  // 認知症・MCI は目次がある（2026-12-05）。本文は未公開なので、目次の該当箇所へ移り、ページの見出しはリンクにしない
  const concepts = page.getByRole('navigation', { name: /^基本概念・基準を引く/ });
  const mci = editorial.find((p) => p.article.reference_id === 'dementia-mci');
  await expect(concepts.getByRole('link', { name: /^認知症・MCI/ })).toHaveAttribute('href', mci ? '/reference/dementia/' : '/reference/#dementia');
  // 目次のまだない領域（骨粗鬆症）も名前は出すが、リンクにはしない（たどった先に読めるものがない。2026-12-12）。制作の予定は書かない
  await expect(concepts.getByRole('list', { name: '目次を準備中の領域' }).getByRole('listitem').filter({ hasText: /^骨粗鬆症$/ })).toHaveCount(1);
  await expect(concepts.getByRole('link', { name: /^骨粗鬆症/ })).toHaveCount(0);
  await page.goto('/reference/#dementia');
  const dementia = page.locator('#dementia');
  await expect(dementia).toContainText('認知症・MCI');
  await expect(dementia.getByText(mci?.article.title ?? '軽度認知障害（MCI）とは', { exact: true })).toBeVisible();
  await expect(dementia.locator('a[href^="/reference/dementia"]')).toHaveCount(mci ? 2 : 0);
  await expect(page.locator('#osteoporosis')).toContainText('骨粗鬆症');
  await expect(page.getByText(/順に展開|これから取り上げる/)).toHaveCount(0);
  await page.goto('/');
  // 一般向けの読みものは記事がないあいだは節を出さない（ヒーローの「準備中」の1行だけ。空の箱や「まだありません」を重ねない。2026-12-17）
  await expect(page.locator('#learn')).toHaveCount(0);
  await expect(page.getByText('公開中の記事はまだありません。')).toHaveCount(0);
  await page.goto('/search/');
  await expect(page.getByRole('search')).toHaveCount(editorial.length > 0 ? 1 : 0);
  if (editorial.length === 0) await expect(page.getByRole('link', { name: '基本概念・基準の目次' })).toBeVisible();
  await page.goto('/evidence/');
  await expect(page.locator('#filters')).toBeHidden();
  await expect(page.locator('#pager')).toBeHidden();
  await expect(page.locator('#result-count')).toBeHidden();
  // 準備中の箱ではなく、いまの状態だけを示す（site-definition.md §5）
  await expect(page.getByText('公開中の研究は、まだありません', { exact: true })).toBeVisible();
  // 編集初版があるテーマは、公開中のページへ直接進める（2026-12-23）。なければ目次への案内だけ
  await page.goto('/topics/cga/');
  if (editorial.length === 0) await expect(page.locator('.publication-empty')).toHaveCount(1);
  else {
    await expect(page.locator('.publication-empty')).toHaveCount(0);
    await expect(page.locator('#reference a[href="/reference/cga/"]')).toBeVisible();
    await expect(page.locator('#professional a[href="/articles/basic-adl/"]')).toBeVisible();
    await expect(page.locator('main')).not.toContainText('監修中');
  }
});

test('populated filters work by keyboard and URL, zero results can be reset', async ({ page }) => {
  test.skip(!specimen);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/evidence/');
  await expect(page.locator('#ev-list > li')).toHaveCount(12);
  await expect(page.locator('#f-lang')).toBeHidden();
  await page.locator('#advanced-filters summary').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#f-lang')).toBeVisible();
  // 模式データの出版年は 2026 年だけ：選んでも結果が変わらない条件は出さない（UI-03）
  await expect(page.locator('#f-year')).toHaveCount(0);
  await page.selectOption('#f-lang', 'ja');
  await page.fill('#f-q', 'no-match-xyz');
  await expect(page.locator('#empty-filtered')).toBeVisible();
  await page.click('#empty-reset');
  await expect(page.locator('#ev-list > li')).toHaveCount(12);
  await expect(page.locator('#pager')).toBeHidden();
  await page.goto('/evidence/?design=rct');
  await expect(page.locator('#f-design')).toBeVisible();
  await expect(page.locator('#ev-list > li')).toHaveCount(6);
});

test('failed search fetch preserves readable rows and explains the problem', async ({ page }) => {
  test.skip(!specimen);
  await page.route('**/evidence/index.json', (route) => route.abort());
  await page.goto('/evidence/');
  await expect(page.locator('#search-error')).toBeVisible();
  await expect(page.locator('#ev-list > li')).toHaveCount(12);
  await expect(page.locator('#f-q')).toBeDisabled();
});

test('failed site search fetch keeps the form and explains the problem', async ({ page }) => {
  test.skip(!specimen);
  await page.route('**/search/index.json', (route) => route.abort());
  await page.goto('/search/?q=%E8%A1%A8%E7%A4%BA');
  await expect(page.locator('#s-error')).toBeVisible();
  await expect(page.locator('#s-q')).toBeVisible();
});

test('synthetic results keep exact intervals and never pretend human verification', async ({ page }) => {
  test.skip(!specimen);
  await page.goto('/evidence/SPECIMEN-001/');
  await expect(page.locator('table.outcomes')).toContainText('97.5%片側CI 0.7〜∞');
  await expect(page.locator('table.outcomes')).not.toContainText('98%');
  await expect(page.locator('table.outcomes')).not.toContainText('照合済み');
  await expect(page.locator('.preview-bar')).toContainText('実在の研究・研究結果ではありません');
});

test('record evidence screens for visual review', async ({ page }, info) => {
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height });
    for (const p of pages) {
      await page.goto(p); await page.evaluate(() => document.fonts.ready);
      // 成果物のファイル名に ? などは使えない（actions/upload-artifact が拒む）。検索語つきの URL は -query を付けて区別する
      const [path, query] = p.split('?');
      const name = `${specimen ? 'specimen' : 'empty'}-${path === '/' ? 'home' : path!.split('/').filter(Boolean).join('-')}${query ? '-query' : ''}-${width}.jpg`;
      await page.screenshot({ path: info.outputPath(name), type: 'jpeg', quality: 85 });
      await info.attach(name, { path: info.outputPath(name), contentType: 'image/jpeg' });
    }
  }
});

// Reference・論説の表示見本（ADR-0013）。模式クラスタだけ。実在の基準名・値は使わない
test('reference specimen: old edition links to the latest, table and SVG figure carry the same values', async ({ page, request }) => {
  test.skip(!specimen);
  await page.goto('/reference/specimen/criteria-1/');
  const note = page.getByRole('note').filter({ hasText: 'これは旧版' });
  await expect(note).toBeVisible();
  await note.getByRole('link', { name: '模式基準 第2版' }).click();
  await expect(page).toHaveURL(/\/reference\/specimen\/criteria-2\/$/);
  await expect(page.locator('.ref__facts')).toContainText('最新版');
  await expect(page.locator('.ref__facts').getByRole('link', { name: '模式基準 第1版' })).toBeVisible();
  // 表は先頭近くにあり、キーボードで横に移動できる
  const region = page.getByRole('region', { name: /模式基準 第2版の基準/ });
  await region.focus();
  await expect(region).toBeFocused();
  const values = await page.locator('#tables .ftable__value').allTextContents();
  expect(values).toContain('< 11 模式単位');
  const svg = await (await request.get('/figures/specimen-criteria-2-criteria.svg')).text();
  for (const v of values) expect(svg.replace(/&lt;/g, '<')).toContain(v);
  await expect(page.locator('img[src="/figures/specimen-criteria-2-criteria.svg"]')).toHaveAttribute('alt', /内容は本文の表と同じ/);
});

test('reference specimen: comparison marks changes on the newer edition only', async ({ page }) => {
  test.skip(!specimen);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/reference/specimen/comparison/');
  const table = page.locator('#tables table');
  await expect(table.locator('td.is-changed')).toHaveCount(1);
  await expect(table.locator('td.is-added')).toHaveCount(2);
  await expect(table.locator('td.is-removed')).toHaveCount(1);
  // 状態は色だけでなく文字でも示す
  await expect(table.locator('td.is-changed .ftable__state')).toHaveText('変更');
  // 表記が違うだけの行は、追加・削除と言わずに「同じ表記の項目なし」と書く
  await expect(table.getByText('この版に同じ表記の項目なし')).toHaveCount(2);
  await expect(page.locator('#tables .ftable__notes')).toContainText('横に並ばない行が2行');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('perspective specimen: statement kinds are labelled and the editorial byline is not a personal name', async ({ page }) => {
  test.skip(!specimen);
  await page.goto('/perspectives/specimen-review/');
  await expect(page.getByText('この論説は編集部によるもので、特定の専門家個人の意見ではありません。')).toBeVisible();
  await expect(page.locator('.pv__st .pv__tag')).toHaveText(['基準・指針の記載', '編集部の解釈', '仮説']);
  await expect(page.locator('.pv__section--counter h2')).toContainText('異なる立場・反論');
  await page.locator('.pv__st .cite').first().click();
  await expect(page).toHaveURL(/#ref-1$/);
});

// 2026-12-11 本人の要望：読者別の入口・辞書としてのラベル・RSS・装飾の読み上げ・テーマの露出。
// 2026-12-12 再設計：入口は医療・介護職へ二つの行き先（札・ボタンにしない）。一般向けはリンクのない「準備中」の1行（読みもののページは残す）
test('home: audience entries move to their sections, concepts carry criteria names, and RSS is linked', async ({ page, request }) => {
  await page.goto('/');
  const audience = page.getByRole('navigation', { name: '医療・介護職の方へ' });
  // 2026-12-17：ツールの節があるときは三つ目の行き先（臨床で使えるツール）
  const hasTools = (await page.locator('#tools').count()) > 0;
  await expect(audience.getByRole('link')).toHaveCount(hasTools ? 3 : 2);
  if (hasTools) {
    await audience.getByRole('link', { name: '臨床で使えるツール' }).click();
    await expect(page).toHaveURL(/#tools$/);
    await expect(page.getByRole('heading', { level: 2, name: '臨床で使えるツール' })).toBeInViewport();
  }
  await audience.getByRole('link', { name: '最新研究を読む' }).click();
  await expect(page).toHaveURL(/#latest$/);
  await expect(page.getByRole('heading', { level: 2, name: '最新研究' })).toBeInViewport();
  await audience.getByRole('link', { name: '基本概念・基準を引く' }).click();
  await expect(page).toHaveURL(/#concepts$/);
  await expect(page.getByRole('heading', { level: 2, name: '基本概念・基準を引く' })).toBeInViewport();
  // 札や丸いボタンの枠を重ねない（入口のリンクに面・四方の枠がない）
  for (const a of await audience.getByRole('link').all()) {
    expect(await a.evaluate((e) => { const cs = getComputedStyle(e); return [cs.backgroundColor, cs.borderLeftWidth, cs.borderBottomWidth]; })).toEqual(['rgba(0, 0, 0, 0)', '0px', '0px']);
  }
  // 一般向け：リンクも働かないボタンも置かず、「準備中」とだけ示す。読みもののページと URL は残す
  await expect(page.locator('.audience__public')).toHaveCount(0);
  expect((await request.get('/learn/')).status()).toBe(200);
  // 辞書：領域名に代表的な基準・評価法の名前を添える。表記は「摂食嚥下」に統一
  const concepts = page.getByRole('navigation', { name: /^基本概念・基準を引く/ });
  await expect(concepts.getByRole('link', { name: /^サルコペニア/ })).toContainText('AWGS 2025・EWGSOP2');
  await expect(concepts.getByRole('link', { name: /^せん妄/ })).toContainText('CAM・4AT');
  await expect(concepts.getByRole('link', { name: /^摂食嚥下/ })).toHaveAttribute('href', /^\/reference\/(#dysphagia|dysphagia\/)$/);
  await expect(page.getByText(/(^|[^食])嚥下障害/)).toHaveCount(0);
  // 目次を準備中の領域は、引ける領域の札と分け、名前だけをリンクにせず並べる（基準・評価法の名前・図像・状態の札を添えない）
  const planned = concepts.getByRole('list', { name: '目次を準備中の領域' });
  for (const name of ['診療の枠組み（5Ms・ICOPE）', 'アドバンス・ケア・プランニング', '排泄障害（尿失禁・便秘）', '感覚器（難聴・視力低下）']) {
    await expect(planned.getByRole('listitem').filter({ hasText: new RegExp(`^${name.replace(/[()（）・]/g, '.')}$`) })).toHaveCount(1);
    await expect(concepts.getByRole('link', { name: new RegExp(`^${name.replace(/[()（）・]/g, '.')}`) })).toHaveCount(0);
  }
  await expect(planned.locator('a, svg, .home-concepts__labels')).toHaveCount(0);
  await expect(concepts.getByRole('link', { name: /^サルコペニア\s*、\s*AWGS 2025・EWGSOP2(\s*、|$)/ })).toHaveCount(1);
  await expect(concepts.getByRole('link', { name: /^社会的フレイル/ })).toHaveAttribute('href', /^\/reference\/(#frailty|frailty\/physical-social-cognitive\/)$/);
  // テーマの索引は、研究か読みもののあるテーマだけ（公開0件のあいだは出さない）
  if (!specimen) await expect(page.getByRole('region', { name: 'テーマから探す' })).toHaveCount(0);
  // RSS：head・トップ・フッターから。中身は RSS 2.0
  await expect(page.locator('link[rel="alternate"][type="application/rss+xml"]')).toHaveAttribute('href', '/feed.xml');
  await expect(page.getByRole('contentinfo').getByRole('link', { name: '更新情報（RSS）' })).toHaveAttribute('href', '/feed.xml');
  await expect(page.locator('main a[href="/feed.xml"]')).toHaveCount(1);
  const feed = await request.get('/feed.xml');
  expect(feed.status()).toBe(200);
  expect(await feed.text()).toMatch(/^<\?xml[\s\S]*<rss version="2\.0"[\s\S]*<channel>/);
  // 補足・短い名前は読み上げない（「最新研究最新研究」と重ならない）。日本語の名前をなぞる英語（Reference・Evidence）は添えない（2026-12-12）
  const nav = page.getByRole('navigation', { name: '主要' });
  for (const el of await nav.locator('.nav__hint, .nav__short').all()) await expect(el).toHaveAttribute('aria-hidden', 'true');
  expect(await nav.locator('.nav__hint').allTextContents()).toEqual(specimen ? ['一般向け'] : []);
  await expect(nav.getByRole('link', { name: '最新研究', exact: true })).toHaveCount(1);
  expect(await nav.getByRole('link', { name: '最新研究', exact: true }).evaluate((a) => a.querySelectorAll('.nav__short').length)).toBe(0);
});

test('research specimen: the 30-second summary comes first with role tags', async ({ page }) => {
  test.skip(!specimen);
  await page.goto('/evidence/SPECIMEN-001/');
  const brief = page.getByRole('region', { name: '30秒サマリー' });
  await expect(brief).toContainText('現場への一言');
  await expect(brief.locator('.ev-brief__lines p')).toHaveCount(2);
  // 職種は決まった順（医師・看護・薬剤・リハ・介護）
  await expect(brief.getByRole('list', { name: '関係する職種' }).getByRole('listitem')).toHaveText(['医師', '看護', '薬剤', 'リハ', '介護']);
  // 研究の骨格・結果などの節より前にある
  const order = await page.locator('.ev__main h2').evaluateAll((hs) => hs.map((h) => h.textContent?.trim()));
  expect(order[0]).toBe('30秒サマリー');
});

test('reading article prints as a handout: site chrome hidden, source line shown', async ({ page }) => {
  test.skip(!specimen);
  await page.goto('/learn/layout-reading/');
  await expect(page.getByRole('button', { name: '印刷する（A4）' })).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  for (const sel of ['.site-header', '.site-footer', '.crumbs', '.article__evidence', '.article__print']) await expect(page.locator(sel).first()).toBeHidden();
  await expect(page.locator('.article__print-source')).toBeVisible();
  await expect(page.locator('.article__print-source')).toContainText('/learn/layout-reading/');
  // 画面が暗い配色でも、白い紙に濃い文字で刷る（暗い配色の規則に印刷の色が負けない）
  await page.emulateMedia({ media: 'print', colorScheme: 'dark' });
  for (const sel of ['.article__dek', '.byline', '.article__disclaimer', '.article .kicker']) {
    const rgb = await page.locator(sel).first().evaluate((el) => getComputedStyle(el).color.match(/\d+/g)!.slice(0, 3).map(Number));
    expect(Math.max(...rgb), `${sel} ${rgb}`).toBeLessThanOrEqual(170);
  }
});

// 挿絵の夜の色と描き方は画面だけ（docs/design/direction.md §4）。夜は陽の年輪の最外周だけが明るい外形の線になり、
// 暗い配色の端末から刷っても、白い紙に暗い空の面を刷らない（昼の色・昼の線幅で刷る）。トップの図像とテーマの挿絵は規則を別々に持つので両方を見る
for (const [path, sel, edgeWidth, innerWidth, dayWidth] of [['/', 'svg.scene', '1.8px', '1.2px', '1.4px'], ['/topics/frailty/', 'svg.tscene', '1.5px', '1px', '1.2px']] as const) {
  test(`scene night palette applies on screen only, print uses the day palette (${path})`, async ({ page }) => {
    await page.goto(path);
    const look = () => page.locator(sel).first().evaluate((svg) => {
      const css = (s: string, prop: string) => getComputedStyle(svg.querySelector(s)!).getPropertyValue(prop);
      return { sky: css('.sky', 'fill'), edge: css('.ring--edge', 'stroke'), edgeWidth: css('.ring--edge', 'stroke-width'), edgeOpacity: css('.ring--edge', 'opacity'), inner: css('.ring--inner', 'stroke'), innerWidth: css('.ring--inner', 'stroke-width'), sun: css('.sun', 'opacity'), leaf: css('.leaf-ring', 'opacity') };
    });
    // 昼（印刷を含む）の描き方：最外周も内側の輪と同じ色・同じ線幅、陽と木の葉の輪は濃さを変えない
    const day = { sky: 'rgb(243, 233, 217)', edge: 'rgb(226, 168, 119)', edgeWidth: dayWidth, edgeOpacity: '0.55', inner: 'rgb(226, 168, 119)', innerWidth: dayWidth, sun: '1', leaf: '1' };
    await page.emulateMedia({ media: 'screen', colorScheme: 'dark' });
    expect(await look()).toEqual({ sky: 'rgb(42, 35, 29)', edge: 'rgb(242, 226, 198)', edgeWidth, edgeOpacity: '0.75', inner: 'rgb(211, 154, 94)', innerWidth, sun: '0.88', leaf: '0.55' });
    await page.emulateMedia({ media: 'print', colorScheme: 'dark' });
    expect(await look()).toEqual(day);
    await page.emulateMedia({ media: 'screen', colorScheme: 'light' });
    expect(await look()).toEqual(day);
  });
}

// 2026-12-17：トップの「臨床で使えるツール」（同日、「診療・研究に役立つツール」から改名）。位置は「基本概念・基準を引く」の直後・最新研究の前。
// カードは公開中のページだけへ送り、全体がひとつのリンク。計算ツールは公開されるまで、リンクにしない「準備中」の1行だけ。
// 広い画面は横一列でカードの高さがそろい、狭い画面は縦に積む。カードは押せる大きさで、横にはみ出さない。
// 2026-12-18 Phase 2：入力して使う計算ツールを先頭に置き、図解・評価項目・比較表を後に並べる。並びはどの幅でも同じ（見た目・キーボード・読み上げの順を変えない）
test('home tools: cards link only to published pages, sit between concepts and research, and reflow', async ({ page }) => {
  test.skip(specimen);
  const expected = ['/reference/sarcopenia/awgs-2025/', '/reference/frailty/j-chs-2020/', '/reference/sarcopenia/awgs-2025-2019-2014/'];
  for (const path of expected) expect(editorial.some((p) => p.path === path), path).toBe(true);
  // 計算ツール（ADR-0020）は、公開の指示があるときだけカードに加わり、「準備中」の行が「ツールの一覧」への導線に替わる
  // 計算ツールが先、上限（HOME_TOOL_LIMIT = 4）を超えた分は「ツールの一覧」から
  const calculators: string[] = [];
  for (const path of ['/tools/j-chs-2020/', '/tools/awgs-2025/']) if ((await page.request.get(path)).status() === 200) calculators.push(path);
  const hasCalculator = calculators.length > 0;
  expected.unshift(...calculators);
  expected.splice(4);
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const section = page.getByRole('region', { name: '臨床で使えるツール' });
    await expect(section).toBeVisible();
    const cards = section.locator('a.tool-card');
    expect(await cards.evaluateAll((els) => els.map((e) => e.getAttribute('href')))).toEqual(expected);
    // リンクはカードだけ（「準備中」はリンクにしない）。読み上げの名前は種類・名前・説明（プレビューは読み上げない）
    await expect(section.locator('a')).toHaveCount(expected.length + (hasCalculator ? 1 : 0));
    if (hasCalculator) {
      await expect(section.locator('.home-tools__pending')).toHaveCount(0);
      await expect(section.getByRole('link', { name: 'ツールの一覧' })).toHaveAttribute('href', '/tools/');
      await expect(cards.first()).toHaveAccessibleName(/^計算ツール\s*：/);
    } else await expect(section.locator('.home-tools__pending')).toHaveText(/計算・評価ツール.*準備中/);
    await expect(cards.nth(calculators.length)).toHaveAccessibleName(/^図解\s*：\s*AWGS 2025\s*、\s*サルコペニアの診断基準$/);
    const layout = await page.evaluate(() => {
      const top = (sel: string) => document.querySelector(sel)!.getBoundingClientRect().top;
      const rects = [...document.querySelectorAll('.tool-card')].map((e) => e.getBoundingClientRect());
      return { order: [top('#concepts'), top('#tools'), top('#latest')], rects: rects.map((r) => ({ top: Math.round(r.top), height: Math.round(r.height), right: r.right })), vw: innerWidth };
    });
    expect([...layout.order].sort((a, b) => a - b), `${width}px`).toEqual(layout.order);
    for (const r of layout.rects) { expect(r.height, `${width}px`).toBeGreaterThanOrEqual(48); expect(r.right, `${width}px`).toBeLessThanOrEqual(layout.vw); }
    const tops = new Set(layout.rects.map((r) => r.top));
    if (width >= 1440) { expect(tops.size, '横一列').toBe(1); expect(new Set(layout.rects.map((r) => r.height)).size, '高さをそろえる').toBe(1); }
    else expect(tops.size, `${width}px 縦に積む`).toBe(expected.length);
  }
  // キーボード：カードに移れて輪郭が出て、Enter でページへ移る
  const first = page.locator('a.tool-card').first();
  await first.focus();
  await expect(first).toBeFocused();
  expect(await first.evaluate((e) => getComputedStyle(e).outlineStyle)).not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(hasCalculator ? new RegExp(`${calculators[0]}$`) : /\/reference\/sarcopenia\/awgs-2025\/$/);
});

// 2026-12-17 本人の指示「トップページ・レイアウト改善」：
// ・「主な基準・評価法」：公開中の基準・評価法のページへの近道。領域の札の中ではなく札の上の1列で、折り返して並べる（横に送らない）
// ・解説：基本概念・基準のページを除いた公開中の解説を、領域が重ならないように5本。先頭は特集の位置、すべては解説一覧へ
// ・最新研究：公開0件のあいだは紹介・公開状況・研究の選び方・RSS だけの短い帯（2026-12-18 Phase 2。研究ページの構成は方法論のページへ移した）
test('home: criteria shortcuts, articles and the empty research state stay short and link only to published pages', async ({ page }) => {
  test.skip(specimen || editorial.length === 0);
  const published = new Map(editorial.map((p) => [p.path, p]));
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const shortcuts = page.getByRole('list', { name: '主な基準・評価法' }).getByRole('link');
    const hrefs = await shortcuts.evaluateAll((els) => els.map((e) => e.getAttribute('href')!));
    expect(hrefs.length, `${width}px`).toBeGreaterThanOrEqual(4);
    for (const h of hrefs) expect(published.has(h), h).toBe(true);
    await expect(shortcuts.filter({ hasText: /^AWGS 2025$/ })).toHaveAttribute('href', '/reference/sarcopenia/awgs-2025/');
    const box = await page.evaluate(() => {
      const list = document.querySelector('.home-concepts__shortcut-list')!.getBoundingClientRect();
      const grid = document.querySelector('.home-concepts__list')!.getBoundingClientRect();
      const links = [...document.querySelectorAll('.home-concepts__shortcut-list a')].map((a) => a.getBoundingClientRect());
      return { above: list.bottom <= grid.top, right: Math.max(...links.map((r) => r.right)), minHeight: Math.min(...links.map((r) => r.height)), vw: document.documentElement.clientWidth };
    });
    expect(box.above, `${width}px：札の上`).toBe(true);
    expect(box.right, `${width}px：はみ出さない`).toBeLessThanOrEqual(box.vw);
    expect(box.minHeight, `${width}px：押せる大きさ`).toBeGreaterThanOrEqual(44);
    // 解説
    const reads = page.getByRole('region', { name: '解説' });
    const items = await reads.locator('.home-reads__lead a, .home-reads__item').evaluateAll((els) => els.map((e) => e.getAttribute('href')!));
    expect(items).toHaveLength(5);
    const themes = items.map((h) => published.get(h)!.article);
    expect(themes.every((a) => a && a.reference_id === null), 'reference pages are reached from the concepts').toBe(true);
    expect(new Set(themes.map((a) => a.theme)).size, '領域が重ならない').toBe(5);
    await expect(reads.getByRole('link', { name: `解説一覧・${editorial.filter((p) => p.article.reference_id === null).length.toLocaleString('ja-JP')}本` })).toHaveAttribute('href', '/articles/');
    const order = await page.evaluate(() => ['#tools', '#latest', '#articles', '.home-policy'].map((sel) => document.querySelector(sel)!.getBoundingClientRect().top));
    expect([...order].sort((a, b) => a - b), `${width}px：ツール → 研究 → 解説 → 編集方針`).toEqual(order);
    // 最新研究（公開0件）：研究ページの構成の一覧は置かず、研究の選び方（方法論）と RSS へのリンクだけ。帯は短く保つ
    const research = page.getByRole('region', { name: '最新研究' });
    const links = await research.getByRole('link').evaluateAll((els) => els.map((e) => e.getAttribute('href')!));
    expect(links, `${width}px`).toEqual(expect.arrayContaining(['/methods/', '/feed.xml']));
    expect(links.filter((h) => !['/methods/', '/feed.xml'].includes(h) && !h.startsWith('/issues/')), `${width}px`).toEqual([]);
    await expect(research.locator('.anatomy__item, ol, .ev-row')).toHaveCount(0);
    expect((await page.locator('#latest').boundingBox())!.height, `${width}px：研究の帯の高さ`).toBeLessThanOrEqual(width >= 1024 ? 260 : 420);
  }
  // 研究ページの構成は方法論のページで読める（/evidence/[id] の節の順と同じ6項目）
  await page.goto('/methods/');
  await expect(page.getByRole('heading', { level: 2, name: '研究ページの構成' })).toBeVisible();
  await expect(page.locator('#evidence-page li')).toHaveCount(6);
});
// 計算ツール（ADR-0020）：J-CHS 2020。公開の指示があるとき（または確認用のビルド TOOLS_PREVIEW=true）だけページがある。
// 未評価は非該当として数えない・区分が分かれるときは保留・入力を消すと最初に戻る・入力を URL や保存領域に残さない・狭い画面で横にはみ出さない。
test('tool: J-CHS 2020 counts met items, holds the verdict while unassessed items could change it, and keeps input on the page only', async ({ page }) => {
  test.skip(specimen);
  const response = await page.goto('/tools/j-chs-2020/');
  test.skip(response?.status() === 404, '公開の指示がまだない（確認用のビルドで実行する）');
  const jchs = editorial.find((p) => p.path === '/reference/frailty/j-chs-2020/')!.article.flow!;
  const [robust, pre, frail] = jchs.results.map((r) => r.label) as [string, string, string];
  const status = page.locator('[data-out="summary"]');
  const verdict = page.locator('[data-out="verdict"]');
  // 強制せずに押す：狭い画面で下端の帯が選択肢に重なる位置のまま押すと、帯を押してしまう（2026-12-19、ページの長さによって失敗していた）
  const pick = (i: number, name: '該当' | '非該当' | '未評価') => page.getByRole('group', { name: jchs.items[i]!.label }).getByRole('radio', { name, exact: true }).check();

  // 最初はすべて未評価：結果を出さない
  await expect(page.getByRole('group')).toHaveCount(jchs.items.length);
  await expect(page.getByRole('radio', { name: '未評価', checked: true })).toHaveCount(jchs.items.length);
  await expect(status).toHaveText('');
  await expect(page.locator('[data-out="copy"]')).toBeHidden();
  // 項目の条件は基準ページと同じ文
  for (const item of jchs.items) await expect(page.getByRole('group', { name: item.label })).toContainText(item.lines[0]!.text);

  // 該当2・非該当1・未評価2：2〜4項目があり得るので保留
  await pick(0, '該当'); await pick(1, '非該当'); await pick(2, '該当');
  await expect(verdict).toHaveText('判定保留');
  // 狭い画面の帯：入力の進み具合（2026-12-18 Phase 2）
  const progress = page.locator('[data-out="bar-progress"]');
  await expect(progress).toHaveText('入力済み 3 / 5');
  await expect(status).toHaveText(`該当 2 / 5 項目（未評価 2 項目）：判定保留（${pre}または${frail}）`);
  // すべて評価：区分が決まる
  await pick(3, '非該当'); await pick(4, '非該当');
  await expect(progress).toHaveText('すべて入力しました');
  await expect(verdict).toHaveText(pre);
  await expect(status).toHaveText(`該当 2 / 5 項目：${pre}`);
  await expect(page.locator('[data-band][data-state="on"]')).toHaveCount(1);
  await expect(page.locator('[data-out="transcript"]')).toHaveValue(new RegExp(`^J-CHS 2020 フレイル判定\\n該当 2 / 5 項目：${pre}\\n該当：${jchs.items[0]!.label}、${jchs.items[2]!.label}\\n`));
  // 境目：3項目でフレイル、0項目でロバスト
  await pick(4, '該当');
  await expect(verdict).toHaveText(frail);
  for (const i of [0, 2, 4]) await pick(i, '非該当');
  await expect(verdict).toHaveText(robust);
  // 非該当4・未評価1：0項目か1項目かで分かれるので保留（未評価を非該当に数えない）
  await pick(4, '未評価');
  await expect(status).toHaveText(`該当 0 / 5 項目（未評価 1 項目）：判定保留（${robust}または${pre}）`);

  // 入力は URL・保存領域に残さない
  expect(new URL(page.url()).search + new URL(page.url()).hash).toBe('');
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length + document.cookie.length)).toBe(0);

  // 入力を消す：最初に戻る
  await page.getByRole('button', { name: '入力を消す' }).click();
  await expect(page.getByRole('radio', { name: '未評価', checked: true })).toHaveCount(jchs.items.length);
  await expect(status).toHaveText('');
  await expect(progress).toHaveText('');

  // スマートフォン：下端の帯が選択肢を覆ったまま押せなくならない（強制せずに押せる）。すべて選ぶと案内が出て、帯から結果へ移れる
  await page.setViewportSize({ width: 390, height: 844 });
  for (let i = 0; i < jchs.items.length; i++) await page.getByRole('group', { name: jchs.items[i]!.label }).getByRole('radio', { name: '非該当', exact: true }).check();
  await expect(page.locator('.ctool__bar')).toBeVisible();
  await expect(progress).toHaveText('すべて入力しました');
  await page.locator('.ctool__bar-link').click();
  await expect(page.locator('#ctool-result')).toBeInViewport();
  await page.getByRole('button', { name: '入力を消す' }).click();
  await expect(page.locator('.ctool__bar')).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 900 });

  // キーボード：選択肢に移ると輪郭が出て、矢印キーで選べる
  const first = page.getByRole('group', { name: jchs.items[0]!.label }).getByRole('radio', { name: '未評価' });
  await first.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('group', { name: jchs.items[0]!.label }).getByRole('radio', { name: '非該当', exact: true })).toBeChecked();
  expect(await page.evaluate(() => getComputedStyle(document.activeElement!.nextElementSibling!).outlineStyle)).not.toBe('none');

  // 下の導線：もとの基準の解説と、ほかのツール。出典へ移れる
  await expect(page.getByRole('region', { name: 'この基準の解説' }).getByRole('link').first()).toHaveAttribute('href', '/reference/frailty/j-chs-2020/');
  expect(await page.getByRole('region', { name: 'ほかのツール' }).locator('a.tool-card').count()).toBeGreaterThan(0);
  await expect(page.locator('#sources a[href^="https://"]').first()).toBeVisible();

  // 幅320〜1440・WCAG
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await pick(1, '該当');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}px`).toBeLessThanOrEqual(0);
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(r.violations.map((v) => `${width}px: ${v.id} ${v.nodes[0]?.target}`)).toEqual([]);
  }
  // トップ・基準ページ・一覧からツールへ移れる
  for (const from of ['/', '/reference/frailty/j-chs-2020/', '/tools/']) {
    await page.goto(from);
    await expect(page.locator('a[href="/tools/j-chs-2020/"]').first(), from).toBeVisible();
  }
  // ヘッダーの「ツール」（2026-12-18 Phase 2）：どのページからも一覧へ移れ、ツールのページでは現在地として示す
  for (const [from, current] of [['/', false], ['/reference/frailty/j-chs-2020/', false], ['/articles/', false], ['/tools/', true], ['/tools/j-chs-2020/', true]] as const) {
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(from);
      const link = page.getByRole('navigation', { name: '主要' }).getByRole('link', { name: 'ツール', exact: true });
      await expect(link, `${from} ${width}px`).toBeVisible();
      await expect(link).toHaveAttribute('href', '/tools/');
      if (current) await expect(link).toHaveAttribute('aria-current', 'page'); else await expect(link).not.toHaveAttribute('aria-current', 'page');
    }
  }
});

// JavaScript がなくても、項目の条件・区分・出典は読める（結果の表示だけが動かない）
test.describe('tool without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('tool: criteria, bands and sources stay readable without JavaScript', async ({ page }) => {
    test.skip(specimen);
    const response = await page.goto('/tools/j-chs-2020/');
    test.skip(response?.status() === 404, '公開の指示がまだない（確認用のビルドで実行する）');
    const jchs = editorial.find((p) => p.path === '/reference/frailty/j-chs-2020/')!.article.flow!;
    for (const item of jchs.items) await expect(page.getByText(item.lines[0]!.text)).toBeVisible();
    for (const r of jchs.results) await expect(page.getByRole('list', { name: '該当数と区分' })).toContainText(`${r.label}${r.line.text}`);
    await expect(page.getByText('結果の表示には JavaScript が必要です。')).toBeVisible();
    await expect(page.locator('#sources a[href^="https://"]').first()).toBeVisible();
  });
});


test('editorial categories and governance links stay consistent', async ({ page }) => {
  test.skip(specimen);
  const count = editorial.filter((p) => p.article.reference_id === null).length;
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: '主要' });
  await expect(nav.locator('a[href="/learn/"]')).toHaveCount(0);
  await expect(nav.locator('a[href="/articles/"]')).toHaveCount(count > 0 ? 1 : 0);
  const footer = page.getByRole('contentinfo');
  for (const href of ['/privacy/', '/terms/', '/about/#coi']) await expect(footer.locator(`a[href="${href}"]`)).toHaveCount(1);
  await page.goto('/articles/');
  await expect(page.locator('.editorial-index__group li')).toHaveCount(count);
  await expect(page.locator('.editorial-index__group a[href^="/reference/"]')).toHaveCount(0);
  await page.goto('/reference/');
  if (count > 0) await expect(page.getByRole('link', { name: `解説一覧（${count}本）` })).toHaveAttribute('href', '/articles/');
  await page.goto('/about/#coi');
  await expect(page.locator('#coi')).toBeVisible();
});

// 計算ツール（ADR-0020 の threshold-compare/1）：AWGS 2025。公開の指示があるとき（または確認用のビルド）だけページがある。
// 入力の値は、読み込んだ基準値の表から作る（基準値を書き写さない）。身長 200 cm（身長の二乗 4）にして補正した値を決めやすくする。
function awgsRule() {
  const pub = loadEditorialPublication();
  const revision = loadEditorialRevisions(pub.pages, pub.sources, { warn: () => {} }).get('sarcopenia-awgs-2025');
  if (!revision || !('thresholds' in revision)) throw new Error('AWGS 2025の承認済み基準値表がありません');
  return ruleFromThresholds('awgs-2025', 'threshold-compare/1', revision.thresholds);
}

test('tool: AWGS 2025 compares grip and adjusted muscle mass with the cutoffs, shows a split between adjustments, and keeps input on the page only', async ({ page }) => {
  test.skip(specimen);
  const response = await page.goto('/tools/awgs-2025/');
  test.skip(response?.status() === 404, '公開の指示がまだない（確認用のビルドで実行する）');
  const rule = awgsRule();
  const band = rule.bands.at(-1)!;
  const method = rule.methods[0]!;
  const cut = (g: typeof rule.grip) => g.rows.find((r) => r.band.label === band.label)!.male.value;
  const grip = String(Math.max(1, Math.floor(cut(rule.grip)) - 2));
  const asm = (4 * cut(rule.mass[method]!.height) - 1).toFixed(1);
  // BMI で補正した値 = 4 × asm ÷ 体重。重い体重で低筋量、軽い体重で低筋量でない
  const heavy = String(Math.ceil((4 * Number(asm)) / cut(rule.mass[method]!.bmi)) + 10);
  const light = String(Math.max(1, Math.floor((4 * Number(asm)) / cut(rule.mass[method]!.bmi) / 2)));
  const verdict = page.locator('[data-out="verdict"]');
  const status = page.locator('[data-out="summary"]');
  const set = async (label: string, value: string) => { await page.getByLabel(label, { exact: true }).fill(value); };

  await expect(status).toHaveText('');
  await expect(page.locator('[data-out="copy"]')).toBeHidden();
  await set('年齢', String(band.min));
  await page.getByRole('radio', { name: '男性' }).check();
  await expect(page.locator('[data-out="applied"]')).toContainText(`${band.label}・男性`);
  await set('握力', grip);
  await expect(page.locator('[data-row="grip"]')).toHaveAttribute('data-state', 'met');
  await expect(verdict).toHaveText('判定保留');
  await page.getByRole('radio', { name: method }).check();
  await set('四肢骨格筋量', asm); await set('身長', '200'); await set('体重', heavy);
  await expect(verdict).toHaveText('診断の条件（低筋力と低筋量）を満たします');
  await expect(page.locator('[data-row][data-state="met"]')).toHaveCount(3);
  await expect(status).toContainText('診断の条件（低筋力と低筋量）を満たします');
  // 二つの補正で分かれる：どちらも選ばない
  await set('体重', light);
  await expect(verdict).toHaveText('補正の方法で結果が分かれます');
  await expect(page.locator('[data-row="bmi"]')).toHaveAttribute('data-state', 'not-met');
  // 体重がない：身長の二乗で補正した値の結果だけを言う
  await set('体重', '');
  await expect(verdict).toHaveText(/^身長の二乗で補正した値では、診断の条件を満たします$/);
  await expect(page.locator('[data-row="bmi"]')).toHaveAttribute('data-state', 'unassessed');
  await expect(page.locator('[data-out="transcript"]')).toHaveValue(/^AWGS 2025 サルコペニア判定\n入力：/);
  await expect(page.locator('[data-out="transcript"]')).toHaveValue(/解説：https?:\/\/[^\n]+\/reference\/sarcopenia\/awgs-2025\/$/);
  // 握力が基準値以上なら満たさない
  await set('握力', String(Math.ceil(cut(rule.grip)) + 5));
  await expect(verdict).toHaveText('診断の条件（低筋力と低筋量）を満たしません');
  // 表より若い年齢は適用外
  await set('年齢', String(rule.bands[0]!.min - 1));
  await expect(verdict).toHaveText('適用外');
  // 身長を m で入れた：欄を離れると誤りの文が出て、欄と結び付いている
  const height = page.getByLabel('身長', { exact: true });
  await height.fill('1.6'); await height.blur();
  await expect(height).toHaveAttribute('aria-invalid', 'true');
  await expect(height).toHaveAccessibleDescription('身長は cm で入力してください');

  expect(new URL(page.url()).search + new URL(page.url()).hash).toBe('');
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length + document.cookie.length)).toBe(0);
  await page.getByRole('button', { name: '入力を消す' }).click();
  await expect(status).toHaveText('');
  await expect(height).not.toHaveAttribute('aria-invalid', 'true');

  // 下の導線：もとの基準の解説、ほかのツール（J-CHS を含む）、出典
  await expect(page.getByRole('region', { name: 'この基準の解説' }).getByRole('link').first()).toHaveAttribute('href', '/reference/sarcopenia/awgs-2025/');
  await expect(page.getByRole('region', { name: 'ほかのツール' }).locator('a.tool-card[href="/tools/j-chs-2020/"]')).toHaveCount((await page.request.get('/tools/j-chs-2020/')).status() === 200 ? 1 : 0);
  await expect(page.locator('#sources a[href^="https://"]').first()).toBeVisible();

  // 幅320〜1440・WCAG（入力した状態で）
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await set('年齢', String(band.min)); await set('握力', grip); await set('四肢骨格筋量', asm); await set('身長', '200'); await set('体重', light);
    await page.getByRole('radio', { name: '男性' }).check();
    await page.getByRole('radio', { name: method }).check();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}px`).toBeLessThanOrEqual(0);
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(r.violations.map((v) => `${width}px: ${v.id} ${v.nodes[0]?.target}`)).toEqual([]);
  }
  // 基準ページの基準値の表の後から、ツールへ移れる
  await page.goto('/reference/sarcopenia/awgs-2025/');
  await expect(page.getByRole('link', { name: '計算ツールで判定する（AWGS 2025 サルコペニア判定）' })).toHaveAttribute('href', '/tools/awgs-2025/');
});

test.describe('AWGS tool without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('tool: AWGS 2025 inputs, the formula note and sources stay readable without JavaScript', async ({ page }) => {
    test.skip(specimen);
    const response = await page.goto('/tools/awgs-2025/');
    test.skip(response?.status() === 404, '公開の指示がまだない（確認用のビルドで実行する）');
    const rule = awgsRule();
    for (const label of ['年齢', '握力', '四肢骨格筋量', '身長', '体重']) await expect(page.getByLabel(label, { exact: true })).toBeVisible();
    await expect(page.getByText(rule.formula.text)).toBeVisible();
    await expect(page.getByText('結果の表示には JavaScript が必要です。')).toBeVisible();
    await expect(page.getByRole('link', { name: '基準の解説の基準値の表' })).toHaveAttribute('href', '/reference/sarcopenia/awgs-2025/#thresholds');
    await expect(page.locator('#sources a[href^="https://"]').first()).toBeVisible();
  });
});

