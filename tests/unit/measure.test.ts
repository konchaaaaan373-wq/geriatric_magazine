import { describe, expect, it } from 'vitest';
import { bmi, bodySurfaceArea, calculate, egfrCr, gaitSpeed, parseNumber, round, transcript, weightLossPercent } from '../../src/lib/measure';

const values = (id: Parameters<typeof calculate>[0], raw: Record<string, string>) => calculate(id, raw).rows.map((r) => r.value);

describe('入力の読み取り', () => {
  it('全角の数字と小数点を読む', () => {
    expect(parseNumber('before', ' ６０．５ ')).toEqual({ state: 'ok', value: 60.5, text: '60.5' });
  });
  it('空欄は未入力、負の値・0・数でないもの・範囲の外・整数でない年齢は誤り', () => {
    expect(parseNumber('now', '　')).toEqual({ state: 'empty' });
    for (const raw of ['-5', '−5', '－５', '0', '0.0']) expect(parseNumber('seconds', raw), raw).toEqual({ state: 'error', message: '0より大きい数を入れてください' });
    for (const raw of ['abc', '1,5', '1e2', '5kg', '.5', '1.2.3', '60.', 'Infinity', 'NaN']) expect(parseNumber('now', raw), raw).toMatchObject({ state: 'error', message: expect.stringContaining('数字で') });
    for (const [f, raw] of [['height', '1.6'], ['height', '999'], ['cr', '80'], ['before', '600'], ['distance', '400'], ['age', '999']] as const) expect(parseNumber(f, raw).state, `${f} ${raw}`).toBe('error');
    expect(parseNumber('age', '78.5')).toMatchObject({ message: '年齢は整数で入れてください' });
    expect(parseNumber('age', '17')).toMatchObject({ message: 'この式は18歳以上が対象です' });
    expect(parseNumber('age', '18').state).toBe('ok');
  });
  it('2進数の誤差や、とても小さい値でも正しく丸める', () => {
    expect([round(1.005, 2), round(2.675, 2), round(0.05, 1), round(1e-9, 1), round(22.25, 1)]).toEqual(['1.01', '2.68', '0.1', '0.0', '22.3']);
  });
});

describe('体重の変化とBMI', () => {
  it('減少は正、増加は負で、向きを言葉で示す', () => {
    expect(weightLossPercent(60, 57)).toBeCloseTo(5, 10);
    expect(weightLossPercent(50, 55)).toBeCloseTo(-10, 10);
    expect(bmi(57, 160)).toBeCloseTo(22.265625, 10);
    expect(values('weight-change', { before: '60', now: '57' })).toEqual(['5.0%減少', null]);
    expect(values('weight-change', { before: '50', now: '55' })).toEqual(['10.0%増加', null]);
    expect(values('weight-change', { before: '50', now: '50.0' })).toEqual(['変化なし', null]);
    expect(values('weight-change', { before: '60.00', now: '59.99' })).toEqual(['0.1%未満の減少', null]);
    expect(values('weight-change', { before: '60', now: '59.999999999' })).toEqual(['0.1%未満の減少', null]);
  });
  it('以前の体重がなくてもBMIだけ、時期は記録だけ', () => {
    const r = calculate('weight-change', { now: '57', height: '160', when: '3か月前' });
    expect(r.rows.map((x) => [x.value, x.note])).toEqual([[null, '足りない入力：以前の体重'], ['22.3', '']]);
    expect(r.inputs).toContain('以前の測定 3か月前');
  });
  it('大きすぎる変化は、入力の確認を添える', () => {
    expect(calculate('weight-change', { before: '60', now: '25' }).rows[0]!.note).toContain('入力を確かめてください');
  });
});

describe('通常歩行速度', () => {
  it('測った区間 ÷ 秒', () => {
    expect(gaitSpeed(4, 5)).toBe(0.8);
    for (const [distance, seconds, v] of [['4', '5', '0.80'], ['5', '4', '1.25'], ['6', '7.5', '0.80'], ['10', '12.3', '0.81'], ['2.44', '3', '0.81']] as const) expect(values('gait-speed', { distance, seconds })).toEqual([v]);
  });
  it('あり得ない速さや、片方だけの入力では値を出さない', () => {
    expect(calculate('gait-speed', { distance: '10', seconds: '1' }).rows[0]).toMatchObject({ value: null, note: expect.stringContaining('速すぎます') });
    expect(calculate('gait-speed', { distance: '4', seconds: '' }).rows[0]).toMatchObject({ value: null, note: '足りない入力：時間' });
  });
});

describe('日本人成人のeGFRcr', () => {
  it('194 × Cr^-1.094 × 年齢^-0.287（女性 × 0.739）', () => {
    // 式を対数で組み直した値と突き合わせる
    for (const [age, cr] of [[18, 0.6], [65, 1], [78, 0.9], [95, 3.25]] as const) {
      const byLog = Math.exp(Math.log(194) - 1.094 * Math.log(cr) - 0.287 * Math.log(age));
      expect(egfrCr(age, cr, 'male')).toBeCloseTo(byLog, 8);
      expect(egfrCr(age, cr, 'female')).toBeCloseTo(byLog * 0.739, 8);
    }
    expect(values('egfr-cr', { age: '65', cr: '1.00', sex: 'male' })).toEqual(['58.5', null]);
  });
  it('性別は選ぶまで未計算。体格がそろったときだけ、補正しない値を別の単位で並べる', () => {
    expect(calculate('egfr-cr', { age: '78', cr: '0.9' }).rows[0]).toMatchObject({ value: null, note: '足りない入力：性別' });
    expect(calculate('egfr-cr', { age: '78', cr: '0.9', sex: 'female', height: '158' }).rows[1]).toMatchObject({ value: null, note: '足りない入力：体重' });
    expect(bodySurfaceArea(63, 170)).toBeCloseTo(1.73, 2);
    const rows = calculate('egfr-cr', { age: '78', cr: '0.9', sex: 'female', height: '158', weight: '52' }).rows;
    expect(rows.map((r) => [r.value, r.unit])).toEqual([['46.1', 'mL/分/1.73 m²'], ['40.3', 'mL/分']]);
  });
  it('18歳未満では計算しない', () => {
    expect(values('egfr-cr', { age: '17', cr: '0.6', sex: 'male' })).toEqual([null, null]);
  });
});

it('転記用テキストは、入力・結果・未計算の理由・末尾の行をそろえ、基準や診断の語を足さない', () => {
  const r = calculate('weight-change', { before: '60', now: '57', when: ' 3か月前\n ' });
  expect(transcript(r, { title: '題', footer: ['末尾'] })).toBe('題\n入力：以前の体重 60 kg／以前の測定 3か月前／今の体重 57 kg\n体重の変化：5.0%減少（以前より 3.0 kg 減りました）\n今のBMI：未計算（足りない入力：身長）\n末尾');
  expect(calculate('gait-speed', {}).started).toBe(false);
});
