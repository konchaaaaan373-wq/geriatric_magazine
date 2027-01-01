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
  /** 関連する解説 [問い, slug ／ 'tool:id'] */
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
const COCKCROFT: EditorialSource = {
  source_id: 'COCKCROFT', citation: 'Cockcroft DW, Gault MH. Prediction of creatinine clearance from serum creatinine. Nephron. 1976;16(1):31–41.',
  url: 'https://pubmed.ncbi.nlm.nih.gov/1244564/', checked_scope: '抄録（式の形は、原著を検討した Scappaticci 2017 の本文と Table 1 で照合）', doi: '10.1159/000180580', pmid: '1244564', fulltext_locator_url: null,
};
const SCAPPATICCI: EditorialSource = {
  source_id: 'SCAPPATICCI', citation: 'Scappaticci GB, Regal RE. Cockcroft-Gault revisited: New de-liver-ance on recommendations for use in cirrhosis. World J Hepatol. 2017;9(3):131–138.',
  url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC5295146/', checked_scope: '本文のうち原著の検討と体重の選び方、Table 1', doi: '10.4254/wjh.v9.i3.131', pmid: '28217249', fulltext_locator_url: null,
};
const DWORAKOWSKA: EditorialSource = {
  source_id: 'DWORAKOWSKA', citation: 'Dworakowska AM, Małyszko J, Bujalska-Zadrożny M. Renal Dose Adjustment in European Primary Care: Clinical Nuances and Practical Challenges. J Clin Med. 2026;15(12):4737.',
  url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC13302346/', checked_scope: '本文のうち Cockcroft-Gault 式の限界と測定法', doi: '10.3390/jcm15124737', pmid: '42355905', fulltext_locator_url: null,
};
const HATTA: EditorialSource = {
  source_id: 'HATTA', citation: 'Hatta T, Hase T, Hara T, Kimura T, Kojima E, Abe T, et al. Adjustment of creatinine clearance for carboplatin dosing in Calvert’s formula and clinical efficacy for lung cancer. Cancer Med. 2023;12(15):15955–15969.',
  url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10469651/', checked_scope: '抄録と、測定法・計算式の節', doi: '10.1002/cam4.6235', pmid: '37351560', fulltext_locator_url: null,
};
const BOUILLANNE: EditorialSource = {
  source_id: 'BOUILLANNE', citation: 'Bouillanne O, Morineau G, Dupont C, Coulombel I, Vincent JP, Nicolis I, et al. Geriatric Nutritional Risk Index: a new index for evaluating at-risk elderly medical patients. Am J Clin Nutr. 2005;82(4):777–783.',
  url: 'https://pubmed.ncbi.nlm.nih.gov/16210706/', checked_scope: '抄録（係数・Lorentz式・体重比の上限は、原著を引用した Zhang 2026 の方法で照合）', doi: '10.1093/ajcn/82.4.777', pmid: '16210706', fulltext_locator_url: null,
};
const ZHANG: EditorialSource = {
  source_id: 'ZHANG', citation: 'Zhang Z, Guo Y, Bi Z, Yin K, Zhang C. Preoperative low geriatric nutritional risk index and the risk of early postoperative intensive care unit admission after orthopedic surgery: a retrospective cohort study with external validation. Front Nutr. 2026;13:2001784.',
  url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC13816821/', checked_scope: '方法 2.3 の計算式', doi: '10.3389/fnut.2026.2001784', pmid: '43115308', fulltext_locator_url: null,
};
const NAKAGAWA: EditorialSource = {
  source_id: 'NAKAGAWA', citation: 'Nakagawa N, Maruyama K, Hasebe N. Utility of Geriatric Nutritional Risk Index in Patients with Chronic Kidney Disease: A Mini-Review. Nutrients. 2021;13(11):3688.',
  url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC8624060/', checked_scope: '本文のうち計算式と理想体重の説明', doi: '10.3390/nu13113688', pmid: '34835944', fulltext_locator_url: null,
};
const KITABAYASHI: EditorialSource = {
  source_id: 'KITABAYASHI', citation: 'Kitabayashi K, Yamamoto S, Narita I. Appropriate Anthropometric Indices for Geriatric Nutritional Risk Index in Predicting Mortality in Older Japanese Patients: A Comparison of the Lorentz Formula and Body Mass Index. Tohoku J Exp Med. 2024;262(4):221–228.',
  url: 'https://pubmed.ncbi.nlm.nih.gov/38220167/', checked_scope: '抄録', doi: '10.1620/tjem.2024.J001', pmid: '38220167', fulltext_locator_url: null,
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
  {
    id: 'ccr-cockcroft-gault', path: '/tools/ccr-cockcroft-gault/', name: '推算CCr（Cockcroft-Gault式）', summary: '年齢・性別・実体重・血清クレアチニンから、クレアチニンクリアランスの推算値を計算する', theme: '腎機能',
    words: 'CCr CrCl クレアチニンクリアランス コッククロフト ゴールト CG式 腎機能 クレアチニン Cr 推算 実体重',
    lead: '年齢、性別、実体重、血清クレアチニンから、クレアチニンクリアランス（CCr）を推算します。eGFRとは別の指標です。',
    fields: [
      { kind: 'number', id: 'age', hint: '18歳以上' },
      { kind: 'sex' },
      { kind: 'number', id: 'actual', hint: '実際に測った体重。理想体重などに置き換えない' },
      { kind: 'number', id: 'cr', hint: '測定値のまま。切り上げや加算をしない' },
    ],
    formulas: [{ name: '推算CCr（mL/分）', text: '（140 − 年齢）× 実体重（kg）÷（72 × 血清クレアチニン（mg/dL））。女性は × 0.85' }],
    notes: [
      { head: '値が動いている間は使わない', text: 'この式は、血清クレアチニンが落ち着いていることを前提にしています。急性腎障害の初めには、実際よりかなり高い値が出ることがあります。', cite: 'SCAPPATICCI' },
      { head: '高齢の人、筋肉が少ない人では高めに出ることがある', text: '血清クレアチニンは筋肉の量に左右されます。やせた人や長く寝ている人では、値が良く見えても腎機能が保たれているとは限りません。', cite: 'DWORAKOWSKA' },
      { head: '体格によって誤差が大きくなる', text: '肥満や腹水があると、体重と筋肉の量の関係が崩れます。代わりにどの体重を使うかは、研究でも定まっていません。ここでは実体重だけで計算します。', cite: 'SCAPPATICCI' },
      { head: 'クレアチニンの測り方が当時と違う', text: '式が作られた頃のJaffe法は、今の酵素法より高い値が出ます。そのため酵素法の値を入れると、CCrは高めに出やすくなります。国内には0.2 mg/dLを足す方法もありますが、ここでは足しません。', cite: 'HATTA' },
      { head: 'eGFRと取り違えない', text: 'eGFRcrは糸球体濾過量の推算値で、ふつうは体表面積1.73 m²あたりで示します。CCrは別の量を推算した値で、単位も mL/分 です。互いに置き換えません。', cite: 'COCKCROFT' },
      { head: '薬の量は示さない', text: 'この値だけで薬の量を決めません。添付文書が指定する腎機能の指標と計算方法を確かめ、医師や薬剤師が判断します。' },
    ],
    sources: [COCKCROFT, SCAPPATICCI, DWORAKOWSKA, HATTA],
    next: [['使っている薬をそろえる', 'medication-reconciliation'], ['Beers基準を使う前提', 'pim-beers-2023'], ['糸球体濾過量の推算値を出す', 'tool:egfr-cr']],
  },
  {
    id: 'gnri-lorentz', path: '/tools/gnri-lorentz/', name: 'GNRI（原著・Lorentz式）', summary: '性別・身長・実体重・血清アルブミンから、原著の方法でGNRIを計算する', theme: '低栄養',
    words: 'GNRI Geriatric Nutritional Risk Index 高齢者栄養リスク指数 アルブミン Alb 理想体重 ローレンツ 栄養',
    lead: '2005年の原著の方法でGNRI（Geriatric Nutritional Risk Index）を出します。理想体重はLorentz式で求めます。BMI 22を使う方法とは別の計算です。',
    fields: [
      { kind: 'sex' },
      { kind: 'number', id: 'height' },
      { kind: 'number', id: 'actual', hint: '実際に測った体重' },
      { kind: 'number', id: 'albumin', hint: 'g/Lの値は10で割って入れる（38 g/L → 3.8 g/dL）' },
    ],
    formulas: [
      { name: 'GNRI', text: '14.89 × 血清アルブミン（g/dL）＋ 41.7 ×（実体重 ÷ 理想体重）。実体重 ÷ 理想体重 が1を超えるときは1とする' },
      { name: '理想体重（kg、Lorentz式）', text: '男性：身長（cm）− 100 −（身長 − 150）÷ 4。女性：身長（cm）− 100 −（身長 − 150）÷ 2.5' },
    ],
    notes: [
      { head: 'BMI 22を使う方法と混ぜない', text: '国内の透析の研究などでは、理想体重を身長とBMI 22から求める方法も使われます。', cite: 'NAKAGAWA' },
      { head: 'どちらの方法で出したかを残す', text: '日本の高齢の入院患者で比べた研究では、二つの方法の値に差がありました。前回と比べるときは、理想体重の求め方をそろえます。', cite: 'KITABAYASHI' },
      { head: 'アルブミンは栄養だけでは決まらない', text: '炎症や病気があると、食事が足りていても血清アルブミンが下がることがあります。そのときはGNRIも低く出ます。', cite: 'ASPENALB' },
      { head: 'むくみや脱水で体重が動く', text: 'むくみ、腹水、脱水があると、体重比も実際の栄養の状態とずれます。', cite: 'ESPEN' },
      { head: '低栄養の診断には使わない', text: '原著は、入院した高齢者で合併症や死亡との関係を調べた研究です。ここでは値だけを出し、リスクの区分も低栄養かどうかも示しません。', cite: 'BOUILLANNE' },
    ],
    sources: [BOUILLANNE, ZHANG, NAKAGAWA, KITABAYASHI, source('ASPENALB'), source('ESPEN')],
    next: [['アルブミンの値をどう読むか', 'albumin-and-nutrition'], ['拾い上げた後に何を調べるか', 'nutrition-screening-vs-diagnosis']],
  },
];

/** このビルドに出すもの。確認用のビルドでなければ空。 */
export const measureTools = (): MeasureTool[] => (scaleIndexPath ? TOOLS() : []);
/** 実在する行き先かどうかを、ビルドによらず確かめるための名前（テスト用）。 */
export const MEASURE_IDS: readonly MeasureId[] = ['weight-change', 'gait-speed', 'egfr-cr', 'ccr-cockcroft-gault', 'gnri-lorentz'];
