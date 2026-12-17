import { describe, expect, it } from 'vitest';
import { loadEditorialPublication } from '../../pipeline/editorial-publication.ts';
import {
  articleBasis, emphasisParts, figureCitations, figureTailHasText, splitFigureTail, figureCites, figureDefinition, figureFor, figureKey, figuredKeys,
  inlineFigureDefinitions, inlineFiguredKeys, inlineFiguresFor, type EditorialFigure,
} from '../../src/lib/editorial-figures.ts';

const pages = loadEditorialPublication().pages;
const articleOf = (key: string) => pages.find((p) => figureKey(p.article) === key)!.article;
// 冒頭の図表と本文の途中の図表のすべて
const definitions = () => [
  ...figuredKeys().map((key) => [key, figureDefinition(key)!] as const),
  ...inlineFiguredKeys().flatMap((key) => inlineFigureDefinitions(key).map((figure) => [key, figure as EditorialFigure] as const)),
];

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
      expect([figureFor(article), ...inlineFiguresFor(article)], id).toContain(figure);
      const cites = figureCites(figure);
      expect(cites.length, id).toBeGreaterThan(0);
      for (const cite of cites) expect(figureCitations(article, cite).length, `${id} p${cite.p}`).toBeGreaterThan(0);
    }
  });

  it.skipIf(pages.length === 0)('hide a figure once its article text changes', () => {
    const article = articleOf('malnutrition-glim');
    const revised = { ...article, paragraphs: article.paragraphs.map((p, i) => (i === 1 ? { ...p, text: `${p.text}改訂。` } : p)) };
    expect(figureFor(revised)).toBeUndefined();
    const frailty = articleOf('frailty');
    expect(inlineFiguresFor(frailty)).toHaveLength(1);
    expect(inlineFiguresFor({ ...frailty, paragraphs: frailty.paragraphs.map((p, i) => (i === 16 ? { ...p, text: `${p.text}改訂。` } : p)) })).toEqual([]);
  });

  it.skipIf(pages.length === 0)('place figures inside the text only after the last paragraph of a headed section, with unique ids', () => {
    for (const key of inlineFiguredKeys()) {
      const article = articleOf(key);
      for (const figure of inlineFigureDefinitions(key)) {
        // 導入文（0番）より後の段落で、次の段落が見出しで始まるか本文の終わり（まとまりの途中に入れない）
        expect(figure.after, figure.id).toBeGreaterThan(0);
        expect(figure.after, figure.id).toBeLessThan(article.paragraphs.length);
        const next = article.paragraphs[figure.after + 1];
        expect(next === undefined || Boolean(next.heading), figure.id).toBe(true);
        // そのまとまりが本文の見出しで始まる（図表の見出し h3 が、導入文の直後や冒頭の図表の下に来ない）
        let start = figure.after;
        while (start > 0 && !article.paragraphs[start]!.heading) start -= 1;
        expect(start, `${figure.id}: 見出しのないまとまり`).toBeGreaterThan(0);
      }
    }
    const ids = definitions().map(([, figure]) => figure.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('set the width of the row header column only on tables whose rows all have headers', () => {
    for (const [id, figure] of definitions()) {
      if (figure.kind !== 'table' || figure.headerWidth === undefined) continue;
      // 行の見出しがない表（比べる表）は列を等分するので、見出しの列の幅を指定しない
      expect(figure.groups.every((group) => group.rows.every((row) => row.header !== undefined)), id).toBe(true);
    }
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

  // 日本語の語の切れ目は Node に入っている ICU の辞書で決まる。下の決まった値は Node 22・24 の ICU で確かめたもの。
  // 辞書が変わって外れたら、規則に沿った結果かを見て直す（規則そのものは下の全図表の試験で確かめる）
  it('keeps the end of a line with its citations: three characters in sentences, two in table cells, cut at word boundaries', () => {
    // 漢字・送り仮名の続きは5文字まで割らない（「聞／きます」「異／なります」にしない）
    expect(splitFigureTail('次を聞きます。', 3)).toEqual({ head: '次を', tail: '聞きます。' });
    expect(splitFigureTail('場面によって異なります。', 3).tail).toBe('異なります。');
    expect(splitFigureTail('共有します。', 3)).toEqual({ head: '', tail: '共有します。' });
    expect(splitFigureTail('練習を検討できます。', 3).tail).toBe('検討できます。');
    // 助詞で始まるなら、前の語も含めて送る（「BIA／で測定」「入口／にします。」にしない）
    expect(splitFigureTail('四肢骨格筋量をDXAまたはBIAで測定', 3).tail).toBe('BIAで測定');
    expect(splitFigureTail('評価の入口にします。', 3).tail).toBe('入口にします。');
    // 「やすい」「やすさ」は助詞ではないので、前の語を足さない
    expect(splitFigureTail('転びやすさ', 2).tail).toBe('やすさ');
    // 閉じ括弧は数えず、漢字の続きは割らない
    expect(splitFigureTail('（診断は低筋力と低筋量）', 2).tail).toBe('低筋量）');
    expect(splitFigureTail('Friedの表現型', 2).tail).toBe('表現型');
    // 英字の語は分けず、先頭の空白はまとまりの外に出す
    expect(splitFigureTail('CAM-ICU または ICDSC', 2)).toEqual({ head: 'CAM-ICU または ', tail: 'ICDSC' });
    expect(splitFigureTail('4AT', 2)).toEqual({ head: '', tail: '4AT' });
    // 8文字を超える語は後ろの文字だけをまとめ、行頭に置けない小さい仮名では始めない
    expect(splitFigureTail('Comprehensive', 3)).toEqual({ head: 'Comprehens', tail: 'ive' });
    expect(splitFigureTail('リハビリテーション', 2).tail).not.toMatch(/^[ァィゥェォッャュョー]/u);
    // 句読点だけの文末は文字としてまとめない（強調の後の「。」は、禁則の効く折り返しに任せる）
    expect(splitFigureTail('。', 3)).toEqual({ head: '', tail: '。' });
    expect(figureTailHasText('。')).toBe(false);
    expect(figureTailHasText('！')).toBe(false);
    // 半角の閉じ括弧・句点も文字に数えず、語の途中で切らない
    expect(splitFigureTail('(NICE).', 2)).toEqual({ head: '(', tail: 'NICE).' });
    expect(figureTailHasText('ます。')).toBe(true);
  });

  it('splits every figure text into a head and a short tail', () => {
    const visible = (t: string) => Array.from(t.replace(/[）」』〕】〉》］｝。、・：；！？…‥)\].,:;!?\s]/gu, '')).length;
    for (const [, figure] of definitions()) {
      for (const text of figureTexts(figure)) {
        for (const min of [2, 3]) {
          const { head, tail } = splitFigureTail(text, min);
          expect(head + tail).toBe(text);
          expect(Array.from(tail).length).toBeLessThanOrEqual(8);
          if (visible(text) >= min) expect(visible(tail)).toBeGreaterThanOrEqual(min);
          if (head.trim()) expect(tail).not.toMatch(/^[\sぁぃぅぇぉっゃゅょァィゥェォッャュョー）」』〕】〉》］｝。、・：；！？…‥)\].,:;!?]/u);
        }
      }
    }
  });
});
