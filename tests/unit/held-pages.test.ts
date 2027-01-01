import { describe, expect, it } from 'vitest';
import { assertSource, loadEditorialPublication } from '../../pipeline/editorial-publication';
import { findPage, pagePath } from '../../pipeline/reference/catalog';
import { editorialForVerify } from '../../scripts/verify-public-build';
import { EWGSOP2 } from '../../src/lib/guides/ewgsop2';
import { KIDNEY_NUTRITION_ARTICLES, KIDNEY_NUTRITION_FIGURES, KIDNEY_NUTRITION_SOURCES } from '../../src/lib/guides/kidney-nutrition';
import { articleBasis, figureCitations, figureCites } from '../../src/lib/editorial-figures';
import { bmi, calculate } from '../../src/lib/measure';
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
      expect(p.path).toBe(p.article.reference_id === null ? `/articles/${p.article.slug}/` : pagePath(findPage(p.article.reference_id)!));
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
  describe('腎機能・栄養の読み物4本', () => {
    const [kidney, belt, eating, two] = KIDNEY_NUTRITION_ARTICLES;
    const body = (a: typeof kidney) => a!.paragraphs.map((p) => `${p.heading ?? ''}${p.text}`).join('\n');
    const row = (...args: Parameters<typeof calculate>) => calculate(...args).rows[0]!.value;
    it('主張ごとに出典と確認箇所があり、使わない出典がなく、表は本文と同じ引用に付く', () => {
      const cited = KIDNEY_NUTRITION_ARTICLES.flatMap((a) => a.paragraphs.flatMap((p) => { expect(p.citations.length, p.text).toBeGreaterThan(0); return p.citations; }));
      for (const s of KIDNEY_NUTRITION_SOURCES) { assertSource(s); expect(cited.some((c) => c.source_id === s.source_id), s.source_id).toBe(true); }
      for (const c of cited) { expect(KIDNEY_NUTRITION_SOURCES.some((s) => s.source_id === c.source_id) || sources.has(c.source_id), c.source_id).toBe(true); expect(c.locator).not.toBe(''); }
      for (const [slug, figure] of Object.entries(KIDNEY_NUTRITION_FIGURES)) {
        const article = KIDNEY_NUTRITION_ARTICLES.find((a) => a.slug === slug)!;
        expect(figure.basis).toBe(articleBasis(article));
        expect(article.paragraphs[figure.after + 1]!.heading).not.toBeNull();
        for (const cite of figureCites(figure)) expect(figureCitations(article, cite).length).toBeGreaterThan(0);
      }
    });
    it('小柄な人の例：補正を外しても推算CCrにはならず、大小の順は体格で入れ替わる', () => {
      const text = body(kidney);
      for (const n of ['51.3', '1.27 m²', '37.7 mL/分', '33.1']) expect(text).toContain(n);
      expect(text).toContain('1分間にクレアチニンが取り除かれる血漿の量に換算した値');
      // 本文に書いた手計算（丸めた値どうし）でも同じ答えになる
      expect(((51.3 * 1.27) / 1.73).toFixed(1)).toBe('37.7');
      const big = { age: '65', sex: 'female', cr: '0.8', height: '160', weight: '60', actual: '60' };
      expect(Number(row('ccr-cockcroft-gault', big))).toBeGreaterThan(Number(calculate('egfr-cr', big).rows[1]!.value));
    });
    it('退院後の例：クレアチニンだけでeGFRが上がり、改善とは断定しない', () => {
      expect(belt!.paragraphs[0]!.text).toContain('61.9から81.5 mL/分/1.73 m²');
      expect(belt!.paragraphs.at(-1)!.text).toContain('両方が同時に起きていることもあります');
      expect(belt!.paragraphs.at(-1)!.text).toMatch(/^まだ、そうとは言えません/);
    });
    it('食事の例：動いたのは体重の分だけ', () => {
      expect(body(eating)).toContain('80.5から80.9');
      expect(body(eating)).toContain('80.532と80.949'); // 80.949 → 80.95 → 81.0 と二度丸めない
      expect((41.7 * 0.5) / 50).toBeCloseTo(0.42, 2);
      for (const n of ['181人', '2,474人', '5.2から161.4', '262人']) expect(body(eating)).toContain(n);
    });
    it('2通りのGNRI：56 kgと60 kgで分かれ、62 kgでは上限で一致する', () => {
      const cells = KIDNEY_NUTRITION_FIGURES[two!.slug]!;
      if (cells.kind !== 'table') throw new Error('表ではない');
      expect(cells.groups[0]!.rows.map((r) => r.cells.map((x) => x.text))).toEqual([['91.7', '92.6'], ['94.5', '95.3'], ['95.3', '95.3']]);
      expect(bmi(59.895, 165)).toBeCloseTo(22, 9);
      expect(row('gnri-lorentz', { sex: 'male', height: '165', actual: '62', albumin: '3.6' })).toBe('95.3');
      for (const n of ['61.25 kgと59.895 kg', '身長（cm）− 100 −（身長（cm）− 150）÷ 4', '60 kgのLorentz式は94.4', '53.604', '38.126', '38.988', '47.0 kg', '46.3 kg', '59.0 kgと59.9 kg']) expect(body(two)).toContain(n);
    });
    it('投与量や診断を指示しない', () => {
      const all = KIDNEY_NUTRITION_ARTICLES.map(body).join('\n');
      expect(all).not.toMatch(/減量|増量|投与量を|投与間隔|と診断(?:します|できます)|中止し/);
      expect(new Set(KIDNEY_NUTRITION_ARTICLES.map((a) => a.paragraphs[0]!.text.match(/\d+歳/)![0])).size).toBe(4);
      for (const a of KIDNEY_NUTRITION_ARTICLES) expect(a.paragraphs[0]!.text, a.slug).toContain('架空の例');
    });
  });
});
