import { describe, expect, it } from 'vitest';
import { loadEditorialPublication } from '../../pipeline/editorial-publication.ts';
import { emphasisParts, figureCitations, figureCites, figureFor, figuredReferenceIds, type EditorialFigure } from '../../src/lib/editorial-figures.ts';

const pages = loadEditorialPublication().pages;

// 図表に出てくる文字列（見出し・項目・注記）をすべて集める。
function figureTexts(figure: EditorialFigure): string[] {
  const texts = [figure.title, figure.lead?.text, ...(figure.notes ?? []).flatMap((n) => [n.label, n.text, ...(n.items ?? [])])];
  const criteria = (c?: { groups: { label: string; qualifier?: string; items?: string[] }[]; decision?: { condition: string; result: string } }) =>
    c ? [...c.groups.flatMap((g) => [g.label, g.qualifier, ...(g.items ?? [])]), c.decision?.condition, c.decision?.result] : [];
  if (figure.kind === 'steps') texts.push(...figure.steps.flatMap((s) => [s.heading, s.lead?.text, ...criteria(s.criteria), ...(s.lines ?? []).map((l) => l.text)]));
  if (figure.kind === 'criteria') texts.push(...criteria(figure.criteria), ...(figure.lines ?? []).map((l) => l.text));
  if (figure.kind === 'table') texts.push(...figure.columns, ...figure.groups.flatMap((g) => [g.label, ...g.rows.flatMap((r) => [r.header, ...r.cells.map((c) => c.text)])]));
  return texts.filter((t): t is string => typeof t === 'string');
}

describe('editorial figures', () => {
  it.skipIf(pages.length === 0)('attach to published first editions and cite only their paragraphs', () => {
    for (const id of figuredReferenceIds()) {
      const page = pages.find((p) => p.article.reference_id === id);
      expect(page, id).toBeDefined();
      const figure = figureFor(page!.article)!;
      const cites = figureCites(figure);
      expect(cites.length, id).toBeGreaterThan(0);
      for (const cite of cites) expect(figureCitations(page!.article, cite).length, `${id} p${cite.p}`).toBeGreaterThan(0);
    }
  });

  it.skipIf(pages.length === 0)('add no number that the published text does not already state', () => {
    for (const id of figuredReferenceIds()) {
      const { article } = pages.find((p) => p.article.reference_id === id)!;
      const body = [article.title, ...article.paragraphs.map((p) => p.text)].join('\n');
      // 「1つ以上」「4つの領域」のような数え方は除き、残った数字は本文にあるものだけを許す。
      const numbers = figureTexts(figureFor(article)!).join('\n').replace(/[0-9０-９]+つ/g, '').match(/[0-9０-９]+/g) ?? [];
      for (const n of numbers) expect(body, `${id}: ${n}`).toContain(n);
    }
  });

  it('marks the joining condition in words and balances the emphasis marks', () => {
    for (const id of figuredReferenceIds()) {
      const page = { reference_id: id } as never;
      const texts = figureTexts(figureFor(page)!);
      for (const text of texts) expect(text.split('**').length % 2, `${id}: ${text}`).toBe(1);
    }
    expect(emphasisParts('低筋量 **かつ** 低筋力')).toEqual([
      { text: '低筋量 ', strong: false }, { text: 'かつ', strong: true }, { text: ' 低筋力', strong: false },
    ]);
    const glim = figureFor({ reference_id: 'malnutrition-glim' } as never)!;
    expect(glim.kind === 'steps' && glim.steps.map((s) => s.heading)).toEqual(['栄養リスクのスクリーニング', '診断条件', '重症度評価']);
  });
});
