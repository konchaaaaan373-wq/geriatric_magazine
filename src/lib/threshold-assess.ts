// 基準値と比べて判定する計算ツール（ADR-0020 の threshold-compare/1。最初は AWGS 2025）。ブラウザでも動く純粋な関数。
// 基準値はここに持たない：公開済みの基準値の表（承認済みの改訂）からビルド時に作った決まり（ThresholdRuleData）を受け取る。
// 未入力・読めない入力は「非該当」に数えない（未評価）。年齢が表の年齢区分にないときは判定しない（適用外）。
// 補正した値は丸める前の値で比べる。表示は基準値より1桁多くし、丸めた表示が基準値と同じに見えるときは桁を増やす。

export type Sex = 'male' | 'female';
/** 筋量の補正の方法。height：身長（m）の二乗で割る。bmi：BMI で割る。 */
export type Adjustment = 'height' | 'bmi';
export const ADJUSTMENTS: readonly Adjustment[] = ['height', 'bmi'];

export interface AgeBand { label: string; min: number; max: number | null }
/** 基準値。text は表の表記のまま、value は数、decimals は小数点以下の桁数。 */
export interface Cutoff { text: string; value: number; decimals: number }
export interface CutoffRow { band: AgeBand; male: Cutoff; female: Cutoff }
export interface CutoffGroup { id: string; label: string; unit: string | null; rows: CutoffRow[] }
export interface ThresholdRuleData {
  /** 年齢区分（すべてのまとまりで同じ。若い順）。 */
  bands: AgeBand[];
  grip: CutoffGroup;
  /** 測定法（表の表記のまま）。 */
  methods: string[];
  mass: Record<string, Record<Adjustment, CutoffGroup>>;
  /** 補正の方法の表記（表のまま。「身長の二乗」「BMI」など）。 */
  adjustmentLabels: Record<Adjustment, string>;
}

export type FieldName = 'age' | 'sex' | 'grip' | 'method' | 'asm' | 'height' | 'weight';
export type RawInput = Record<FieldName, string>;
export const FIELD_LABEL: Record<FieldName, string> = { age: '年齢', sex: '性別', grip: '握力', method: '測定法', asm: '四肢骨格筋量', height: '身長', weight: '体重' };
const FIELD_ORDER: readonly FieldName[] = ['age', 'sex', 'grip', 'method', 'asm', 'height', 'weight'];

export type Field = { state: 'empty' } | { state: 'ok'; value: number; text: string } | { state: 'error'; message: string };

/** 全角の数字と小数点を半角にそろえる（日本語入力のままでも読めるように）。 */
const normalize = (raw: string) => raw.trim().replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[．。]/g, '.');

/** 数の入力を読む。数でない・0以下は誤り。身長は単位の取り違え（m で入れた）だけを知らせる（それ以上のもっともらしさの範囲は設けない）。 */
export function parseField(name: Exclude<FieldName, 'sex' | 'method'>, raw: string): Field {
  const text = normalize(raw);
  if (text === '') return { state: 'empty' };
  if (name === 'age' ? !/^\d+$/.test(text) : !/^\d+(?:\.\d+)?$/.test(text)) {
    return { state: 'error', message: name === 'age' ? '年齢は整数（歳）で入力してください' : '数字で入力してください' };
  }
  const value = Number(text);
  // 桁が多すぎて数として扱えない入力（無限大になる・整数として正確に持てない年齢）は判定に入れない
  if (!Number.isFinite(value) || (name === 'age' && !Number.isSafeInteger(value))) return { state: 'error', message: '桁が多すぎます。入力を確かめてください' };
  if (!(value > 0)) return { state: 'error', message: '0より大きい数を入力してください' };
  if (name === 'height' && value < 3) return { state: 'error', message: '身長は cm で入力してください' };
  return { state: 'ok', value, text };
}

export type State = 'met' | 'not-met' | 'unassessed' | 'not-applicable';
export interface Judgement {
  state: State;
  /** 人の値（握力は入力、筋量は計算した値）。出せないときは null。 */
  value: number | null;
  /** 表示用の値（丸めた文字列）。 */
  shown: string | null;
  /** 適用した基準値（年齢区分・性別・測定法がそろったとき）。 */
  cutoff: Cutoff | null;
  unit: string | null;
  /** 足りない入力（未評価のとき）。 */
  missing: FieldName[];
  /** 桁を増やしても基準値と同じ表示になるとき（丸める前の値で判定したことを示す）。 */
  unroundedNote: boolean;
}

export type OverallKind = 'idle' | 'met' | 'not-met' | 'split' | 'partial' | 'pending' | 'not-applicable';
export interface Assessment {
  fields: Record<FieldName, Field>;
  started: boolean;
  /** 年齢が当たる区分。年齢が表の区分にないときは null で、outOfRange が true。 */
  band: AgeBand | null;
  outOfRange: boolean;
  sex: Sex | null;
  method: string | null;
  bmi: number | null;
  bmiShown: string | null;
  grip: Judgement;
  mass: Record<Adjustment, Judgement>;
  overall: { kind: OverallKind; text: string; sub: string };
}

/** 浮動小数点の誤差だけを等しいとみなす（例：ちょうど基準値になる入力が 6.9999999… と計算されるのを未満にしない）。 */
const sameValue = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));
/** 基準値「未満」か（表の比較の向きは、決まりを作るときに 'lt' だけを受け付けている）。 */
export const below = (value: number, cutoff: Cutoff) => value < cutoff.value && !sameValue(value, cutoff.value);
/** 入力した測定値そのもの（握力）は、誤差の扱いをせずにそのまま比べる。 */
export const belowExact = (value: number, cutoff: Cutoff) => value < cutoff.value;
/** 計算した値が判定に使えるか（有限で正の数）。極端な入力で 0 や無限大になった値は使わない。 */
const usable = (x: number | null): number | null => (x !== null && Number.isFinite(x) && x > 0 ? x : null);

/**
 * 計算した値の表示。基準値より1桁多く丸める。丸めた表示が基準値と同じ数になり、実際には未満のとき（判定と食い違って見えるとき）は、
 * 桁を最大4つ増やす。それでも同じなら unroundedNote を立てる（「丸める前の値で判定」と示す）。
 */
export function formatIndex(value: number, cutoff: Cutoff | null, decimals: number): { shown: string; unroundedNote: boolean } {
  const base = (cutoff?.decimals ?? decimals) + 1;
  if (!cutoff || sameValue(value, cutoff.value)) return { shown: value.toFixed(base), unroundedNote: false };
  for (let d = base; d <= base + 4; d++) {
    const shown = value.toFixed(d);
    if (Number(shown) !== cutoff.value) return { shown, unroundedNote: false };
  }
  return { shown: value.toFixed(base + 4), unroundedNote: true };
}

const bandFor = (bands: readonly AgeBand[], age: number) => bands.find((b) => age >= b.min && (b.max === null || age <= b.max)) ?? null;
const cutoffFor = (group: CutoffGroup, band: AgeBand, sex: Sex) => {
  const row = group.rows.find((r) => r.band.label === band.label);
  return row ? row[sex] : null;
};
const maxDecimals = (group: CutoffGroup) => Math.max(...group.rows.flatMap((r) => [r.male.decimals, r.female.decimals]));
const missingOf = (fields: Record<FieldName, Field>, names: readonly FieldName[]) => names.filter((n) => fields[n].state !== 'ok');

function judge(value: number | null, cutoff: Cutoff | null, missing: FieldName[], outOfRange: boolean, extra: Partial<Judgement> = {}, compare = below): Judgement {
  const base = { value, shown: null, cutoff, unit: null, missing: [] as FieldName[], unroundedNote: false, ...extra };
  if (outOfRange) return { ...base, state: 'not-applicable' };
  if (value === null || cutoff === null) return { ...base, state: 'unassessed', missing };
  return { ...base, state: compare(value, cutoff) ? 'met' : 'not-met' };
}

export function assessThresholds(rule: ThresholdRuleData, raw: RawInput): Assessment {
  const fields: Record<FieldName, Field> = {
    age: parseField('age', raw.age),
    sex: raw.sex === 'male' || raw.sex === 'female' ? { state: 'ok', value: 0, text: raw.sex } : { state: 'empty' },
    grip: parseField('grip', raw.grip),
    method: rule.methods.includes(raw.method) ? { state: 'ok', value: 0, text: raw.method } : { state: 'empty' },
    asm: parseField('asm', raw.asm),
    height: parseField('height', raw.height),
    weight: parseField('weight', raw.weight),
  };
  const num = (n: FieldName) => { const f = fields[n]; return f.state === 'ok' ? f.value : null; };
  const started = FIELD_ORDER.some((n) => normalize(raw[n] ?? '') !== '');
  const age = num('age');
  const band = age === null ? null : bandFor(rule.bands, age);
  const outOfRange = age !== null && band === null;
  const sex = fields.sex.state === 'ok' ? (fields.sex.text as Sex) : null;
  const method = fields.method.state === 'ok' ? fields.method.text : null;

  const gripCut = band && sex ? cutoffFor(rule.grip, band, sex) : null;
  const gripField = fields.grip;
  const grip = judge(num('grip'), gripCut, missingOf(fields, ['age', 'sex', 'grip']), outOfRange,
    { unit: rule.grip.unit, shown: gripField.state === 'ok' ? gripField.text : null }, belowExact);

  const asm = num('asm');
  const height = num('height');
  const weight = num('weight');
  const h2 = usable(height === null ? null : (height / 100) ** 2);
  const bmi = usable(h2 !== null && weight !== null ? weight / h2 : null);
  const values: Record<Adjustment, number | null> = {
    height: usable(asm !== null && h2 !== null ? asm / h2 : null),
    bmi: usable(asm !== null && bmi !== null ? asm / bmi : null),
  };
  // 入力はそろっているのに計算した値が使えないとき、その計算に使う入力を「確かめる入力」として挙げる
  const uncomputed: Record<Adjustment, FieldName[]> = { height: ['asm', 'height'], bmi: ['asm', 'height', 'weight'] };
  const needs: Record<Adjustment, FieldName[]> = { height: ['age', 'sex', 'method', 'asm', 'height'], bmi: ['age', 'sex', 'method', 'asm', 'height', 'weight'] };
  const mass = {} as Record<Adjustment, Judgement>;
  for (const adj of ADJUSTMENTS) {
    const group = method ? rule.mass[method]![adj] : null;
    const cutoff = group && band && sex ? cutoffFor(group, band, sex) : null;
    const value = values[adj];
    // 測定法を選ぶ前は、どの測定法でも同じ桁にそろう値として、すべての表の最大の桁で表示する
    const decimals = group ? maxDecimals(group) : Math.max(...rule.methods.map((m) => maxDecimals(rule.mass[m]![adj])));
    const fmt = value === null ? { shown: null, unroundedNote: false } : formatIndex(value, cutoff, decimals);
    const missing = missingOf(fields, needs[adj]);
    mass[adj] = judge(value, cutoff, value === null && missing.length === 0 ? uncomputed[adj] : missing, outOfRange, { unit: group?.unit ?? rule.mass[rule.methods[0]!]![adj].unit, ...fmt });
  }

  return {
    fields, started, band, outOfRange, sex, method,
    bmi, bmiShown: bmi === null ? null : bmi.toFixed(1),
    grip, mass,
    overall: overallOf(rule, started, grip, mass, fields),
  };
}

const adjPhrase = (rule: ThresholdRuleData, adj: Adjustment) => `${rule.adjustmentLabels[adj]}で補正した値`;
export const MET = '診断の条件（低筋力と低筋量）を満たします';
export const NOT_MET = '診断の条件（低筋力と低筋量）を満たしません';

function overallOf(rule: ThresholdRuleData, started: boolean, grip: Judgement, mass: Record<Adjustment, Judgement>, fields: Record<FieldName, Field>): Assessment['overall'] {
  if (!started) return { kind: 'idle', text: '値を入れると、ここに結果が出ます。', sub: '' };
  if (grip.state === 'not-applicable') {
    return { kind: 'not-applicable', text: '適用外', sub: `基準値の表の年齢区分（${rule.bands.map((b) => b.label).join('・')}）に当たらないため、判定しません。` };
  }
  if (grip.state === 'not-met') return { kind: 'not-met', text: NOT_MET, sub: '低筋力に当たらないため、筋量の値によらず満たしません。' };
  const [h, b] = [mass.height, mass.bmi];
  if (grip.state === 'met') {
    if (h.state === 'met' && b.state === 'met') return { kind: 'met', text: MET, sub: '低筋力に該当し、筋量はどちらの補正でも低筋量に該当します。' };
    if (h.state === 'not-met' && b.state === 'not-met') return { kind: 'not-met', text: NOT_MET, sub: '低筋力に該当しますが、筋量はどちらの補正でも低筋量に当たりません。' };
    if ((h.state === 'met' && b.state === 'not-met') || (h.state === 'not-met' && b.state === 'met')) {
      const [yes, no] = h.state === 'met' ? (['height', 'bmi'] as const) : (['bmi', 'height'] as const);
      return { kind: 'split', text: '補正の方法で結果が分かれます', sub: `低筋力に該当します。筋量は、${adjPhrase(rule, yes)}では低筋量に該当し、${adjPhrase(rule, no)}では該当しません。` };
    }
    const done = ADJUSTMENTS.find((a) => mass[a].state === 'met' || mass[a].state === 'not-met');
    const other = ADJUSTMENTS.find((a) => a !== done);
    if (done && other && mass[other].state === 'unassessed') {
      return {
        kind: 'partial',
        text: `${adjPhrase(rule, done)}では、診断の条件を${mass[done].state === 'met' ? '満たします' : '満たしません'}`,
        sub: `${adjPhrase(rule, other)}は未評価です（足りない入力：${mass[other].missing.map((n) => FIELD_LABEL[n]).join('、')}）。`,
      };
    }
  }
  const missing = FIELD_ORDER.filter((n) => [grip, mass.height, mass.bmi].some((j) => j.missing.includes(n)));
  const errors = missing.filter((n) => fields[n].state === 'error');
  return { kind: 'pending', text: '判定保留', sub: `足りない入力：${missing.map((n) => FIELD_LABEL[n]).join('、')}${errors.length ? `（${errors.map((n) => FIELD_LABEL[n]).join('、')}は入力を確かめてください）` : ''}` };
}

export const STATE_LABEL: Record<State, string> = { met: '該当', 'not-met': '非該当', unassessed: '未評価', 'not-applicable': '適用外' };

/** 結果の一文（画面の読み上げ）。 */
export const summaryText = (a: Assessment) => (a.overall.sub ? `${a.overall.text}。${a.overall.sub}` : a.overall.text);

const withUnit = (v: string, unit: string | null) => (unit ? `${v} ${unit}` : v);

/** カルテなどへ写すための文。入力した内容と計算・判定の結果を並べる（保存・送信はしない）。 */
export function thresholdTranscript(rule: ThresholdRuleData, a: Assessment, input: { title: string; footer: readonly string[] }): string {
  const f = a.fields;
  const shown = (n: FieldName, unit: string) => { const x = f[n]; return x.state === 'ok' ? `${x.text}${unit}` : '未入力'; };
  const sexText = a.sex === 'male' ? '男性' : a.sex === 'female' ? '女性' : '未入力';
  const inputs = `入力：年齢 ${shown('age', '歳')}、性別 ${sexText}、握力 ${shown('grip', ' kg')}、測定法 ${a.method ?? '未入力'}、四肢骨格筋量 ${shown('asm', ' kg')}、身長 ${shown('height', ' cm')}、体重 ${shown('weight', ' kg')}`;
  const calc = `計算：BMI ${a.bmiShown ? `${a.bmiShown} kg/m²` : '未計算'}、${ADJUSTMENTS.map((adj) => `${adjPhrase(rule, adj)} ${a.mass[adj].shown ? withUnit(a.mass[adj].shown!, a.mass[adj].unit) : '未計算'}`).join('、')}`;
  const where = a.band && a.sex ? `${a.band.label}・${sexText}${a.method ? `・${a.method}` : ''}` : null;
  const cut = (j: Judgement) => (j.cutoff ? `基準値 ${withUnit(j.cutoff.text, j.unit)} 未満` : '基準値 未決定');
  const row = (name: string, j: Judgement, valueText: string | null) => {
    const state = j.state === 'unassessed' ? `未評価（足りない入力：${j.missing.map((n) => FIELD_LABEL[n]).join('、')}）` : STATE_LABEL[j.state];
    return `${name}：${valueText ?? '—'}（${cut(j)}）${state}${j.unroundedNote ? '（丸める前の値で判定）' : ''}`;
  };
  return [
    input.title,
    inputs,
    calc,
    `適用した基準値：${a.outOfRange ? '年齢区分に当たらない（適用外）' : where ?? '未決定（年齢・性別が必要）'}`,
    row('握力（低筋力）', a.grip, a.grip.shown ? withUnit(a.grip.shown, a.grip.unit) : null),
    ...ADJUSTMENTS.map((adj) => row(`筋量・${rule.adjustmentLabels[adj]}で補正（低筋量）`, a.mass[adj], a.mass[adj].shown ? withUnit(a.mass[adj].shown!, a.mass[adj].unit) : null)),
    `結果：${summaryText(a)}`,
    ...input.footer,
  ].join('\n');
}
