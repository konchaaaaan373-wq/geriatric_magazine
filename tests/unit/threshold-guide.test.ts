import { describe, expect, it } from 'vitest';
import { loadEditorialPublication } from '../../pipeline/editorial-publication';
import { loadEditorialRevisions } from '../../pipeline/editorial-revision';
import { ruleFromThresholds } from '../../pipeline/tools/threshold';
import { GUIDE_EDITIONS, GUIDE_NEXT, GUIDE_PITFALLS, guideExamples, guideParagraphs, quickId, quickSources, quickTables, sourceDifference } from '../../src/lib/threshold-guide';

const pub = loadEditorialPublication()!;
const revision = loadEditorialRevisions(pub.pages, pub.sources).get('sarcopenia-awgs-2025')!;
if (!('thresholds' in revision)) throw new Error('基準値の表がありません');
const { thresholds } = revision;
const find = (slug: string) => pub.pages.find((p) => p.article.slug === slug);

describe('AWGS 2025 の早見表と案内', () => {
  it('承認済みの20の値を、年齢・性別・測り方を保ったまま並べ替える', () => {
    const quick = quickTables(thresholds).flatMap((t) => [...t.grip, ...t.mass].flatMap((r) => [`${r.id}|${t.age}|男|${r.male}`, `${r.id}|${t.age}|女|${r.female}`]));
    const canon = thresholds.groups.flatMap((g) => g.rows.flatMap((r) => [`${g.id}|${r.age}|男|${r.male}`, `${g.id}|${r.age}|女|${r.female}`]));
    expect(quick).toHaveLength(20);
    expect([...quick].sort()).toEqual([...canon].sort());
    expect(quick).toContain('asm-bia-height|50〜64歳|男|7.6');
  });
  it('「未満」と示されていない値や、年齢区分の欠けた表は受け付けない', () => {
    const [first, ...rest] = thresholds.groups;
    expect(() => quickTables({ ...thresholds, groups: [{ ...first!, comparator: null }, ...rest] })).toThrow('未満');
    expect(() => quickTables({ ...thresholds, groups: [first!, { ...rest[0]!, rows: rest[0]!.rows.slice(1) }] })).toThrow('年齢区分');
  });
  it('学会の公式解説は、BIA・身長の二乗の値の出典に数えない', () => {
    expect(quickSources(thresholds)).toEqual([{ source_id: 'AWGS25', except: [] }, { source_id: 'JASSO', except: ['BIA・身長の二乗で補正'] }]);
  });
  it('出典で値が違う欄は、表の値と採用した出典から注記を作り、食い違えば止める', () => {
    expect(sourceDifference(thresholds).text).toBe('50〜64歳男性のBIA・身長の二乗補正は、原著 Table 2 の7.6未満を採用しています（日本肥満学会の資料では7.5）。');
    const changed = thresholds.groups.map((g) => (g.id === 'asm-bia-height' ? { ...g, rows: g.rows.map((r) => ({ ...r, male: '7.5' })) } : g));
    expect(() => sourceDifference({ ...thresholds, groups: changed })).toThrow('注記');
    expect(quickTables(thresholds).map((t) => quickId(t.age))).toEqual(['quick-65', 'quick-50-64']);
  });
  it('例は境界・丸め・補正の食い違い・欠測を、計算ツールの判定で示す', () => {
    const states = guideExamples(ruleFromThresholds('awgs-2025', 'threshold-compare/1', thresholds)).map((e) => e.rows.map((r) => r.state));
    expect(states).toEqual([['非該当'], ['該当'], ['該当', '非該当', '該当'], ['該当', '該当', '未評価']]);
  });
  it('取り込む段落と、次に読む解説は公開承認済みのもの', () => {
    for (const pick of [...GUIDE_PITFALLS, GUIDE_EDITIONS]) for (const p of guideParagraphs(pick, find).paragraphs) expect(p.citations.length).toBeGreaterThan(0);
    for (const slug of GUIDE_NEXT) expect(find(slug), slug).toBeDefined();
    expect(() => guideParagraphs({ slug: 'sarcopenia-grip', paragraphs: [[1, '別の文']] }, find)).toThrow('段落');
  });
});
