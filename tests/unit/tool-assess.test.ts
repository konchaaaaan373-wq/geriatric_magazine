import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadEditorialPublication } from '../../pipeline/editorial-publication.ts';
import { JCHS_TOOL, approvalFor, loadToolRelease, ruleFromFlow } from '../../pipeline/tools/publication.ts';
import { assess, parseBands, summaryLine, transcript, type Answer } from '../../src/lib/tool-assess.ts';

const reference = loadEditorialPublication().pages.find((p) => p.path === JCHS_TOOL.referencePath)!;
const rule = ruleFromFlow(JCHS_TOOL.id, JCHS_TOOL.logic, reference.article);
const answers = (met: number, notMet: number, total = 5): Answer[] => Array.from({ length: total }, (_, i) => (i < met ? 'met' : i < met + notMet ? 'not-met' : 'unassessed'));

describe('計算ツール：J-CHS 2020 の決まり（公開済みの基準ページから作る）', () => {
  it('項目と区分は基準ページの「判定の流れ」と同じ（値を書き写していない）', () => {
    expect(rule.items.map((i) => i.label)).toEqual(reference.article.flow!.items.map((i) => i.label));
    expect(rule.results.map((r) => [r.label, r.text])).toEqual(reference.article.flow!.results.map((r) => [r.label, r.line.text]));
    expect(rule.bands.map((b) => [b.min, b.max])).toEqual([[0, 0], [1, 2], [3, 5]]);
  });

  it('区分の境目：すべて評価済みなら、該当数 0〜5 がそれぞれ一つの区分に決まる', () => {
    const labels = rule.bands.map((b) => b.label);
    const of = (met: number) => assess(rule.bands, answers(met, 5 - met)).band?.label;
    expect([0, 1, 2, 3, 4, 5].map(of)).toEqual([labels[0], labels[1], labels[1], labels[2], labels[2], labels[2]]);
  });

  it('未評価は非該当として数えない：区分が分かれるときは保留し、候補を示す', () => {
    const none = assess(rule.bands, answers(0, 0));
    expect(none.band).toBeNull();
    expect(none.candidates).toHaveLength(3);
    // 該当0・非該当4・未評価1：0項目か1項目かで区分が分かれる
    const edge = assess(rule.bands, answers(0, 4));
    expect([edge.min, edge.max, edge.band]).toEqual([0, 1, null]);
    expect(edge.candidates.map((b) => b.label)).toEqual(rule.bands.slice(0, 2).map((b) => b.label));
    // 該当2・未評価1：2項目か3項目かで分かれる
    expect(assess(rule.bands, answers(2, 2)).band).toBeNull();
    // 該当1・非該当3・未評価1：1項目でも2項目でも同じ区分
    expect(assess(rule.bands, answers(1, 3)).band?.label).toBe(rule.bands[1]!.label);
    // 該当3・未評価2：3〜5項目のどれでも同じ区分
    expect(assess(rule.bands, answers(3, 0)).band?.label).toBe(rule.bands[2]!.label);
  });

  it('結果の文と転記用テキスト：未評価・保留をそのまま書く', () => {
    expect(summaryLine(assess(rule.bands, answers(0, 0)), 5)).toBe('まだ選ばれていません');
    expect(summaryLine(assess(rule.bands, answers(2, 3)), 5)).toBe(`該当 2 / 5 項目：${rule.bands[1]!.label}`);
    expect(summaryLine(assess(rule.bands, answers(2, 1)), 5)).toBe(`該当 2 / 5 項目（未評価 2 項目）：判定保留（${rule.bands[1]!.label}または${rule.bands[2]!.label}）`);
    expect(summaryLine(assess(rule.bands, answers(3, 0)), 5)).toBe(`該当 3 / 5 項目（未評価 2 項目）：${rule.bands[2]!.label}`);
    const text = transcript({ title: 'T', labels: rule.items.map((i) => i.label), answers: answers(1, 1), bands: rule.bands, footer: ['F'] });
    const [a, b, c, d, e] = rule.items.map((i) => i.label);
    expect(text.split('\n')).toEqual(['T', expect.stringContaining('判定保留'), `該当：${a}`, `非該当：${b}`, `未評価：${c}、${d}、${e}`, 'F']);
  });

  it('区分の書き方が読めない・0〜項目数を覆わないときは止める（推測で補わない）', () => {
    const r = (label: string, text: string) => ({ label, text });
    expect(() => parseBands([r('A', '0項目'), r('B', '1項目以上')], 5)).toThrow(/読めません/);
    expect(() => parseBands([r('A', '0項目'), r('B', '2〜5項目')], 5)).toThrow(/続いていません/);
    expect(() => parseBands([r('A', '0項目'), r('B', '1〜4項目')], 5)).toThrow(/覆っていません/);
    expect(() => parseBands([r('A', '0〜2項目'), r('B', '2〜5項目')], 5)).toThrow(/続いていません/);
    expect(parseBands([r('B', '1〜5項目'), r('A', '0項目')], 5)).toEqual([{ label: 'B', min: 1, max: 5 }, { label: 'A', min: 0, max: 0 }]);
  });
});

describe('計算ツール：公開の記録（ADR-0020）', () => {
  const write = (body: unknown) => { const f = join(mkdtempSync(join(tmpdir(), 'tool-release-')), 'release.json'); writeFileSync(f, JSON.stringify(body)); return f; };

  it('公開の指示は、いまの決まりの指紋と一致するときだけ有効', () => {
    const ok = { id: rule.id, rule_sha256: rule.sha256, approved_on: '2026-12-17' };
    expect(approvalFor([ok], rule)).toEqual(ok);
    expect(approvalFor([{ ...ok, rule_sha256: '0'.repeat(64) }], rule)).toBeUndefined();
    expect(approvalFor([{ ...ok, id: 'other' }], rule)).toBeUndefined();
    expect(approvalFor([], rule)).toBeUndefined();
  });

  it('基準ページの文か数え方が変わると指紋が変わる（古い指示では公開されない）', () => {
    const article = structuredClone(reference.article);
    article.flow!.items[0]!.lines[0]!.text += '（改訂）';
    expect(ruleFromFlow(JCHS_TOOL.id, JCHS_TOOL.logic, article).sha256).not.toBe(rule.sha256);
    expect(ruleFromFlow(JCHS_TOOL.id, 'count-bands/2', reference.article).sha256).not.toBe(rule.sha256);
    // 出典の箇所の書き方だけが変わっても、計算の決まりは同じ
    const cited = structuredClone(reference.article);
    cited.flow!.items[0]!.lines[0]!.citations[0]!.locator += ' ';
    expect(ruleFromFlow(JCHS_TOOL.id, JCHS_TOOL.logic, cited).sha256).toBe(rule.sha256);
  });

  it('記録の形が違えば止める。ファイルがなければ公開の指示なし', () => {
    expect(loadToolRelease(join(tmpdir(), 'no-such-tool-release.json'))).toEqual([]);
    expect(loadToolRelease(write({ schema: 'owner-tool-publication/1', tools: [] }))).toEqual([]);
    expect(() => loadToolRelease(write({ schema: 'x', tools: [] }))).toThrow();
    expect(() => loadToolRelease(write({ schema: 'owner-tool-publication/1', tools: [{ id: 'j-chs-2020', rule_sha256: 'abc', approved_on: '2026-12-17' }] }))).toThrow();
  });

  it('リポジトリの公開の記録は、いまの決まりと一致するものだけ（古い指紋を残さない）', () => {
    // この試験は J-CHS の記録を見る。ほかのツールの記録は、それぞれの試験で自分の決まりと照合する
    for (const t of loadToolRelease().filter((r) => r.id === JCHS_TOOL.id)) expect(approvalFor([t], rule), t.id).toBeDefined();
  });
});
