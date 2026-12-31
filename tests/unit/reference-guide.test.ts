import { describe, expect, it } from 'vitest';
import { loadEditorialPublication } from '../../pipeline/editorial-publication';
import { AWGS_TOOL, JCHS_TOOL, ruleForTool } from '../../pipeline/tools/publication';
import { referenceGuide, type ReferenceGuide } from '../../src/lib/reference-guide';
import { lossPercent } from '../../src/lib/guides/glim';

const pub = loadEditorialPublication()!;
const find = (slug: string) => pub.pages.find((p) => p.article.slug === slug);
const guide = (slug: string): ReferenceGuide => {
  const page = find(slug)!;
  return referenceGuide({ page, rule: slug === 'frailty-j-chs-2020' ? ruleForTool(JCHS_TOOL, page) ?? undefined : undefined, find })!;
};
const SLUGS = ['frailty-j-chs-2020', 'glim-diagnosis', 'clinical-frailty-scale'];
const cells = (g: ReferenceGuide, table: string, row: string) => g.tables.find((t) => t.id === table)!.rows.find((r) => r.label === row)!.cells.map((c) => c.map((l) => l.text.replaceAll('**', '')).join(' '));

describe('J-CHS・GLIM・CFS の早見表と補足', () => {
  it('対象は3ページだけで、AWGS 2025 は別の仕組みのまま', () => {
    expect(pub.pages.filter((p) => SLUGS.includes(p.article.slug))).toHaveLength(3);
    expect(referenceGuide({ page: find('sarcopenia-awgs-2025') ?? find('sarcopenia')!, rule: undefined, find })).toBeUndefined();
    expect(AWGS_TOOL.kind).toBe('threshold');
  });
  it('出典は初版・改訂の一覧か、この補足で加えたものだけ。次に読む解説は公開中のもの', () => {
    for (const slug of SLUGS) {
      const g = guide(slug);
      const known = new Set([...pub.sources.keys(), ...g.sources.map((s) => s.source_id)]);
      const lines = [g.conclusion, ...g.tables.flatMap((t) => t.rows.flatMap((r) => r.cells.flat())), ...g.notes, ...g.cases.examples, ...g.sections.flatMap((s) => s.blocks.flatMap((b) => b.lines))];
      const cited = lines.flatMap((l) => l.citations ?? []);
      expect(cited.length).toBeGreaterThan(8);
      for (const c of cited) { expect(known.has(c.source_id), c.source_id).toBe(true); expect(c.locator).not.toBe(''); }
      for (const s of g.sources) { expect(cited.some((c) => c.source_id === s.source_id), s.source_id).toBe(true); expect(pub.sources.has(s.source_id)).toBe(false); }
      for (const n of g.next) expect(find(n), n).toBeDefined();
    }
  });
  it('J-CHS は判定の流れの文と区分をそのまま並べ、未評価を非該当に数えない', () => {
    const g = guide('frailty-j-chs-2020');
    const { flow } = find('frailty-j-chs-2020')!.article;
    expect(g.tables[0]!.rows.map((r) => [r.label, r.cells[0]![0]!.text.replaceAll('**', '')])).toEqual(flow!.items.map((i) => [i.label, i.lines[0]!.text]));
    expect(g.tables[1]!.rows.map((r) => [r.label, r.cells[0]![0]!.text])).toEqual([['0項目', 'ロバスト（健常）'], ['1〜2項目', 'プレフレイル'], ['3〜5項目', 'フレイル']]);
    expect(g.cases.examples.slice(2).map((e) => e.result)).toEqual(['該当 2 / 5 項目（未評価 1 項目）：判定保留（プレフレイルまたはフレイル）', '該当 3 / 5 項目（未評価 1 項目）：フレイル']);
  });
  it('GLIM の値は原著 Table 3・4 と2025年更新 Table 4・5 のとおりで、アジアの重症度の値を作らない', () => {
    const g = guide('glim-diagnosis');
    expect(cells(g, 'quick-phenotype', '体重減少')).toEqual(['6か月以内に5%超、または6か月を超える期間で10%超（意図しない減少）']);
    expect(cells(g, 'quick-phenotype', '低BMI（アジア）')).toEqual(['70歳未満 18.5未満、70歳以上 20未満']);
    expect(cells(g, 'quick-phenotype', '低BMI（アジア以外）')).toEqual(['70歳未満 20未満、70歳以上 22未満']);
    expect(cells(g, 'quick-etiology', '摂取・吸収の低下')[0]).toContain('50%以下が1週間を超えて');
    expect(cells(g, 'quick-etiology', '摂取・吸収の低下')[0]).toContain('2週間を超えて');
    expect(cells(g, 'quick-severity', '体重減少（6か月以内）')).toEqual(['5〜10%', '10%超']);
    expect(cells(g, 'quick-severity', '体重減少（6か月を超える期間）')).toEqual(['10〜20%', '20%超']);
    expect(cells(g, 'quick-severity', 'BMI（原著の値）')).toEqual(['70歳未満 20未満、70歳以上 22未満', '70歳未満 18.5未満、70歳以上 20未満']);
    expect(cells(g, 'quick-severity', 'BMI（アジア）')).toEqual(['合意された値なし', '合意された値なし']);
    // 施設の例の値は、共通の基準ではないという説明の中だけに出す
    expect(JSON.stringify([g.tables, g.notes, g.cases])).not.toMatch(/17\.[08]/);
    expect(lossPercent(60, 57)).toBeCloseTo(5, 10);
  });
  it('GLIM は重症度を診断の後に判定することと、ちょうど5%の扱いを注記する', () => {
    expect(guide('glim-diagnosis').notes.map((n) => n.text)).toContain('重症度は、診断が成立した後に判定します。6か月以内の体重減少がちょうど5%なら、体重減少による診断条件は満たしません。');
  });
  it('CFS の利用条件は、申請した非商用の利用に限って通常無償と書く', () => {
    const text = JSON.stringify(guide('clinical-frailty-scale'));
    expect(text).not.toContain('無料');
    expect(text.match(/無償/g)).toHaveLength(1);
    expect(text).toContain('通常無償とされているのは、申請した非商用の利用です');
  });
  it('CFS は段階の名前・定義・点数の例を載せない', () => {
    const text = JSON.stringify(guide('clinical-frailty-scale'));
    expect(text).not.toMatch(/Very Fit|Managing Well|Vulnerable|Living with|Terminally|レベル ?\d|CFS ?[1-9](?!\d)|[1-9]点|段階[1-9]/);
    expect(text).toContain('https://www.dal.ca/sites/gmr/our-tools/clinical-frailty-scale.html');
  });
});
