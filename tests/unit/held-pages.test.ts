import { describe, expect, it } from 'vitest';
import { assertSource, loadEditorialPublication } from '../../pipeline/editorial-publication';
import { findPage, pagePath } from '../../pipeline/reference/catalog';
import { editorialForVerify } from '../../scripts/verify-public-build';
import { EWGSOP2 } from '../../src/lib/guides/ewgsop2';
import { kclRead } from '../../src/lib/guides/kcl';
import { HELD_GUIDES, HELD_PAGES } from '../../src/lib/held-pages';
import { referenceGuide, type ReferenceGuide } from '../../src/lib/reference-guide';

const published = editorialForVerify();
const sources = loadEditorialPublication().sources;
const find = (slug: string) => [...published, ...HELD_PAGES].find((p) => p.article.slug === slug);
const guide = (slug: string): ReferenceGuide => referenceGuide({ page: find(slug)!, rule: undefined, find, held: true })!;
const plain = (g: ReferenceGuide, table: string, row: string) => g.tables.find((t) => t.id === table)!.rows.find((r) => r.label === row)!.cells.map((c) => c.map((l) => l.text.replaceAll('**', '')).join(' '));

describe('公開を保留している原稿（KCL・MNA-SF・Fried・EWGSOP2・Barthel Index）', () => {
  it('確認用のビルドを指定しなければ、早見表も新しいページも出ない', () => {
    expect([...HELD_GUIDES].sort()).toEqual(['barthel-index', 'fried-phenotype', 'kihon-checklist', 'mna-sf-scope', 'sarcopenia-ewgsop2']);
    for (const slug of HELD_GUIDES) expect(referenceGuide({ page: find(slug)!, rule: undefined, find }), slug).toBeUndefined();
    for (const p of HELD_PAGES) {
      expect(published.some((x) => x.path === p.path || x.article.slug === p.article.slug)).toBe(false);
      expect(pagePath(findPage(p.article.reference_id!)!)).toBe(p.path);
      for (const s of p.article.related_slugs) expect(find(s), s).toBeDefined();
    }
  });
  it('出典がそろい、使わない出典がなく、リンク先のページがある', () => {
    for (const slug of HELD_GUIDES) {
      const g = guide(slug);
      const lines = [g.conclusion, ...g.tables.flatMap((t) => t.rows.flatMap((r) => r.cells.flat())), ...g.notes, ...g.cases.examples, ...g.sections.flatMap((s) => s.blocks.flatMap((b) => b.lines))];
      const cited = [...lines, ...find(slug)!.article.paragraphs].flatMap((l) => l.citations ?? []);
      const added = new Set(g.sources.map((s) => s.source_id));
      for (const s of g.sources) { assertSource(s); expect(cited.some((c) => c.source_id === s.source_id), s.source_id).toBe(true); }
      for (const c of cited) { expect(added.has(c.source_id) || sources.has(c.source_id), c.source_id).toBe(true); expect(c.locator).not.toBe(''); }
      for (const n of g.next) expect(find(n), n).toBeDefined();
      for (const h of Object.keys(g.headingIds)) expect(find(slug)!.article.paragraphs.some((p) => p.heading === h), h).toBe(true);
    }
  });
  it('KCL は行政の基準と総点を分けて読む', () => {
    expect(kclRead({ counts: { motor: 1, oral: 2 }, weeklyOuting: true })).toEqual({ total: 3, broad: 3, admin: ['口腔'], band: 'ロバスト（健常）' });
    expect(kclRead({ counts: { motor: 2 }, weeklyOuting: true }).admin).toEqual([]);
    expect(kclRead({ counts: { motor: 3 }, weeklyOuting: true }).admin).toEqual(['運動器']);
    expect(kclRead({ counts: { nutrition: 1, mood: 1 }, weeklyOuting: true }).admin).toEqual([]);
    expect(kclRead({ counts: { home: 1 }, weeklyOuting: false }).admin).toEqual(['閉じこもり']);
    expect(kclRead({ counts: { memory: 1 }, weeklyOuting: true }).admin).toEqual(['認知']);
    expect(kclRead({ counts: { daily: 5, motor: 2, nutrition: 1, oral: 1, home: 1 }, weeklyOuting: true }).admin).toEqual(['うつを除く20項目']);
    expect([3, 4, 7, 8].map((n) => kclRead({ counts: { daily: Math.min(n, 5), motor: Math.max(0, n - 5) }, weeklyOuting: true }).band)).toEqual(['ロバスト（健常）', 'プレフレイル', 'プレフレイル', 'フレイル']);
    expect(() => kclRead({ counts: { nutrition: 3 }, weeklyOuting: true })).toThrow();
  });
  it('EWGSOP2 は原著 Table 3 の値で、女性の ASM/身長² は訂正後の 5.5', () => {
    const g = guide('sarcopenia-ewgsop2');
    expect(plain(g, 'quick-cutoffs', '筋力：握力')).toEqual(['27 kg未満', '16 kg未満']);
    expect(plain(g, 'quick-cutoffs', '筋力：椅子立ち上がり5回')[0]).toBe('15秒を超える');
    expect(plain(g, 'quick-cutoffs', '筋量：ASM')).toEqual(['20 kg未満', '15 kg未満']);
    expect(plain(g, 'quick-cutoffs', '筋量：ASM/身長²')).toEqual(['7.0 kg/m²未満', '5.5 kg/m²未満']);
    expect(plain(g, 'quick-cutoffs', '機能：歩行速度')[0]).toBe('0.8 m/s以下');
    expect(plain(g, 'quick-cutoffs', '機能：SPPB')[0]).toBe('8点以下');
    expect(plain(g, 'quick-cutoffs', '機能：TUG')[0]).toBe('20秒以上');
    expect(plain(g, 'quick-awgs', '握力（男性・女性）')[1]).toBe('28・18 kg未満（65歳以上）');
    expect(JSON.stringify(g.tables)).not.toContain(EWGSOP2.index.before);
  });
  it('MNA-SF の3区分は原著の本文のとおりで、GLIM の診断と分ける', () => {
    const g = guide('mna-sf-scope');
    expect(g.tables[0]!.rows.map((r) => [r.label, r.cells[0]![0]!.text.replaceAll('**', '')])).toEqual([['12〜14', '栄養状態は良好'], ['8〜11', '低栄養のおそれ'], ['0〜7', '低栄養（スクリーニングの区分）']]);
    expect(g.conclusion.text).toContain('GLIMの低栄養とは診断できません');
  });
  it('Fried の原法と J-CHS 2020 を並べ、J-CHS の文は公開済みの判定の流れのまま', () => {
    const { flow } = find('frailty-j-chs-2020')!.article;
    const rows = guide('fried-phenotype').tables.find((t) => t.id === 'quick-items')!.rows;
    // 原著の付録（p. M156）：初回と追跡時で条件が違い、どちらも意図しない減少
    const weight = rows.find((r) => r.label === '体重減少')!.cells[0]![0]!;
    expect(weight.text).toBe('初回は、過去1年の意図しない減少が10ポンド（約4.5 kg）超。追跡時は、前年の実測体重から意図せず5%以上減少');
    expect(weight.citations).toEqual([{ source_id: 'FRIED', locator: '付録（Appendix）p. M156' }]);
    expect(rows.map((r) => r.cells[1]![0]!.text).sort()).toEqual(flow!.items.map((i) => i.lines[0]!.text).sort());
  });
  it('原票の質問、動作ごとの配点、入力欄を載せない', () => {
    const all = JSON.stringify([...HELD_GUIDES].map((s) => [guide(s), find(s)!.article]));
    // 基本チェックリストの質問文と、CES-D・MNA-SF の質問文の断片
    expect(all).not.toMatch(/していますか|ありますか|気になりますか|おっくうに|役に立つ人間|everything I did|get going|Has food intake/);
    // Barthel Index の動作ごとの点（例の合計点は「65/100」の形だけ）
    const bi = JSON.stringify(guide('barthel-index'));
    expect(bi).not.toMatch(/(?:食事|移乗|整容|トイレ|入浴|歩行|階段|更衣|排便|排尿)[^。」]{0,6}(?:0|5|10|15)点/);
    expect(all).not.toMatch(/<(?:input|select|form)/);
  });
});
