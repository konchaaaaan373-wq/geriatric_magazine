import { describe, expect, it } from 'vitest';
import { loadEditorialPublication } from '../../pipeline/editorial-publication.ts';
import {
  articleBasis, emphasisParts, figureCitations, figureCites, figureDefinition, figureFor, figuredReferenceIds, type EditorialFigure,
} from '../../src/lib/editorial-figures.ts';

const pages = loadEditorialPublication().pages;
const articleOf = (id: string) => pages.find((p) => p.article.reference_id === id)!.article;
const definitions = () => figuredReferenceIds().map((id) => [id, figureDefinition(id)!] as const);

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

// 数字を一語ずつ取り出す（全角は半角にそろえ、小数は一語として扱う）。
const numbersIn = (text: string) =>
  text.replace(/[０-９．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).match(/[0-9]+(?:\.[0-9]+)?/g) ?? [];

describe('editorial figures', () => {
  it.skipIf(pages.length === 0)('attach to the published first edition they were made from and cite only its paragraphs', () => {
    for (const [id, figure] of definitions()) {
      const article = articleOf(id);
      expect(article, id).toBeDefined();
      // 本文が改訂されたら、図表を本文に合わせて見直してから basis を更新する。
      expect(figure.basis, `${id}: 本文が図表の作成時から変わった`).toBe(articleBasis(article));
      expect(figureFor(article), id).toBe(figure);
      const cites = figureCites(figure);
      expect(cites.length, id).toBeGreaterThan(0);
      for (const cite of cites) expect(figureCitations(article, cite).length, `${id} p${cite.p}`).toBeGreaterThan(0);
    }
  });

  it.skipIf(pages.length === 0)('hide a figure once its article text changes', () => {
    const article = articleOf('malnutrition-glim');
    const revised = { ...article, paragraphs: article.paragraphs.map((p, i) => (i === 1 ? { ...p, text: `${p.text}改訂。` } : p)) };
    expect(figureFor(revised)).toBeUndefined();
  });

  it.skipIf(pages.length === 0)('add no number that the published text does not already state', () => {
    for (const [id, figure] of definitions()) {
      const article = articleOf(id);
      const stated = new Set(numbersIn([article.title, ...article.paragraphs.map((p) => p.text)].join('\n')));
      // 「1つ以上」「4つの領域」のような数え方は除き、残った数字は本文に同じ数としてあるものだけを許す。
      const used = numbersIn(figureTexts(figure).join('\n').replace(/[0-9０-９]+つ/g, ''));
      for (const n of used) expect(stated.has(n), `${id}: ${n}`).toBe(true);
    }
    expect(numbersIn('BMI 18.5未満、2019年')).toEqual(['18.5', '2019']);
  });

  it('states how conditions join in words and balances the emphasis marks', () => {
    for (const [id, figure] of definitions()) {
      for (const text of figureTexts(figure)) expect(text.split('**').length % 2, `${id}: ${text}`).toBe(1);
      const decisions = figure.kind === 'criteria' ? [figure.criteria.decision]
        : figure.kind === 'steps' ? figure.steps.map((s) => s.criteria?.decision) : [];
      for (const decision of decisions.filter((d) => d !== undefined)) expect(decision.condition, id).toMatch(/両方|いずれか|すべて/);
    }
    expect(emphasisParts('低筋量 **かつ** 低筋力')).toEqual([
      { text: '低筋量 ', strong: false }, { text: 'かつ', strong: true }, { text: ' 低筋力', strong: false },
    ]);
    const glim = figureDefinition('malnutrition-glim')!;
    expect(glim.kind === 'steps' && glim.steps.map((s) => s.heading)).toEqual(['栄養リスクのスクリーニング', '診断条件', '重症度評価']);
    expect(glim.kind === 'steps' && glim.steps[1]!.criteria!.groups.map((g) => g.qualifier)).toEqual(['いずれか1つ以上', 'いずれか1つ以上']);
    expect(figureDefinition('constructor')).toBeUndefined();
  });
});
