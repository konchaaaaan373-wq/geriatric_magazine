import { describe, expect, it } from 'vitest';
import { loadEditorialPublication } from '../../pipeline/editorial-publication.ts';
import { HOME_TOOL_LIMIT, TOOL_CATALOG, calculatorsPending, homeTools, orderTools, toolPreview, type ToolEntry } from '../../src/lib/tools.ts';

const pages = loadEditorialPublication().pages;
const articleAt = (path: string) => pages.find((p) => p.path === path)?.article;
const flat = (parts: { text: string }[]) => parts.map((p) => p.text).join('');

describe('トップの「臨床で使えるツール」', () => {
  it('公開されているページのあるものだけを、掲載の順で上限まで並べる', () => {
    const many: ToolEntry[] = Array.from({ length: 6 }, (_, i) => ({ id: `t${i}`, kind: 'figure', name: `T${i}`, summary: '', path: `/t/${i}/` }));
    expect(homeTools((p) => p !== '/t/1/', many).map((t) => t.id)).toEqual(['t0', 't2', 't3', 't4']);
    expect(homeTools(() => true, many)).toHaveLength(HOME_TOOL_LIMIT);
    expect(homeTools(() => false)).toEqual([]);
  });

  it('未公開の計算ツールは出さず、「準備中」の対象になる', () => {
    const calc: ToolEntry = { id: 'c', kind: 'calculator', name: 'C', summary: '', path: '/tools/c/' };
    const catalog = [...TOOL_CATALOG, calc];
    const published = (p: string) => p !== calc.path;
    expect(homeTools(published, catalog).some((t) => t.kind === 'calculator')).toBe(false);
    expect(calculatorsPending(published, catalog)).toBe(true);
    expect(calculatorsPending(() => true, catalog)).toBe(false);
  });

  it('入力して使う計算ツールを先に、図解・評価項目・比較表を後に並べる（同じ種類の中は掲載の順。2026-12-18）', () => {
    const calcs: ToolEntry[] = ['c1', 'c2'].map((id) => ({ id, kind: 'calculator', name: id, summary: '', path: `/tools/${id}/` }));
    const catalog = [...TOOL_CATALOG, ...calcs];
    expect(homeTools(() => true, catalog).map((t) => t.id)).toEqual(['c1', 'c2', ...TOOL_CATALOG.slice(0, HOME_TOOL_LIMIT - 2).map((t) => t.id)]);
    expect(orderTools(catalog).map((t) => t.id)).toEqual(['c1', 'c2', ...TOOL_CATALOG.map((t) => t.id)]);
  });

  it('いまの目録は、公開中の編集初版のページだけを指す（計算ツールはまだ載せていない）', () => {
    expect(new Set(TOOL_CATALOG.map((t) => t.id)).size).toBe(TOOL_CATALOG.length);
    for (const t of TOOL_CATALOG) expect(articleAt(t.path), t.path).toBeDefined();
    expect(TOOL_CATALOG.filter((t) => t.kind === 'calculator')).toEqual([]);
  });

  it('プレビューは公開済みの図表にある名前だけで作る（基準値・新しい語を足さない）', () => {
    const jchs = articleAt('/reference/frailty/j-chs-2020/')!;
    const pj = toolPreview(jchs);
    expect(pj).toEqual({ kind: 'items', items: jchs.flow!.items.map((i) => i.label), note: null, outcomes: jchs.flow!.results.map((r) => r.label) });
    // 項目の基準値（kg・m/s など）はトップに写さない
    expect(JSON.stringify(pj)).not.toMatch(/\d/);

    const awgs = toolPreview(articleAt('/reference/sarcopenia/awgs-2025/')!);
    expect(awgs).toEqual({ kind: 'items', items: ['低筋力', '低筋量'], note: '両方を満たす場合', outcomes: ['サルコペニアと診断'] });

    const editions = toolPreview(articleAt('/reference/sarcopenia/awgs-2025-2019-2014/')!);
    expect(editions?.kind).toBe('rows');
    if (editions?.kind !== 'rows') return;
    expect(editions.rows.map((r) => r.header)).toEqual(['2014年版・2019年版', '2025年版']);
    expect(editions.rows.map((r) => r.cells.map(flat))).toEqual([['低筋量 ＋（低筋力 または 身体機能低下）'], ['低筋量 かつ 低筋力']]);
  });

  it('図表を出さない解説（本文が改訂されたときなど）はプレビューなし', () => {
    const awgs = articleAt('/reference/sarcopenia/awgs-2025/')!;
    const revised = { ...awgs, paragraphs: awgs.paragraphs.map((p, i) => (i === 0 ? { ...p, text: `${p.text}（改訂）` } : p)) };
    expect(toolPreview(revised)).toBeNull();
  });
});
