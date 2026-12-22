import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadEditorialPublication } from '../../pipeline/editorial-publication.ts';
import { loadEditorialRevisions, type Thresholds } from '../../pipeline/editorial-revision.ts';
import { AWGS_TOOL, JCHS_TOOL, approvalFor, loadToolRelease, ruleForTool } from '../../pipeline/tools/publication.ts';
import { parseAgeBand, parseCutoff, ruleFromThresholds } from '../../pipeline/tools/threshold.ts';
import { assessThresholds, below, formatIndex, summaryText, thresholdTranscript, type RawInput } from '../../src/lib/threshold-assess.ts';

// 本物の決まり：公開済みの基準値の表（承認済みの改訂）から作る。値はここに書き写さず、読み込んだ表と突き合わせる
const publication = loadEditorialPublication();
const revisions = loadEditorialRevisions(publication.pages, publication.sources, { warn: () => {} });
const referencePage = publication.pages.find((p) => p.path === AWGS_TOOL.referencePath)!;
const revision = revisions.get(referencePage.article.slug);
if (!revision || !('thresholds' in revision)) throw new Error('AWGS 2025の承認済み基準値表がありません');
const awgsPage = { ...referencePage, revision };
const real = ruleFromThresholds(AWGS_TOOL.id, AWGS_TOOL.logic, revision.thresholds);

// 模式の表（判定の分岐を確かめるための架空の値。医学的な値ではない）
const FORMULA = '補正した値は、四肢骨格筋量（kg）を身長（m）の二乗で割るか、BMIで割って求めます。';
const cite = [{ source_id: 'X', locator: 'x' }];
const rowsOf = (upper: [string, string], lower: [string, string]) => [{ age: '60歳以上', male: upper[0], female: upper[1] }, { age: '40〜59歳', male: lower[0], female: lower[1] }];
const mk = (id: string, method: string | null, adjustment: string | null, upper: [string, string], lower: [string, string], unit: string | null = 'kg') =>
  ({ id, label: `模式 ${id}`, condition: null, unit, comparator: 'lt' as const, method, adjustment, rows: rowsOf(upper, lower), citations: cite });
const synthetic = (): Thresholds => ({
  title: '模式',
  groups: [
    mk('grip', null, null, ['20', '10'], ['22', '12']),
    mk('a-h', 'A', '身長の二乗', ['6.0', '5.0'], ['6.2', '5.2'], 'kg/m²'),
    mk('a-b', 'A', 'BMI', ['0.70', '0.50'], ['0.72', '0.52'], null),
    mk('b-h', 'B', '身長の二乗', ['6.5', '5.5'], ['6.6', '5.6'], 'kg/m²'),
    mk('b-b', 'B', 'BMI', ['0.80', '0.60'], ['0.82', '0.62'], null),
  ],
  lines: [{ text: FORMULA, citations: cite }],
});
const rule = ruleFromThresholds('t', 'threshold-compare/1', synthetic());
const input = (over: Partial<RawInput> = {}): RawInput => ({ age: '', sex: '', grip: '', method: '', asm: '', height: '', weight: '', ...over });
// 身長 200 cm（身長の二乗 4）・体重 80 kg（BMI 20）で、四肢骨格筋量から補正した値を決めやすくする
const full = (over: Partial<RawInput> = {}) => input({ age: '70', sex: 'male', grip: '15', method: 'A', asm: '20', height: '200', weight: '80', ...over });

describe('AWGS 2025 の決まり（公開済みの基準値の表から作る）', () => {
  it('握力と、測定法×補正の各まとまりの値は、表と同じ（書き写していない）', () => {
    const groups = revision.thresholds.groups;
    const grip = groups.find((g) => g.id === 'grip')!;
    expect(real.grip.rows.map((r) => [r.band.label, r.male.text, r.female.text]).sort()).toEqual(grip.rows.map((r) => [r.age, r.male, r.female]).sort());
    const massGroups = groups.filter((g) => g.method !== null);
    expect(real.methods.sort()).toEqual([...new Set(massGroups.map((g) => g.method!))].sort());
    for (const g of massGroups) {
      const adj = g.adjustment === 'BMI' ? 'bmi' : 'height';
      expect(real.mass[g.method!]![adj].rows.map((r) => [r.band.label, r.male.text, r.female.text]).sort(), g.id).toEqual(g.rows.map((r) => [r.age, r.male, r.female]).sort());
    }
    expect(real.formula.text).toBe(revision.thresholds.lines.find((l) => l.text.includes('四肢骨格筋量（kg）'))!.text);
  });

  it('年齢区分の境目と性別ごとに、基準値ちょうどは非該当、その少し下は該当（読み込んだ値で確かめる）', () => {
    for (const band of real.bands) {
      for (const sex of ['male', 'female'] as const) {
        const cut = real.grip.rows.find((r) => r.band.label === band.label)![sex];
        const at = (grip: string, age = String(band.min)) => assessThresholds(real, input({ age, sex, grip })).grip;
        expect(at(cut.text).state).toBe('not-met');
        expect(at((cut.value - 0.1).toFixed(1)).state).toBe('met');
        expect(at((cut.value + 0.1).toFixed(1)).state).toBe('not-met');
        if (band.max !== null) expect(at(cut.text, String(band.max)).cutoff).toEqual(cut);
      }
    }
    expect(assessThresholds(real, input({ age: String(real.bands[0]!.min - 1), sex: 'male', grip: '1' })).grip.state).toBe('not-applicable');
  });

  it('ruleForTool：承認済みの改訂があるときだけ決まりができる', () => {
    expect(ruleForTool(AWGS_TOOL, awgsPage)?.sha256).toBe(real.sha256);
    expect(ruleForTool(AWGS_TOOL, referencePage)).toBeNull();
    expect(ruleForTool(AWGS_TOOL, { ...referencePage, revision: { ...revision, revisedOn: null } })).toBeNull();
    expect(ruleForTool(AWGS_TOOL, undefined)).toBeNull();
  });

  it('指紋は、値・単位・比較の向き・補正・計算式の文・決まりの版のどれが変わっても変わる。出典の箇所だけなら変わらない', () => {
    const changed = (edit: (t: Thresholds) => void, logic: string = AWGS_TOOL.logic) => {
      const t = structuredClone(revision.thresholds); edit(t);
      return ruleFromThresholds(AWGS_TOOL.id, logic, t).sha256;
    };
    expect(changed((t) => { t.groups[1]!.rows[0]!.male = `${t.groups[1]!.rows[0]!.male}1`; })).not.toBe(real.sha256);
    expect(changed((t) => { t.groups[0]!.unit = 'N'; })).not.toBe(real.sha256);
    expect(changed((t) => { t.groups[0]!.label += '（改）'; })).not.toBe(real.sha256);
    expect(changed((t) => { const l = t.lines.find((x) => x.text.includes('四肢骨格筋量（kg）'))!; l.text += '（注）'; })).not.toBe(real.sha256);
    expect(changed(() => {}, 'threshold-compare/2')).not.toBe(real.sha256);
    expect(changed((t) => { t.groups[0]!.citations[0]!.locator += ' '; })).toBe(real.sha256);
  });

  it('読めない表はビルドを止める（推測で補わない）', () => {
    const fails = (edit: (t: Thresholds) => void) => { const t = synthetic(); edit(t); return () => ruleFromThresholds('t', 'l', t); };
    expect(fails((t) => { t.groups[1]!.comparator = null; })).toThrow(/未満/);
    expect(fails((t) => { t.groups[0]!.rows[0]!.age = '60才以上'; })).toThrow(/年齢区分/);
    expect(fails((t) => { t.groups[0]!.rows[0]!.male = '20,5'; })).toThrow(/値/);
    expect(fails((t) => { t.groups[0]!.rows[0]!.male = '約20'; })).toThrow(/値/);
    expect(fails((t) => { t.groups.splice(4, 1); })).toThrow(/ありません/);
    expect(fails((t) => { t.groups[4]!.adjustment = '体重'; })).toThrow(/補正/);
    expect(fails((t) => { t.groups.splice(0, 1); })).toThrow(/握力/);
    expect(fails((t) => { t.groups[2]!.adjustment = '身長の二乗'; })).toThrow(/重複/);
    expect(fails((t) => { t.groups[0]!.rows[1]!.age = '40〜60歳'; })).toThrow(/重なる/);
    expect(fails((t) => { t.groups[0]!.rows[1]!.age = '40〜58歳'; })).toThrow(/すき間/);
    expect(fails((t) => { for (const g of t.groups) g.rows[1]!.age = '40〜58歳'; })).toThrow(/すき間/);
    expect(fails((t) => { t.groups[1]!.rows[1]!.age = '45〜59歳'; })).toThrow(/年齢区分が違います/);
    expect(fails((t) => { t.lines = []; })).toThrow(/求め方/);
    expect(() => parseAgeBand('60〜40歳')).toThrow();
    expect(parseAgeBand('65歳以上')).toEqual({ label: '65歳以上', min: 65, max: null });
    expect(parseCutoff('0.73', 'x')).toEqual({ text: '0.73', value: 0.73, decimals: 2 });
  });
});

describe('判定（模式の表）', () => {
  it('入力の読み取り：数でない・0以下・身長を m で入れたものは誤り。全角の数字は読む', () => {
    const f = (o: Partial<RawInput>) => assessThresholds(rule, input(o)).fields;
    expect(f({ age: '七十' }).age.state).toBe('error');
    expect(f({ age: '70.5' }).age.state).toBe('error');
    expect(f({ grip: '0' }).grip.state).toBe('error');
    expect(f({ grip: '-3' }).grip.state).toBe('error');
    expect(f({ height: '1.6' }).height).toEqual({ state: 'error', message: '身長は cm で入力してください' });
    expect(f({ grip: '１５．５' }).grip).toEqual({ state: 'ok', value: 15.5, text: '15.5' });
    expect(f({ sex: 'x', method: 'C' })).toMatchObject({ sex: { state: 'empty' }, method: { state: 'empty' } });
  });

  it('何も入れていなければ idle。足りない入力は未評価で、何が足りないかを示す（非該当に数えない）', () => {
    expect(assessThresholds(rule, input()).overall.kind).toBe('idle');
    const a = assessThresholds(rule, input({ grip: '15' }));
    expect(a.grip).toMatchObject({ state: 'unassessed', missing: ['age', 'sex'] });
    expect(a.mass.bmi.missing).toEqual(['age', 'sex', 'method', 'asm', 'height', 'weight']);
    expect(a.overall).toMatchObject({ kind: 'pending', text: '判定保留' });
    expect(a.overall.sub).toContain('年齢、性別、測定法、四肢骨格筋量、身長、体重');
    const err = assessThresholds(rule, full({ height: '1.6' }));
    expect(err.mass.height.state).toBe('unassessed');
    expect(err.overall.sub).toContain('身長は入力を確かめてください');
  });

  it('年齢区分の端：区分の下端・上端で区分が変わり、表より若い年齢は適用外', () => {
    const cut = (age: string) => assessThresholds(rule, input({ age, sex: 'male', grip: '1' })).grip.cutoff?.text;
    expect([cut('40'), cut('59'), cut('60'), cut('100')]).toEqual(['22', '22', '20', '20']);
    const out = assessThresholds(rule, full({ age: '39' }));
    expect([out.grip.state, out.mass.height.state, out.mass.bmi.state]).toEqual(['not-applicable', 'not-applicable', 'not-applicable']);
    expect(out.overall).toMatchObject({ kind: 'not-applicable', text: '適用外' });
    expect(out.overall.sub).toContain('40〜59歳・60歳以上');
  });

  it('握力が基準値以上なら、筋量の入力がなくても満たさない', () => {
    const a = assessThresholds(rule, input({ age: '70', sex: 'female', grip: '10' }));
    expect(a.grip.state).toBe('not-met');
    expect(a.overall).toMatchObject({ kind: 'not-met', text: '診断の条件（低筋力と低筋量）を満たしません' });
  });

  it('低筋力で、両方の補正が低筋量なら満たす。両方が低筋量でなければ満たさない', () => {
    // asm 20 → 身長の二乗で補正 5.0、BMI で補正 1.0。A の男性・60歳以上の基準値は 6.0 と 0.70
    const both = assessThresholds(rule, full({ asm: '20', weight: '400' }));
    expect([both.mass.height.state, both.mass.bmi.state]).toEqual(['met', 'met']);
    expect(both.overall).toMatchObject({ kind: 'met', text: '診断の条件（低筋力と低筋量）を満たします' });
    const neither = assessThresholds(rule, full({ asm: '30', weight: '40' }));
    expect([neither.mass.height.state, neither.mass.bmi.state]).toEqual(['not-met', 'not-met']);
    expect(neither.overall.kind).toBe('not-met');
    expect(neither.overall.sub).toContain('どちらの補正でも低筋量に当たりません');
  });

  it('二つの補正で分かれたら、どちらも選ばずに両方を示す', () => {
    // 身長の二乗で補正 5.0（< 6.0 該当）、BMI 20 で補正 1.0（≥ 0.70 非該当）
    const a = assessThresholds(rule, full());
    expect([a.mass.height.state, a.mass.bmi.state]).toEqual(['met', 'not-met']);
    expect(a.overall).toMatchObject({ kind: 'split', text: '補正の方法で結果が分かれます' });
    expect(a.overall.sub).toBe('低筋力に該当します。筋量は、身長の二乗で補正した値では低筋量に該当し、BMIで補正した値では該当しません。');
    const b = assessThresholds(rule, full({ asm: '30', weight: '400' }));
    expect(b.overall.sub).toContain('BMIで補正した値では低筋量に該当し、身長の二乗で補正した値では該当しません');
  });

  it('体重がなければ、身長の二乗で補正した値の結果だけを言い、BMI の補正は未評価とする', () => {
    const a = assessThresholds(rule, full({ weight: '' }));
    expect(a.mass.bmi).toMatchObject({ state: 'unassessed', missing: ['weight'] });
    expect(a.overall).toMatchObject({ kind: 'partial', text: '身長の二乗で補正した値では、診断の条件を満たします', sub: 'BMIで補正した値は未評価です（足りない入力：体重）。' });
    expect(assessThresholds(rule, full({ weight: '', asm: '30' })).overall.text).toBe('身長の二乗で補正した値では、診断の条件を満たしません');
  });

  it('測定法で基準値が変わる', () => {
    expect(assessThresholds(rule, full({ method: 'B' })).mass.height.cutoff?.text).toBe('6.5');
  });

  it('補正した値は丸める前の値で比べる：ちょうど基準値は非該当（浮動小数点の誤差で未満にしない）', () => {
    // 身長 200 cm、asm 24 → 6.0 ちょうど
    expect(assessThresholds(rule, full({ asm: '24' })).mass.height).toMatchObject({ state: 'not-met', shown: '6.00' });
    // 身長 170 cm（2.89）、asm 17.34 → 計算は 6.0 の前後の誤差を含む
    expect(assessThresholds(rule, full({ asm: '17.34', height: '170' })).mass.height.state).toBe('not-met');
    expect(assessThresholds(rule, full({ asm: '17.33', height: '170' })).mass.height).toMatchObject({ state: 'met', shown: '5.997' });
    expect(below(5.9999, { text: '6.0', value: 6, decimals: 1 })).toBe(true);
  });

  it('表示は基準値より1桁多く。丸めた表示が基準値と同じに見えるときは桁を増やし、それでも同じなら丸める前の値で判定と示す', () => {
    const c = { text: '7.0', value: 7, decimals: 1 };
    expect(formatIndex(6.84, c, 1)).toEqual({ shown: '6.84', unroundedNote: false });
    expect(formatIndex(6.996, c, 1)).toEqual({ shown: '6.996', unroundedNote: false });
    expect(formatIndex(6.99996, c, 1)).toEqual({ shown: '6.99996', unroundedNote: false });
    expect(formatIndex(6.9999999, c, 1)).toEqual({ shown: '7.000000', unroundedNote: true });
    expect(formatIndex(7, c, 1)).toEqual({ shown: '7.00', unroundedNote: false });
    expect(formatIndex(0.5, null, 2)).toEqual({ shown: '0.500', unroundedNote: false });
  });

  it('転記用テキスト：入力・計算・適用した基準値・各判定・結果・末尾の行', () => {
    const a = assessThresholds(rule, full());
    const text = thresholdTranscript(rule, a, { title: '題', footer: ['基準：X', '解説：https://example.org/'] }).split('\n');
    expect(text[0]).toBe('題');
    expect(text[1]).toBe('入力：年齢 70歳、性別 男性、握力 15 kg、測定法 A、四肢骨格筋量 20 kg、身長 200 cm、体重 80 kg');
    expect(text[2]).toBe('計算：BMI 20.0 kg/m²、身長の二乗で補正した値 5.00 kg/m²、BMIで補正した値 1.000');
    expect(text[3]).toBe('適用した基準値：60歳以上・男性・A');
    expect(text[4]).toBe('握力（低筋力）：15 kg（基準値 20 kg 未満）該当');
    expect(text[5]).toBe('筋量・身長の二乗で補正（低筋量）：5.00 kg/m²（基準値 6.0 kg/m² 未満）該当');
    expect(text[6]).toBe('筋量・BMIで補正（低筋量）：1.000（基準値 0.70 未満）非該当');
    expect(text[7]).toBe(`結果：${summaryText(a)}`);
    expect(text.slice(-2)).toEqual(['基準：X', '解説：https://example.org/']);
    const partial = thresholdTranscript(rule, assessThresholds(rule, input({ grip: '15' })), { title: '題', footer: [] });
    expect(partial).toContain('適用した基準値：未決定（年齢・性別が必要）');
    expect(partial).toContain('未評価（足りない入力：年齢、性別）');
  });
});

describe('公開の記録：ツールが2つ', () => {
  const write = (body: unknown) => { const f = join(mkdtempSync(join(tmpdir(), 'tool-release-')), 'release.json'); writeFileSync(f, JSON.stringify(body)); return f; };
  const jchs = ruleForTool(JCHS_TOOL, publication.pages.find((p) => p.path === JCHS_TOOL.referencePath))!;

  it('ツールごとに、いまの決まりの指紋と一致する記録だけが有効', () => {
    const file = write({ schema: 'owner-tool-publication/1', tools: [
      { id: jchs.id, rule_sha256: jchs.sha256, approved_on: '2026-12-17' },
      { id: real.id, rule_sha256: real.sha256, approved_on: '2026-12-20' },
    ] });
    const release = loadToolRelease(file);
    expect(approvalFor(release, jchs)?.approved_on).toBe('2026-12-17');
    expect(approvalFor(release, real)?.approved_on).toBe('2026-12-20');
    // 他のツールの指紋では通らない
    expect(approvalFor([{ id: real.id, rule_sha256: jchs.sha256, approved_on: '2026-12-20' }], real)).toBeUndefined();
  });

  it('リポジトリの公開の記録に AWGS 2025 があれば、いまの決まりと一致する（古い指紋を残さない）', () => {
    for (const t of loadToolRelease().filter((x) => x.id === AWGS_TOOL.id)) expect(approvalFor([t], real)).toBeDefined();
  });
});

describe('極端な入力と測定値の比べ方（模式の表）', () => {
  const huge = '9'.repeat(400);
  it('桁が多すぎて数として扱えない入力は誤りにし、確定の判定に入れない', () => {
    for (const name of ['age', 'grip', 'asm', 'height', 'weight'] as const) {
      const a = assessThresholds(rule, full({ [name]: huge }));
      expect(a.fields[name].state, name).toBe('error');
      expect(['met', 'not-met', 'split'], name).not.toContain(a.overall.kind);
    }
    // 正確に持てない整数の年齢も誤り
    expect(assessThresholds(rule, full({ age: '9'.repeat(20) })).fields.age.state).toBe('error');
  });
  it('計算した値が有限の正の数にならないときは、その補正を未評価にする', () => {
    // 体重が極端に大きい（数としては有限）と BMI で補正した値が 0 に落ちる。0 を「未満」に数えない
    const a = assessThresholds(rule, full({ weight: '9'.repeat(300), asm: '0.' + '0'.repeat(40) + '1' }));
    expect(a.mass.bmi.state).toBe('unassessed');
    expect(a.mass.bmi.missing.length).toBeGreaterThan(0);
    expect(a.overall.kind).not.toBe('met');
  });
  it('入力した握力は誤差の扱いをせずに比べる（基準値のごくわずか下は該当）', () => {
    expect(assessThresholds(rule, full({ grip: '19.99999999999' })).grip.state).toBe('met');
    expect(assessThresholds(rule, full({ grip: '20' })).grip.state).toBe('not-met');
  });
  it('計算した補正の値は、ちょうど基準値になる入力を未満にしない', () => {
    // 身長 200 cm（身長の二乗 4）で四肢骨格筋量 24 → 6.0（基準値と同じ）
    expect(assessThresholds(rule, full({ asm: '24' })).mass.height.state).toBe('not-met');
  });
});

describe('公開の記録（AWGS 2025）', () => {
  it('リポジトリの記録は、いまの決まりと一致するものだけ（古い指紋を残さない）', () => {
    for (const t of loadToolRelease().filter((r) => r.id === AWGS_TOOL.id)) expect(approvalFor([t], real), t.id).toBeDefined();
  });
  it('記録にあるのは、定義のあるツールだけ', () => {
    for (const t of loadToolRelease()) expect([JCHS_TOOL.id, AWGS_TOOL.id], t.id).toContain(t.id);
  });
});
