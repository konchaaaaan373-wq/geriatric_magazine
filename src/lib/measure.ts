/**
 * 測定値から計算するツール（体重の変化とBMI・通常歩行速度・eGFRcr）の計算。画面を持たない純粋な関数だけを置く（tests/unit/measure.test.ts）。
 * 基準値との比較・診断・用量の判断はしない。入力が足りない値は「未計算」とし、0 や陰性として扱わない。
 * 計算は丸めずに行い、表示のときだけ丸める。
 */
export type MeasureId = 'weight-change' | 'gait-speed' | 'egfr-cr';
export type Raw = Readonly<Record<string, string>>;
export type Field = { state: 'empty' } | { state: 'ok'; value: number; text: string } | { state: 'error'; message: string };
/** value が null の行は未計算。note に足りない入力か、値の読み方を入れる。 */
export interface Row { key: string; label: string; value: string | null; unit: string; note: string }
export interface Result { started: boolean; errors: Record<string, string>; rows: Row[]; inputs: string[] }

const MINUS = /^[-−－‐–—ー]/;
/** 全角の数字と小数点を半角にそろえる。 */
export const normalize = (raw: string): string => raw.trim().replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[．。]/g, '.');

interface Spec { name: string; unit: string; min: number; max: number; integer?: boolean; below?: string; above?: string }
/** 範囲は、単位の取り違えや打ち間違いに気づくためのもの。正常・異常の境ではない。 */
export const SPECS = {
  before: { name: '以前の体重', unit: 'kg', min: 10, max: 300 },
  now: { name: '今の体重', unit: 'kg', min: 10, max: 300 },
  height: { name: '身長', unit: 'cm', min: 100, max: 230 },
  distance: { name: '距離', unit: 'm', min: 1, max: 100 },
  seconds: { name: '時間', unit: '秒', min: 0.5, max: 600 },
  age: { name: '年齢', unit: '歳', min: 18, max: 120, integer: true, below: 'この式は18歳以上が対象です' },
  cr: { name: '血清クレアチニン', unit: 'mg/dL', min: 0.1, max: 30 },
  weight: { name: '体重', unit: 'kg', min: 10, max: 300 },
} satisfies Record<string, Spec>;
export type NumberField = keyof typeof SPECS;

export function parseNumber(field: NumberField, raw: string): Field {
  const spec: Spec = SPECS[field];
  const text = normalize(raw);
  if (text === '') return { state: 'empty' };
  const error = (message: string): Field => ({ state: 'error', message });
  if (MINUS.test(text) && /^\d+(?:\.\d+)?$/.test(text.slice(1))) return error('0より大きい数を入れてください');
  if (!/^\d+(?:\.\d+)?$/.test(text)) return error('数字で入れてください（例：12.3）');
  const value = Number(text);
  if (value === 0) return error('0より大きい数を入れてください');
  if (spec.integer && !/^\d+$/.test(text)) return error(`${spec.name}は整数で入れてください`);
  if (value < spec.min && spec.below) return error(spec.below);
  if (value < spec.min || value > spec.max) return error(`${spec.unit}での値を確かめてください（入力できるのは${spec.min}〜${spec.max}）`);
  return { state: 'ok', value, text };
}

/** 四捨五入して桁をそろえる（1.005 のような値が、2進数の誤差で切り捨てられないようにする）。 */
export const round = (value: number, digits: number): string => {
  const near = Number(value.toPrecision(12));
  if (Math.abs(near) < 1e-6) return (0).toFixed(digits); // 指数表記になる小ささ
  return (Math.round(Number(`${near}e${digits}`)) / 10 ** digits).toFixed(digits);
};

/** 正の値は減少、負の値は増加（%）。 */
export const weightLossPercent = (before: number, now: number): number => ((before - now) / before) * 100;
export const bmi = (kg: number, cm: number): number => kg / (cm / 100) ** 2;
export const gaitSpeed = (metres: number, seconds: number): number => metres / seconds;
export type Sex = 'male' | 'female';
/** 日本人成人の eGFRcr（mL/分/1.73 m²）。 */
export const egfrCr = (age: number, cr: number, sex: Sex): number => 194 * cr ** -1.094 * age ** -0.287 * (sex === 'female' ? 0.739 : 1);
/** Du Bois の式による体表面積（m²）。 */
export const bodySurfaceArea = (kg: number, cm: number): number => 0.007184 * kg ** 0.425 * cm ** 0.725;

/** 歩く速さとしてあり得ない組み合わせ（距離か時間の打ち間違い）。 */
const TOO_FAST = 3;
/** 体重の半分以上の変化は、まず入力を確かめてもらう。 */
const LARGE_CHANGE = 50;

const decimals = (text: string) => text.split('.')[1]?.length ?? 0;
const unmet = (names: string[]) => `足りない入力：${names.join('、')}`;

function reader(raw: Raw) {
  const errors: Record<string, string> = {};
  const inputs: string[] = [];
  const num = (field: NumberField) => {
    const f = parseNumber(field, raw[field] ?? '');
    if (f.state === 'error') errors[field] = f.message;
    if (f.state !== 'ok') return null;
    inputs.push(`${SPECS[field].name} ${f.text} ${SPECS[field].unit}`);
    return f;
  };
  const memo = (key: string, label: string) => {
    const text = (raw[key] ?? '').replace(/\s+/g, ' ').trim();
    if (text) inputs.push(`${label} ${text}`);
  };
  return { errors, inputs, num, memo };
}
const missing = (pairs: [unknown, string][]) => unmet(pairs.filter(([v]) => v === null).map(([, name]) => name));

function weight(raw: Raw): Omit<Result, 'started'> {
  const { errors, inputs, num, memo } = reader(raw);
  const before = num('before'); memo('when', '以前の測定'); const now = num('now'); const height = num('height');
  const change: Row = { key: 'change', label: '体重の変化', value: null, unit: '', note: missing([[before, '以前の体重'], [now, '今の体重']]) };
  if (before && now) {
    const pct = weightLossPercent(before.value, now.value);
    const diff = Math.abs(before.value - now.value);
    const shown = round(Math.abs(pct), 1);
    const word = pct > 0 ? '減少' : '増加';
    change.value = pct === 0 ? '変化なし' : shown === '0.0' ? `0.1%未満の${word}` : `${shown}%${word}`;
    change.note = [
      pct === 0 ? '' : `以前より ${round(diff, Math.max(1, decimals(before.text), decimals(now.text)))} kg ${pct > 0 ? '減りました' : '増えました'}`,
      Math.abs(pct) >= LARGE_CHANGE ? '変化が大きいため、入力を確かめてください' : '',
    ].filter(Boolean).join('。');
  }
  const body: Row = { key: 'bmi', label: '今のBMI', value: null, unit: 'kg/m²', note: missing([[now, '今の体重'], [height, '身長']]) };
  if (now && height) { body.value = round(bmi(now.value, height.value), 1); body.note = ''; }
  return { errors, inputs, rows: [change, body] };
}

function gait(raw: Raw): Omit<Result, 'started'> {
  const { errors, inputs, num, memo } = reader(raw);
  const distance = num('distance'); const seconds = num('seconds'); memo('aid', '補助具'); memo('condition', '測定条件');
  const row: Row = { key: 'speed', label: '通常歩行速度', value: null, unit: 'm/秒', note: missing([[distance, '距離'], [seconds, '時間']]) };
  if (distance && seconds) {
    const speed = gaitSpeed(distance.value, seconds.value);
    if (speed > TOO_FAST) row.note = '歩く速さとしては速すぎます。距離と時間を確かめてください';
    else { row.value = round(speed, 2); row.note = `${distance.text} m を ${seconds.text} 秒`; }
  }
  return { errors, inputs, rows: [row] };
}

function egfr(raw: Raw): Omit<Result, 'started'> {
  const { errors, inputs, num } = reader(raw);
  const age = num('age');
  const sex: Sex | null = raw['sex'] === 'male' || raw['sex'] === 'female' ? raw['sex'] : null;
  if (sex) inputs.push(sex === 'male' ? '男性' : '女性');
  const cr = num('cr'); const height = num('height'); const kg = num('weight');
  const need: [unknown, string][] = [[age, '年齢'], [sex, '性別'], [cr, '血清クレアチニン']];
  const standard: Row = { key: 'egfr', label: 'eGFRcr（体表面積で補正）', value: null, unit: 'mL/分/1.73 m²', note: missing(need) };
  const own: Row = { key: 'absolute', label: '体表面積の補正なし', value: null, unit: 'mL/分', note: missing([...need, [height, '身長'], [kg, '体重']]) };
  if (age && sex && cr) {
    const value = egfrCr(age.value, cr.value, sex);
    standard.value = round(value, 1); standard.note = '標準的な体格にそろえた値';
    if (height && kg) {
      const area = bodySurfaceArea(kg.value, height.value);
      own.value = round((value * area) / 1.73, 1); own.note = `本人の体格での値。体表面積は ${round(area, 2)} m²`;
    }
  }
  return { errors, inputs, rows: [standard, own] };
}

const CALC: Record<MeasureId, (raw: Raw) => Omit<Result, 'started'>> = { 'weight-change': weight, 'gait-speed': gait, 'egfr-cr': egfr };
export const calculate = (id: MeasureId, raw: Raw): Result => ({ started: Object.values(raw).some((v) => v.trim() !== ''), ...CALC[id](raw) });

export const rowText = (r: Row): string => (r.value === null ? `${r.label}：未計算` : `${r.label}：${[r.value, r.unit].filter(Boolean).join(' ')}`);
/** 転記用テキスト。未計算の行は、足りない入力とともに残す。 */
export function transcript(result: Result, page: { title: string; footer: readonly string[] }): string {
  return [
    page.title,
    `入力：${result.inputs.join('／') || 'なし'}`,
    ...result.rows.map((r) => (r.note ? `${rowText(r)}（${r.note}）` : rowText(r))),
    ...page.footer,
  ].join('\n');
}
