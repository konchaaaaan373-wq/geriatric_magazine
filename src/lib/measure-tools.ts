import { editorialSource, scaleIndexPath } from './editorial';
import type { EditorialSource } from '../../pipeline/editorial-publication';
import type { MeasureId, NumberField } from './measure';
import type { ToolEntry } from './tools';

// 測定値から計算するツールの文面（計算は src/lib/measure.ts）。公開の指示が出るまで、確認用のビルドだけに出す。
// 基準値・診断・用量は載せない。計算の結果をどう使うかは、関連する解説で読む。

export type MeasureField =
  | { kind: 'number'; id: NumberField; optional?: boolean; hint?: string; quick?: readonly number[] }
  | { kind: 'sex' }
  | { kind: 'memo'; id: string; label: string; hint: string };

export interface MeasureTool extends ToolEntry {
  id: MeasureId;
  theme: string;
  lead: string;
  words: string;
  fields: readonly MeasureField[];
  formulas: readonly { name: string; text: string }[];
  /** 測る前・読むときの注意。cite は sources の source_id。 */
  notes: readonly { head: string; text: string; cite?: string }[];
  sources: readonly EditorialSource[];
  /** 関連する解説 [問い, slug] */
  next: readonly (readonly [ask: string, slug: string])[];
}

const source = (id: string): EditorialSource => editorialSource(id)!;
const MATSUO: EditorialSource = {
  source_id: 'MATSUO', citation: 'Matsuo S, Imai E, Horio M, Yasuda Y, Tomita K, Nitta K, et al. Revised equations for estimated GFR from serum creatinine in Japan. Am J Kidney Dis. 2009;53(6):982–992.',
  url: 'https://pubmed.ncbi.nlm.nih.gov/19339088/', checked_scope: '抄録', doi: '10.1053/j.ajkd.2008.12.034', pmid: '19339088', fulltext_locator_url: null,
};
const JSN: EditorialSource = {
  source_id: 'JSNCKD', citation: '日本腎臓学会. エビデンスに基づくCKD診療ガイドライン2023. 第1章.',
  url: 'https://jsn.or.jp/data/gl2023_ckd_ch01.pdf', checked_scope: '検索で表示された抜粋（本文は未確認）', doi: null, pmid: null, fulltext_locator_url: null,
};
const JSNCANCER: EditorialSource = {
  source_id: 'JSNCANCER', citation: '日本腎臓学会ほか. がん薬物療法時の腎障害診療ガイドライン2022.',
  url: 'https://jsn.or.jp/medic/data/guidelines2022.pdf', checked_scope: '検索で表示された抜粋（本文は未確認）', doi: null, pmid: null, fulltext_locator_url: null,
};
const DUBOIS: EditorialSource = {
  source_id: 'DUBOIS', citation: 'Du Bois D, Du Bois EF. A formula to estimate the approximate surface area if height and weight be known. 1916. Nutrition. 1989;5(5):303–311.',
  url: 'https://pubmed.ncbi.nlm.nih.gov/2520314/', checked_scope: '書誌（係数は日本腎臓学会の資料の抜粋で確認）', doi: null, pmid: '2520314', fulltext_locator_url: null,
};

const TOOLS = (): MeasureTool[] => [
  {
    id: 'weight-change', path: '/tools/weight-change/', name: '体重減少率とBMI', summary: '以前と今の体重から変化の割合を、身長からBMIを計算する', theme: '低栄養',
    words: '体重減少率 体重増加 BMI 身長 栄養 %',
    lead: '以前の体重から何％減ったか（増えたか）を出します。身長を入れるとBMIも出ます。わかる値だけで計算できます。',
    fields: [
      { kind: 'number', id: 'before', optional: true },
      { kind: 'memo', id: 'when', label: '以前の体重を測った時期', hint: '例：3か月前、6月の健診' },
      { kind: 'number', id: 'now' },
      { kind: 'number', id: 'height', optional: true },
    ],
    formulas: [
      { name: '体重の変化（％）', text: '（以前の体重 − 今の体重）÷ 以前の体重 × 100' },
      { name: 'BMI', text: '体重（kg）÷ 身長（m）の二乗' },
    ],
    notes: [
      { head: 'むくみや脱水でも動く', text: 'むくみ、腹水、脱水があると、体重の変化を栄養だけの変化とは読めません。', cite: 'ESPEN' },
      { head: '期間と一緒に読む', text: '同じ割合でも、1か月と1年では意味が変わります。測った時期と、減らすつもりがあったかを添えます。', cite: 'GLIM' },
      { head: '推測した体重は入れない', text: '以前の体重がわからなければ、空欄のままBMIだけを計算します。' },
    ],
    sources: [source('GLIM'), source('ESPEN')],
    next: [['体重減少の何を聞くか', 'involuntary-weight-loss'], ['BMIだけで決めない', 'low-bmi-and-malnutrition']],
  },
  {
    id: 'gait-speed', path: '/tools/gait-speed/', name: '通常歩行速度', summary: '時間を測った距離と秒数から、1秒に何m歩くかを計算する', theme: '身体機能',
    words: '歩行 速度 m/s 4m 5m 6m 10m 歩行テスト',
    lead: '普段の速さで歩いた距離と時間から、1秒あたりの歩行距離を出します。',
    fields: [
      { kind: 'number', id: 'distance', hint: '時間を測った区間の長さ', quick: [4, 5, 6, 10] },
      { kind: 'number', id: 'seconds' },
      { kind: 'memo', id: 'aid', label: '補助具', hint: '例：なし、T字杖、歩行器' },
      { kind: 'memo', id: 'condition', label: '測定条件', hint: '例：前後に助走路あり、見守り' },
    ],
    formulas: [{ name: '通常歩行速度（m/秒）', text: '時間を測った距離（m）÷ かかった時間（秒）' }],
    notes: [
      { head: '助走の距離は入れない', text: '前後に助走や減速の区間を設けたときは、時間を測った区間の長さだけを入れます。' },
      { head: 'TUGの秒数は入れない', text: 'TUGは立ち上がりや方向転換の時間も含みます。5回立ち上がりテストなど、ほかの検査の秒数も歩行速度には直せません。', cite: 'FALLS' },
      { head: '同じ条件で比べる', text: '距離、歩く速さの指示、補助具がそろっていると、前回の値と比べられます。', cite: 'EWGS' },
    ],
    sources: [source('EWGS'), source('FALLS')],
    next: [['TUGとの違いをみる', 'gait-speed-vs-tug'], ['サルコペニアでの位置づけ', 'sarcopenia-body-performance']],
  },
  {
    id: 'egfr-cr', path: '/tools/egfr-cr/', name: '日本人成人のeGFRcr', summary: '年齢・性別・血清クレアチニンから、糸球体濾過量の推算値を計算する', theme: '腎機能',
    words: 'eGFR GFR 腎機能 クレアチニン Cr 推算 体表面積 CKD',
    lead: '年齢、性別、血清クレアチニンから糸球体濾過量を推算します。身長と体重を入れると、体表面積で補正しない値も並べます。',
    fields: [
      { kind: 'number', id: 'age', hint: '18歳以上' },
      { kind: 'sex' },
      { kind: 'number', id: 'cr', hint: '酵素法で測った値' },
      { kind: 'number', id: 'height', optional: true },
      { kind: 'number', id: 'weight', optional: true },
    ],
    formulas: [
      { name: 'eGFRcr（mL/分/1.73 m²）', text: '194 × 血清クレアチニンの −1.094 乗 × 年齢の −0.287 乗（女性は × 0.739）' },
      { name: '補正なし（mL/分）', text: 'eGFRcr × 体表面積 ÷ 1.73' },
      { name: '体表面積（m²、Du Boisの式）', text: '0.007184 × 体重（kg）の 0.425 乗 × 身長（cm）の 0.725 乗' },
    ],
    notes: [
      { head: '急に変わっているときは使わない', text: 'この式は、血清クレアチニンが安定していることを前提にしています。急性腎障害などで値が動いている間は、実際の腎機能を表しません。', cite: 'JSNCANCER' },
      { head: '筋肉が少ない人では高めに出る', text: 'やせた人や長く寝ている人では、実際の腎機能より高く見えることがあります。筋肉の多い人では低めに出ます。', cite: 'JSNCKD' },
      { head: '二つの単位を取り違えない', text: 'mL/分/1.73 m² は標準的な体格にそろえた値、mL/分 は本人の体格での値です。どちらも、Cockcroft-Gault式などで求めるクレアチニンクリアランス（CCr）とは別の値です。', cite: 'JSNCKD' },
      { head: '薬の量は示さない', text: '薬の量は、この値だけで決めず、添付文書が指定する腎機能の指標を確かめます。' },
    ],
    sources: [MATSUO, JSN, JSNCANCER, DUBOIS],
    next: [['使っている薬をそろえる', 'medication-reconciliation'], ['薬が多いときの見直し', 'polypharmacy-overview']],
  },
];

/** このビルドに出すもの。確認用のビルドでなければ空。 */
export const measureTools = (): MeasureTool[] => (scaleIndexPath ? TOOLS() : []);
/** 実在する行き先かどうかを、ビルドによらず確かめるための名前（テスト用）。 */
export const MEASURE_IDS: readonly MeasureId[] = ['weight-change', 'gait-speed', 'egfr-cr'];
