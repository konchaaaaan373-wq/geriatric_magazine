import type { RevisionCitation, Thresholds, ThresholdGroup } from '../editorial-revision';
import { sha256 } from '../hash';
import { ADJUSTMENTS, type Adjustment, type AgeBand, type Cutoff, type CutoffGroup, type ThresholdRuleData } from '../../src/lib/threshold-assess';

// 基準値と比べる計算ツールの決まり（ADR-0020 の threshold-compare/1）。
// 公開済みの基準値の表（運営者が承認した改訂。ADR-0021）からビルド時に作る。基準値をここに書き写さない。
// 表の書き方が決まった形でないとき（年齢区分・値・比較の向き・測定法と補正の組み合わせ）は、推測で補わずにビルドを止める。

export interface ThresholdRule extends ThresholdRuleData {
  kind: 'threshold';
  id: string;
  /** 判定の決まりの版。変えたら上げる：指紋が変わり、公開の指示を取り直す。 */
  logic: string;
  /** 補正した値の求め方（公開済みの注記の文。計算はこの文に基づく）。 */
  formula: { text: string; citations: RevisionCitation[] };
  /** 決まりに使ったまとまりの出典（出典の欄と番号のため）。 */
  citations: RevisionCitation[];
  sha256: string;
}

/** 表の補正の表記 → 補正の方法（語の対応だけ。値は持たない）。 */
const ADJUSTMENT_OF: Record<string, Adjustment> = { '身長の二乗': 'height', BMI: 'bmi' };
/** 補正の計算式の注記を見分ける：四肢骨格筋量（kg）を身長（m）の二乗で割るか、BMI で割る、という文。 */
const FORMULA_RE = /四肢骨格筋量（kg）を身長（m）の二乗で割るか、BMIで割って求めます/;

function fail(detail: string): never {
  throw new Error(`計算ツールの基準値を読めません：${detail}`);
}

/** 年齢区分の表記（「65歳以上」「50〜64歳」）を数に直す。ほかの書き方は誤り。 */
export function parseAgeBand(label: string): AgeBand {
  const open = /^(\d+)歳以上$/.exec(label);
  if (open) return { label, min: Number(open[1]), max: null };
  const range = /^(\d+)〜(\d+)歳$/.exec(label);
  if (range && Number(range[1]) <= Number(range[2])) return { label, min: Number(range[1]), max: Number(range[2]) };
  return fail(`年齢区分「${label}」`);
}

/** 値の表記（整数か小数。例の形：「12」「3.4」「0.56」）を数に直す。ほかの書き方は誤り。 */
export function parseCutoff(text: string, where: string): Cutoff {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (!m) return fail(`${where} の値「${text}」`);
  const value = Number(text);
  if (!(value > 0)) return fail(`${where} の値「${text}」`);
  return { text, value, decimals: m[2]?.length ?? 0 };
}

/** 年齢区分が重ならず、すき間なく続くこと（どの年齢もちょうど一つの区分に当たる）。若い順に返す。 */
export function orderBands(bands: AgeBand[], where: string): AgeBand[] {
  const sorted = [...bands].sort((a, b) => a.min - b.min);
  sorted.forEach((b, i) => {
    const next = sorted[i + 1];
    if (!next) return;
    if (b.max === null) fail(`${where} の年齢区分「${b.label}」の上に別の区分があります`);
    if (next.min !== b.max + 1) fail(`${where} の年齢区分「${b.label}」と「${next.label}」が重なるか、すき間があります`);
  });
  return sorted;
}

function group(g: ThresholdGroup): CutoffGroup {
  if (g.comparator !== 'lt') fail(`${g.label} の比較の向きが「未満」ではありません`);
  const rows = g.rows.map((r) => ({ band: parseAgeBand(r.age), male: parseCutoff(r.male, `${g.label}・${r.age}・男性`), female: parseCutoff(r.female, `${g.label}・${r.age}・女性`) }));
  orderBands(rows.map((r) => r.band), g.label);
  return { id: g.id, label: g.label, unit: g.unit, rows: [...rows].sort((a, b) => a.band.min - b.band.min) };
}

const bandKey = (g: CutoffGroup) => g.rows.map((r) => r.band.label).join('|');

/**
 * 基準値の表から決まりを作る。握力（id 'grip'）と、測定法 × 補正（身長の二乗・BMI）の筋量のまとまりを使う。
 * 測定法と補正のないまとまり（握力以外）は、このツールでは使わない。
 */
export function ruleFromThresholds(id: string, logic: string, thresholds: Thresholds): ThresholdRule {
  const gripSrc = thresholds.groups.filter((g) => g.id === 'grip');
  if (gripSrc.length !== 1) fail('握力のまとまり（grip）がありません');
  if (gripSrc[0]!.method !== null || gripSrc[0]!.adjustment !== null) fail('握力のまとまりに測定法・補正が付いています');
  const massSrc = thresholds.groups.filter((g) => g.id !== 'grip' && (g.method !== null || g.adjustment !== null));
  const grip = group(gripSrc[0]!);
  const mass: Record<string, Partial<Record<Adjustment, CutoffGroup>>> = {};
  const adjustmentLabels: Partial<Record<Adjustment, string>> = {};
  for (const g of massSrc) {
    if (g.method === null || g.adjustment === null) fail(`${g.label} の測定法か補正がありません`);
    const adj = ADJUSTMENT_OF[g.adjustment];
    if (!adj) fail(`${g.label} の補正「${g.adjustment}」`);
    mass[g.method] ??= {};
    if (mass[g.method]![adj]) fail(`${g.method}・${g.adjustment} のまとまりが重複しています`);
    mass[g.method]![adj] = group(g);
    adjustmentLabels[adj] = g.adjustment;
  }
  const methods = Object.keys(mass);
  if (methods.length === 0) fail('筋量のまとまりがありません');
  for (const m of methods) for (const adj of ADJUSTMENTS) if (!mass[m]![adj]) fail(`${m} の${adj === 'height' ? '身長の二乗' : 'BMI'}で補正したまとまりがありません`);
  const all = [grip, ...methods.flatMap((m) => ADJUSTMENTS.map((adj) => mass[m]![adj]!))];
  if (new Set(all.map(bandKey)).size !== 1) fail('まとまりによって年齢区分が違います');

  const formulas = thresholds.lines.filter((l) => FORMULA_RE.test(l.text));
  if (formulas.length !== 1) fail('補正した値の求め方の注記がありません');
  const formula = { text: formulas[0]!.text, citations: formulas[0]!.citations };

  const used = [gripSrc[0]!, ...massSrc];
  const fingerprint = {
    id, logic,
    groups: used.map((g) => ({ id: g.id, label: g.label, condition: g.condition, unit: g.unit, comparator: g.comparator, method: g.method, adjustment: g.adjustment, rows: g.rows.map((r) => [r.age, r.male, r.female]) })),
    formula: formula.text,
  };
  return {
    kind: 'threshold', id, logic,
    bands: grip.rows.map((r) => r.band),
    grip, methods,
    mass: mass as Record<string, Record<Adjustment, CutoffGroup>>,
    adjustmentLabels: adjustmentLabels as Record<Adjustment, string>,
    formula,
    citations: used.flatMap((g) => g.citations),
    sha256: sha256(fingerprint),
  };
}
