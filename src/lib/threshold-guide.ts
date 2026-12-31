import type { ThresholdRule } from '../../pipeline/tools/threshold';
import type { ThresholdPageRevision } from '../../pipeline/editorial-revision';
import type { EditorialArticle, EditorialPage } from '../../pipeline/editorial-publication';
import { ADJUSTMENTS, STATE_LABEL, assessThresholds, type Adjustment, type Cutoff, type RawInput } from './threshold-assess';

// 基準値のページ（AWGS 2025）の早見表・判定の例・測り方の注意の材料。
// 基準値はここに書かない：早見表は承認済みの改訂（ADR-0021）の並べ替え、例は計算ツールと同じ関数の計算結果。
// 測り方と版の説明は、公開承認済みの解説の段落を引用ごと取り込む（医学的な文を新しく書かない）。

type Thresholds = ThresholdPageRevision['thresholds'];
type Group = Thresholds['groups'][number];

export interface QuickRow { id: string; label: string; unit: string; male: string; female: string }
export interface QuickTable { age: string; grip: QuickRow[]; mass: QuickRow[] }

/** 測り方ごとの表を、年齢区分ごとの表に並べ替える。向きが「未満」でない値・年齢区分の食い違いは誤りにする。 */
export function quickTables(thresholds: Thresholds): QuickTable[] {
  const ages = thresholds.groups[0]!.rows.map((r) => r.age);
  const row = (g: Group, age: string): QuickRow => {
    if (g.comparator !== 'lt') throw new Error(`早見表：${g.label} の比較の向きが「未満」ではありません`);
    const r = g.rows.find((x) => x.age === age);
    if (!r || g.rows.length !== ages.length) throw new Error(`早見表：${g.label} の年齢区分がそろいません`);
    return { id: g.id, label: g.method ? `${g.method}・${g.adjustment}で補正` : g.label, unit: g.unit ?? `kg ÷ ${g.adjustment}`, male: r.male, female: r.female };
  };
  return ages.map((age) => ({
    age,
    grip: thresholds.groups.filter((g) => !g.method).map((g) => row(g, age)),
    mass: thresholds.groups.filter((g) => g.method).map((g) => row(g, age)),
  }));
}

/** 出典ごとに、値の根拠にしていないまとまり（引用のないもの）を挙げる。 */
export function quickSources(thresholds: Thresholds): { source_id: string; except: string[] }[] {
  const ids = [...new Set(thresholds.groups.flatMap((g) => g.citations.map((c) => c.source_id)))];
  return ids.map((source_id) => ({ source_id, except: thresholds.groups.filter((g) => !g.citations.some((c) => c.source_id === source_id)).map((g) => (g.method ? `${g.method}・${g.adjustment}で補正` : g.label)) }));
}

/** 出典の間で値が違い、片方を採用した欄。比較の値は監査で確認されたもので、判定や表には使わない。違いの理由は書かない（確かめていないため）。 */
const DIFFERENCE = { group: 'asm-bia-height', age: '50〜64歳', sex: 'male', adopted: 'AWGS25', other: 'JASSO', otherValue: '7.5' } as const;
export function sourceDifference(thresholds: Thresholds): { adopted: string; other: string; text: string } {
  const g = thresholds.groups.find((x) => x.id === DIFFERENCE.group);
  const value = g?.rows.find((r) => r.age === DIFFERENCE.age)?.[DIFFERENCE.sex];
  if (!g || !value || value === DIFFERENCE.otherValue) throw new Error('出典による値の違いの注記が、表の値と合いません');
  if (!g.citations.some((c) => c.source_id === DIFFERENCE.adopted) || g.citations.some((c) => c.source_id === DIFFERENCE.other)) throw new Error('出典による値の違いの注記が、表の出典と合いません');
  return { adopted: DIFFERENCE.adopted, other: DIFFERENCE.other, text: `${DIFFERENCE.age}男性の${g.method}・${g.adjustment}補正は、原著 Table 2 の${value}未満を採用しています（日本肥満学会の資料では${DIFFERENCE.otherValue}）。` };
}
/** 年齢区分の表への直接のリンク先（「65歳以上」→ quick-65、「50〜64歳」→ quick-50-64）。 */
export const quickId = (age: string) => `quick-${(age.match(/\d+/g) ?? []).join('-')}`;

export interface GuideExample { topic: string; input: string; rows: { label: string; value: string; state: string }[]; result: string; note: string }

/** 説明用の例。入力は架空の値で、基準値・計算・判定はすべて計算ツールの決まりから出す。例が説明どおりの結果にならなければビルドを止める。 */
export function guideExamples(rule: ThresholdRule): GuideExample[] {
  const band = rule.bands.find((b) => b.max === null)!;
  const method = 'DXA';
  const cut = (c: Cutoff, unit: string | null) => `基準値 ${c.text}${unit ? ` ${unit}` : ''} 未満`;
  const base: RawInput = { age: String(band.min), sex: 'male', grip: '25', method, asm: '', height: '', weight: '' };
  const run = (raw: Partial<RawInput>, kind: string) => {
    const a = assessThresholds(rule, { ...base, ...raw });
    if (a.overall.kind !== kind) throw new Error(`判定の例が説明と違います（${a.overall.kind}、想定 ${kind}）`);
    return a;
  };
  type A = ReturnType<typeof run>;
  const gripRow = (a: A) => ({ label: '握力', value: `${a.grip.shown} ${a.grip.unit}（${cut(a.grip.cutoff!, a.grip.unit)}）`, state: STATE_LABEL[a.grip.state] });
  const massRow = (a: A, adj: Adjustment) => {
    const j = a.mass[adj];
    return { label: `${rule.adjustmentLabels[adj]}で補正`, value: `${j.shown === null ? '計算できない' : `${j.shown}${j.unit ? ` ${j.unit}` : ''}`}（${cut(j.cutoff!, j.unit)}）`, state: STATE_LABEL[j.state] };
  };
  const who = `${band.label}・男性`;
  const edge = rule.grip.rows.find((r) => r.band.label === band.label)!.male;

  const border = run({ grip: edge.text }, 'not-met');
  const rounding = run({ asm: '20.22', height: '170', weight: '60' }, 'split');
  const heightCut = rounding.mass.height.cutoff!;
  if (rounding.mass.height.state !== 'met' || Number(rounding.mass.height.value!.toFixed(heightCut.decimals)) !== heightCut.value) throw new Error('丸めの例が説明と違います');
  const split = run({ asm: '21', height: '170', weight: '85' }, 'split');
  const missing = run({ asm: '19', height: '170' }, 'partial');
  return [
    {
      topic: '基準値とちょうど同じ', input: `${who}、握力 ${edge.text} kg`,
      rows: [gripRow(border)], result: '低筋力に当たりません',
      note: '「未満」なので、同じ値は含みません。',
    },
    {
      topic: '丸めると基準値と同じ', input: `${who}、${method}、四肢骨格筋量 20.22 kg、身長 170 cm`,
      rows: [massRow(rounding, 'height')], result: '低筋量に当たります',
      note: `小数第${heightCut.decimals}位に丸めると ${rounding.mass.height.value!.toFixed(heightCut.decimals)} ですが、丸める前の値で比べます。`,
    },
    {
      topic: '補正の方法で結果が違う', input: `${who}、${method}、握力 25 kg、四肢骨格筋量 21 kg、身長 170 cm、体重 85 kg`,
      rows: [gripRow(split), ...ADJUSTMENTS.map((adj) => massRow(split, adj))], result: split.overall.text,
      note: 'どちらか一方を選ばず、両方の結果を示します。記録には補正の方法を添えます。',
    },
    {
      topic: '測っていない項目がある', input: `${who}、${method}、握力 25 kg、四肢骨格筋量 19 kg、身長 170 cm、体重なし`,
      rows: [gripRow(missing), ...ADJUSTMENTS.map((adj) => massRow(missing, adj))], result: missing.overall.text,
      note: '体重がないとBMIで補正できません。未評価とし、非該当には数えません。',
    },
  ];
}

/** 取り込む段落：解説の slug と段落の位置、書き出し（本文が差し替わったときに気づくため）。 */
export const GUIDE_PITFALLS = [
  { label: '握力', slug: 'sarcopenia-grip', paragraphs: [[1, '同じ人の経過を追うときは']] },
  { label: 'DXA', slug: 'sarcopenia-dxa', paragraphs: [[1, '検査票に書かれる全身値と四肢の値は']] },
  { label: 'BIA', slug: 'sarcopenia-bia', paragraphs: [[1, '推定式の対象集団や水分状態は'], [2, 'DXAとBIAの記録が混在するときは']] },
] as const;
export const GUIDE_EDITIONS = { slug: 'awgs-2019-to-2025', paragraphs: [[0, 'AWGSの2014年版と2019年版では']] } as const;
export const GUIDE_NEXT = ['sarcopenia', 'sarcopenia-midlife', 'sarcopenia-body-performance', 'sarcopenia-possible', 'sarcopenic-obesity'] as const;

export function guideParagraphs(pick: { slug: string; paragraphs: readonly (readonly [number, string])[] }, find: (slug: string) => EditorialPage | undefined): { page: EditorialPage; paragraphs: EditorialArticle['paragraphs'] } {
  const page = find(pick.slug);
  if (!page) throw new Error(`取り込む解説がありません：${pick.slug}`);
  // 本文の改訂がある解説は、古い段落を取り込まないよう止める
  if (page.revision && 'body' in page.revision) throw new Error(`取り込む解説が改訂されています：${pick.slug}`);
  return { page, paragraphs: pick.paragraphs.map(([i, start]) => {
    const p = page.article.paragraphs[i];
    if (!p?.text.startsWith(start)) throw new Error(`取り込む段落が違います：${pick.slug} ${i}`);
    return p;
  }) };
}
