import type { ConceptCitation } from '../../../pipeline/concept/content';
import type { EditorialArticle, EditorialSource } from '../../../pipeline/editorial-publication';
import { articleBasis, type InlineFigure } from '../editorial-figures';
import { bodySurfaceArea, calculate, gnriLorentz, lorentzWeight, round, type MeasureId, type Raw } from '../measure';

// 腎機能と栄養の読み物4本（公開は保留。ADR-0021 追補）。場面はすべて架空。
// 例の数値は手で書かず、サイトの計算ツールと同じ関数（src/lib/measure.ts）から取る。ツールにない BMI 22 の方法だけ、ここで計算する。
// 投与量の指示、診断の断定、原著の図表の転載はしない。

const c = (source_id: string, locator: string): ConceptCitation => ({ source_id, locator });
/** 計算ツールの画面に出る値。 */
const shown = (id: MeasureId, key: string, raw: Raw): string => {
  const value = calculate(id, raw).rows.find((r) => r.key === key)?.value;
  if (!value) throw new Error(`${id} ${key}: 計算できない例`);
  return value;
};

// ① 小柄な人の2つの数字
const SMALL = { age: '84', sex: 'female', cr: '0.8', height: '145', weight: '40', actual: '40' };
const small = {
  indexed: shown('egfr-cr', 'egfr', SMALL), own: shown('egfr-cr', 'absolute', SMALL), ccr: shown('ccr-cockcroft-gault', 'ccr', SMALL),
  area: round(bodySurfaceArea(40, 145), 2),
};
// ② 退院の前後
const before = shown('egfr-cr', 'egfr', { age: '80', sex: 'male', cr: '0.9' });
const after = shown('egfr-cr', 'egfr', { age: '80', sex: 'male', cr: '0.7' });
// ③ 食事が戻った2週間
const eating = (actual: string) => shown('gnri-lorentz', 'gnri', { sex: 'female', height: '150', actual, albumin: '3.0' });
const [early, late] = [eating('43'), eating('43.5')];
const eatingRaw = (kg: number): string => gnriLorentz(3.0, kg, lorentzWeight(150, 'female')).toFixed(3);
const [earlyRaw, lateRaw] = [eatingRaw(43), eatingRaw(43.5)];
// ④ 2通りのGNRI（78歳男性、165 cm、アルブミン3.6 g/dL）
const lorentz = (actual: string) => shown('gnri-lorentz', 'gnri', { sex: 'male', height: '165', actual, albumin: '3.6' });
const bmi22Weight = (cm: number): number => 22 * (cm / 100) ** 2;
const bmi22 = (kg: number): string => round(14.89 * 3.6 + 41.7 * Math.min(1, kg / bmi22Weight(165)), 1);
const ideal = (cm: number, sex: 'male' | 'female'): [string, string] => [round(lorentzWeight(cm, sex), 1), round(bmi22Weight(cm), 1)];
/** 途中の計算に使う、丸めない理想体重。 */
const manLorentz = String(lorentzWeight(165, 'male'));
const manBmi = bmi22Weight(165).toFixed(3);
/** 理想体重を先に丸めてしまったときの値（ずれの例）。 */
const roundedFirst = round(gnriLorentz(3.6, 60, Number(round(lorentzWeight(165, 'male'), 1))), 1);
const [shortLorentz, shortBmi] = ideal(145, 'female');
const [tallLorentz, tallBmi] = ideal(165, 'female');

const MATSUO: EditorialSource = {
  source_id: 'MATSUO', citation: 'Matsuo S, Imai E, Horio M, Yasuda Y, Tomita K, Nitta K, et al. Revised equations for estimated GFR from serum creatinine in Japan. Am J Kidney Dis. 2009;53(6):982–992.',
  url: 'https://pubmed.ncbi.nlm.nih.gov/19339088/', checked_scope: '抄録', doi: '10.1053/j.ajkd.2008.12.034', pmid: '19339088', fulltext_locator_url: null,
};
const COCKCROFT: EditorialSource = {
  source_id: 'COCKCROFT', citation: 'Cockcroft DW, Gault MH. Prediction of creatinine clearance from serum creatinine. Nephron. 1976;16(1):31–41.',
  url: 'https://pubmed.ncbi.nlm.nih.gov/1244564/', checked_scope: '抄録', doi: '10.1159/000180580', pmid: '1244564', fulltext_locator_url: null,
};
const INDEXING: EditorialSource = {
  source_id: 'BSAINDEX', citation: 'Mohamed AAA, van Londen M, Stevens J, Heerspink HJL, Gansevoort RT. Indexing for body surface area when assessing kidney function. Nephrol Dial Transplant. 2026;41(9):1595–1605.',
  url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC13518093/', checked_scope: '本文のうち「When to use BSA-indexed or non-indexed GFR」の節とFigure 4の説明', doi: '10.1093/ndt/gfag063', pmid: '41860431', fulltext_locator_url: null,
};
const JSNGUIDE: EditorialSource = {
  source_id: 'JSNGUIDE', citation: '日本腎臓学会. CKD診療ガイド2024. 第12章 薬物療法の注意.',
  url: 'https://jsn.or.jp/data/gl2024_ckd_ch12.pdf', checked_scope: '検索で表示された抜粋（本文は未確認）', doi: null, pmid: null, fulltext_locator_url: null,
};
const PROWLE: EditorialSource = {
  source_id: 'PROWLE', citation: 'Prowle JR, Kolic I, Purdell-Lewis J, Taylor R, Pearse RM, Kirwan CJ. Serum creatinine changes associated with critical illness and detection of persistent renal dysfunction after AKI. Clin J Am Soc Nephrol. 2014;9(6):1015–1023.',
  url: 'https://pubmed.ncbi.nlm.nih.gov/24742481/', checked_scope: '抄録', doi: '10.2215/CJN.11141113', pmid: '24742481', fulltext_locator_url: null,
};
const HAINES: EditorialSource = {
  source_id: 'HAINES', citation: 'Haines RW, Fowler AJ, Liang K, Pearse RM, Larsson AO, Puthucheary Z, et al. Comparison of cystatin C and creatinine in the assessment of measured kidney function during critical illness. Clin J Am Soc Nephrol. 2023;18(8):997–1005.',
  url: 'https://pubmed.ncbi.nlm.nih.gov/37256861/', checked_scope: '抄録', doi: '10.2215/CJN.0000000000000203', pmid: '37256861', fulltext_locator_url: null,
};
const STEVENS: EditorialSource = {
  source_id: 'STEVENS', citation: 'Stevens LA, Schmid CH, Greene T, Li L, Beck GJ, Joffe MM, et al. Factors other than glomerular filtration rate affect serum cystatin C levels. Kidney Int. 2009;75(6):652–660.',
  url: 'https://pubmed.ncbi.nlm.nih.gov/19119287/', checked_scope: '抄録', doi: '10.1038/ki.2008.638', pmid: '19119287', fulltext_locator_url: null,
};
const FRICKER: EditorialSource = {
  source_id: 'FRICKER', citation: 'Fricker M, Wiesli P, Brändle M, Schwegler B, Schmid C. Impact of thyroid dysfunction on serum cystatin C. Kidney Int. 2003;63(5):1944–1947.',
  url: 'https://pubmed.ncbi.nlm.nih.gov/12675875/', checked_scope: '抄録', doi: '10.1046/j.1523-1755.2003.00925.x', pmid: '12675875', fulltext_locator_url: null,
};
const BOUILLANNE: EditorialSource = {
  source_id: 'BOUILLANNE', citation: 'Bouillanne O, Morineau G, Dupont C, Coulombel I, Vincent JP, Nicolis I, et al. Geriatric Nutritional Risk Index: a new index for evaluating at-risk elderly medical patients. Am J Clin Nutr. 2005;82(4):777–783.',
  url: 'https://pubmed.ncbi.nlm.nih.gov/16210706/', checked_scope: '抄録（本文は未確認。計算式は原著を引用した論文の方法で照合）', doi: '10.1093/ajcn/82.4.777', pmid: '16210706', fulltext_locator_url: null,
};
const KITABAYASHI: EditorialSource = {
  source_id: 'KITABAYASHI', citation: 'Kitabayashi K, Yamamoto S, Narita I. Appropriate Anthropometric Indices for Geriatric Nutritional Risk Index in Predicting Mortality in Older Japanese Patients: A Comparison of the Lorentz Formula and Body Mass Index. Tohoku J Exp Med. 2024;262(4):221–228.',
  url: 'https://pubmed.ncbi.nlm.nih.gov/38220167/', checked_scope: '抄録', doi: '10.1620/tjem.2024.J001', pmid: '38220167', fulltext_locator_url: null,
};
const ZHANG: EditorialSource = {
  source_id: 'ZHANG', citation: 'Zhang Z, Guo Y, Bi Z, Yin K, Zhang C. Preoperative low geriatric nutritional risk index and the risk of early postoperative intensive care unit admission after orthopedic surgery: a retrospective cohort study with external validation. Front Nutr. 2026;13:2001784.',
  url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC13816821/', checked_scope: '方法 2.3 の計算式', doi: '10.3389/fnut.2026.2001784', pmid: '43115308', fulltext_locator_url: null,
};
const NAKAGAWA: EditorialSource = {
  source_id: 'NAKAGAWA', citation: 'Nakagawa N, Maruyama K, Hasebe N. Utility of Geriatric Nutritional Risk Index in Patients with Chronic Kidney Disease: A Mini-Review. Nutrients. 2021;13(11):3688.',
  url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC8624060/', checked_scope: '本文のうち計算式、体重比の上限、理想体重の説明', doi: '10.3390/nu13113688', pmid: '34835944', fulltext_locator_url: null,
};
/** 4本で使う出典。公開済みの出典台帳（data/published/editorial/sources.json）は変えない。 */
export const KIDNEY_NUTRITION_SOURCES: readonly EditorialSource[] = [MATSUO, COCKCROFT, INDEXING, JSNGUIDE, PROWLE, HAINES, STEVENS, FRICKER, BOUILLANNE, KITABAYASHI, ZHANG, NAKAGAWA];

const WHEN = 'When to use BSA-indexed or non-indexed GFR の節';
const GFR_EQ = c('MATSUO', '抄録・Results（3変数の式）');
const CG = c('COCKCROFT', '抄録');
const GNRI_EQ = [c('ZHANG', '方法 2.3'), c('NAKAGAWA', 'GNRIの計算式の説明')];
const BMI_EQ = c('NAKAGAWA', '理想体重をBMI 22から求める説明');

const TWO_NUMBERS: EditorialArticle = {
  slug: 'egfr-and-ccr-two-numbers', title: 'eGFRは51、CCrは33。どちらが本当か', kind: '比較', theme: 'medication', theme_ja: '薬剤', reference_id: null,
  paragraphs: [
    { heading: null, text: `84歳の女性、身長145 cm、体重40 kg。検査票のeGFRは${small.indexed}、薬剤を確認する用紙の推算CCrは${small.ccr}でした。どちらも同じ日の採血で、血清クレアチニンは0.8 mg/dL。腎臓が急に悪くなったのでしょうか。架空の例で、2つの数字の出どころをたどります。`, citations: [GFR_EQ, CG] },
    { heading: `${small.indexed}は、体格をそろえた値`, text: `検査票のeGFRの単位は、mL/分/1.73 m²です。体の大きさが違う人どうしを比べられるように、体表面積1.73 m²の人ならいくらか、という値に直してあります。この人の体表面積は${small.area} m²です。そろえた値は、この人の体格に合わせた推算より大きくなります。`, citations: [GFR_EQ, c('BSAINDEX', `${WHEN}・Figure 4`)] },
    { heading: `1.73を外すと、${small.own}`, text: `${small.indexed}に${small.area}を掛け、1.73で割ります。答えは${small.own} mL/分。これが、この人の体格に戻したeGFR（個別化eGFR）です。薬が腎臓から出る速さを考えるときは、体格をそろえた値だと、とくに小柄な人で力を大きく見積もるおそれがあります。`, citations: [c('BSAINDEX', `${WHEN}・Figure 4`), c('JSNGUIDE', '体表面積で補正しないGFRについての抜粋')] },
    { heading: `それでも、${small.ccr}にはならない`, text: `${small.own}と${small.ccr}は、単位が同じmL/分です。それでも一致しません。eGFRは、糸球体がこし出す量を式で推し量った値です。CCrは、1分間にクレアチニンが取り除かれる血漿の量に換算した値で、尿細管から出る分も含みます。実測のCCrは、ためた尿と採血から求めます。推算CCrは、尿をためずに、年齢、体重、性別、血清クレアチニンからその値を見積もったものです。`, citations: [c('BSAINDEX', WHEN), CG] },
    { heading: null, text: '式の生まれも違います。日本人のeGFRの式は、413人のイヌリンクリアランスの実測から作られました。Cockcroft-Gault式は、249人の年齢と尿中クレアチニン排泄量の関係をもとにしています。単位を換えても、eGFRがCCrに変わることはありません。', citations: [c('MATSUO', '抄録・Study Design、Reference Test'), CG] },
    { heading: '大小の順は、人によって入れ替わる', text: '尿細管から出る分だけ、実測のCCrはGFRより大きくなるのがふつうです。この例で推算CCrのほうが小さいのは、年齢と体重の効き方が2つの式で違うためです。別の年齢や体格なら、順番は逆にもなります。「CCrは何割引き」のような換算は使えません。', citations: [c('BSAINDEX', WHEN), GFR_EQ, CG] },
    { heading: '数字の横に、3つ書き添える', text: '指標の名前（eGFRか推算CCrか）、単位（1.73 m²が付くか）、計算に使った身長と体重。この3つがあれば、次に見る人は迷いません。添付文書が指定する指標は薬によって違います。どの数字を使うかは、その指定を確かめて、医師と薬剤師が決めます。', citations: [c('JSNGUIDE', '添付文書でGFRと推算CCrが混在するという抜粋')] },
    { heading: `${small.indexed}と${small.ccr}、どちらが本当か`, text: `同じ採血から出た数字なので、この差は、腎臓が急に悪くなったしるしではありません。${small.indexed}は体格をそろえたGFR、${small.ccr}はこの体重で見積もったCCr。答えている問いが違うだけで、どちらも推算です。どちらも血清クレアチニンから出すので、筋肉が少ない人では、そろって高めに出ることがあります。`, citations: [GFR_EQ, CG, c('PROWLE', '抄録・Background and objectives')] },
  ],
  related_slugs: ['creatinine-falls-belt-loosens', 'medication-reconciliation', 'polypharmacy-overview'], flow: null,
};

const LOOSE_BELT: EditorialArticle = {
  slug: 'creatinine-falls-belt-loosens', title: 'クレアチニンが下がり、ズボンが緩んだ', kind: '測定', theme: 'sarcopenia', theme_ja: 'サルコペニア', reference_id: null,
  paragraphs: [
    { heading: null, text: `80歳の男性が、長い入院のあとの外来に来ました。血清クレアチニンは入院前の0.9から0.7 mg/dLへ下がり、eGFRは${before}から${after} mL/分/1.73 m²へ上がっています。「腎臓がよくなりましたね」と言いかけたとき、本人がズボンを引き上げました。ベルトの穴が、2つ内側になっています。架空の例です。`, citations: [GFR_EQ] },
    { heading: '下がる道は、2つある', text: '血清クレアチニンは、腎臓から出ていく量だけでなく、筋肉から作られる量でも変わります。腎臓の働きが戻れば下がり、筋肉が減って作られる量が落ちても下がります。eGFRの式に入るのは、年齢、性別、クレアチニンの3つ。ズボンが緩んだことは、式には伝わりません。', citations: [c('PROWLE', '抄録・Background and objectives'), GFR_EQ] },
    { heading: '急性腎障害がなくても、下がっていた', text: '集中治療室に5日以上入り、退院できた人を調べた研究があります。急性腎障害のなかった241人で、クレアチニンの中央値は、入院時の0.88から退院時の0.61 mg/dLへ下がっていました。著者らは、退院時の腎機能を見誤るおそれがあるとしています。重い病気のあとの話なので、どの入院にも同じ幅を当てはめることはできません。', citations: [c('PROWLE', '抄録・Results、Conclusion')] },
    { heading: 'シスタチンCなら、決着がつくか', text: 'シスタチンCは、クレアチニンより筋肉の影響を受けにくい検査です。人工呼吸を受けた38人の研究では、集中治療室を出る頃の27人で、GFRを実測しました。クレアチニンのeGFRは、平均で実測の約2倍。シスタチンCのeGFRは実測に近づきましたが、それでも22 mL/分/1.73 m²ほど高めでした。', citations: [c('HAINES', '抄録・Methods、Results')] },
    { heading: 'シスタチンCにも、別の事情がある', text: 'GFRが同じでも、CRPが高い人や糖尿病のある人では、シスタチンCが高めでした。甲状腺の働きが落ちると低く、高ぶると高くなります。脂肪の細胞もシスタチンCを作るので、大きくやせた人では、腎臓と関係なく下がることがあります。ズボンが緩むほどやせた人では、この検査も体の変化から自由ではありません。', citations: [c('STEVENS', '抄録'), c('FRICKER', '抄録・Conclusion'), c('BSAINDEX', WHEN)] },
    { heading: '検査票の横に、体の記録を並べる', text: '入院前からの体重、食事の量、歩く力や握力、採血した日の体調。クレアチニンの横に並べると、下がった理由を考える材料がそろいます。筋肉の量がふつうと大きく違う人では、シスタチンCによる評価も考えます。測るかどうか、薬の確認にどの値を使うかは、医師と薬剤師がこの記録も見て決めます。', citations: [c('JSNGUIDE', '筋肉量が標準的でない場合についての抜粋')] },
    { heading: '腎臓は、よくなったのか', text: `まだ、そうとは言えません。0.7という数字は、回復の知らせかもしれませんし、筋肉が減った跡かもしれません。両方が同時に起きていることもあります。クレアチニンだけでは、どれが、どのくらい効いたのかを見分けられません。${before}から${after}への変化を「改善」と書く前に、ベルトの穴のことを書き添えます。`, citations: [c('PROWLE', '抄録・Conclusion')] },
  ],
  related_slugs: ['egfr-and-ccr-two-numbers', 'involuntary-weight-loss', 'sarcopenia-grip'], flow: null,
};

const STILL_LOW: EditorialArticle = {
  slug: 'gnri-low-after-eating-again', title: '食事は戻った。GNRIは低いまま', kind: '総論', theme: 'nutrition', theme_ja: '低栄養', reference_id: null,
  paragraphs: [
    { heading: null, text: `86歳の女性。入院したときは食事の3割しか入らず、2週間後には、ほぼ全量を食べられるようになりました。ところが記録のGNRIは、${early}から${late}へ動いただけです。食べた分は、どこへ行ったのでしょうか。架空の例です。`, citations: [GNRI_EQ[0]!] },
    { heading: '式に、食事の欄はない', text: `GNRIに入るのは、血清アルブミン、体重、そして身長と性別から出す理想体重です。何割食べたかは入りません。この人は身長150 cm、体重は43.0から43.5 kgへ増え、アルブミンは3.0 g/dLのまま。丸める前の値は${earlyRaw}と${lateRaw}で、表示するときに一度だけ小数第1位へ丸めています。この小さな動きは、体重が増えた0.5 kgの分だけです。`, citations: GNRI_EQ },
    { heading: '2005年の研究が見ていたもの', text: 'Bouillanneらの原著は、入院した高齢者の研究です。はじめに181人を前向きに調べ、GNRIが、合併症（褥瘡か感染）と6か月以内の死亡から作った重症度の点数と関係することを示しました。続いて、高齢者のリハビリ病棟に3年間に入った2,474人でGNRIを測り、リスクの区分ごとの割合を出しています。', citations: [c('BOUILLANNE', '抄録・Design、Results')] },
    { heading: '「29」は、この人の確率ではない', text: '原著の抄録で、GNRIが82未満の群の死亡のオッズ比は29でした。大きな数ですが、95%信頼区間は5.2から161.4まで広がり、見積もりは粗いものです。オッズ比は、群と群の差を表す数です。「29倍亡くなりやすい」とも、「この人が6か月以内に亡くなる確率」とも読めません。', citations: [c('BOUILLANNE', '抄録・Results')] },
    { heading: '原著の抄録からは、分からないこと', text: '抄録が示すのは、測ったGNRIと、その後の転帰との関係です。著者らは入院時に記録するよう勧めています。食事が戻ったあとにGNRIが何点上がれば回復といえるのかは、抄録には書かれていません。', citations: [c('BOUILLANNE', '抄録・Design、Conclusion')] },
    { heading: null, text: '集団が変われば、当たり方も変わります。日本の療養型の病院で65歳以上の262人を振り返った研究では、原著と同じ理想体重の式と区分を使うと、GNRIと死亡との関連は見つかりませんでした。', citations: [c('KITABAYASHI', '抄録')] },
    { heading: '回復は、回復が見える欄に書く', text: '食べた割合と続いた日数、同じ条件で測った体重、むくみ、病気の経過、その人が楽しみにしている食べ物。GNRIとは別の行に、日付と一緒に残します。GNRIの低さだけで低栄養と決めず、診断には診断の基準を使います。', citations: [c('BOUILLANNE', '抄録・Objective'), c('GLIM', 'Table 2')] },
    { heading: '食べた分は、どこへ行ったのか', text: `消えてはいません。GNRIの式に、食べた量を書く欄がなかっただけです。${late}は、2週間の食事への採点ではありません。入院した高齢者の集団で、その後の合併症や死亡と関係した指標の値です。この人の回復は、まず食事の記録に現れています。`, citations: [GNRI_EQ[0]!, c('BOUILLANNE', '抄録・Design、Conclusion')] },
  ],
  related_slugs: ['gnri-two-answers', 'albumin-and-nutrition', 'nutrition-screening-vs-diagnosis'], flow: null,
};

const TWO_ANSWERS: EditorialArticle = {
  slug: 'gnri-two-answers', title: `同じ人のGNRIが、${lorentz('56')}と${bmi22(56)}`, kind: '比較', theme: 'nutrition', theme_ja: '低栄養', reference_id: null,
  paragraphs: [
    { heading: null, text: `転院してきた78歳の男性。身長165 cm、体重56 kg、血清アルブミン3.6 g/dL。前の病院の記録にはGNRI ${lorentz('56')}、こちらで計算すると${bmi22(56)}でした。原著の区分には、92という境があります。測った値は同じなのに、境の両側に分かれました。どちらかが間違えたのでしょうか。架空の例です。`, citations: [c('BOUILLANNE', '抄録・Results'), ...GNRI_EQ] },
    { heading: '分かれ道は、理想体重', text: `GNRIは、アルブミンの項と、「実体重 ÷ 理想体重」の項を足した値です。原著の理想体重はLorentz式。身長はcmで入れ、男性は、身長（cm）− 100 −（身長（cm）− 150）÷ 4、女性は最後を2.5で割ります。もう一つは、mに直した身長を2回掛けて22倍する、BMI 22の方法です。この男性では、${manLorentz} kgと${manBmi} kgになります。`, citations: [c('BOUILLANNE', '抄録・Objective'), ...GNRI_EQ, BMI_EQ] },
    { heading: '手で確かめる', text: `アルブミンの項は、14.89 × 3.6で53.604。体重の項は41.7 × 56 ÷ 理想体重で、${manLorentz} kgなら${(41.7 * 56 / lorentzWeight(165, 'male')).toFixed(3)}、${manBmi} kgなら${(41.7 * 56 / bmi22Weight(165)).toFixed(3)}です。足してから一度だけ丸めると、${lorentz('56')}と${bmi22(56)}になります。アルブミンがg/Lで書かれていれば36 g/Lで、掛ける数は1.489。単位と係数は、必ず組で使います。`, citations: GNRI_EQ },
    { heading: '62 kgなら、答えは一つ', text: `実体重が理想体重を超えたら、体重の比は1で止めます。この人が62 kgなら、どちらの方法でも比は1になり、GNRIは${lorentz('62')}で一致します。60 kgでは、BMI 22の方法だけが上限に届き、${lorentz('60')}と${bmi22(60)}に分かれます。途中で理想体重を61.3 kgに丸めると、60 kgのLorentz式は${roundedFirst}になってしまいます。上限を忘れると、体重が重い人ほど高い値が出てしまいます。`, citations: GNRI_EQ },
    { heading: '足し引きでは換算できない', text: `いつもLorentz式が低いわけではありません。身長145 cmの女性の理想体重は、Lorentz式で${shortLorentz} kg、BMI 22で${shortBmi} kg。165 cmの女性では${tallLorentz} kgと${tallBmi} kgで、大小が逆になります。性別と身長で差の向きが変わるので、決まった数を足して直すことはできません。`, citations: [...GNRI_EQ, BMI_EQ] },
    { heading: '92の境は、どちらのものか', text: '92などの区分を示した原著は、Lorentz式の値を使っています。BMI 22で出した値に同じ境を当てはめると、物差しと目盛りが別の組になります。日本の入院患者262人の研究でも、2つの方法の値には差がありました。著者らは、計算の方法と区切りを、患者の背景に合わせて考えるよう述べています。', citations: [c('BOUILLANNE', '抄録・Objective、Results'), c('KITABAYASHI', '抄録')] },
    { heading: '間違えたのは、どちらか', text: `どちらの計算も合っていました。欠けていたのは、理想体重の求め方のメモです。「GNRI ${lorentz('56')}（Lorentz式）」のように、方法を値の隣に書きます。前の値と比べるときは、身長、実体重、アルブミンから、同じ方法で計算し直します。値が変わったのは方法のためで、転院の間に栄養状態が動いたしるしではありません。`, citations: [c('KITABAYASHI', '抄録')] },
  ],
  related_slugs: ['gnri-low-after-eating-again', 'albumin-and-nutrition', 'nutrition-screening-vs-diagnosis'], flow: null,
};

export const KIDNEY_NUTRITION_ARTICLES: readonly EditorialArticle[] = [TWO_NUMBERS, LOOSE_BELT, STILL_LOW, TWO_ANSWERS];

/** 本文の数値を並べ直した表。本文と同じ関数の値だけを使う。 */
export const KIDNEY_NUTRITION_FIGURES: Readonly<Record<string, InlineFigure>> = {
  [TWO_NUMBERS.slug]: {
    kind: 'table', id: 'three-values', after: 4, basis: articleBasis(TWO_NUMBERS), title: '同じ採血から出た3つの値', columns: ['名前', '値と単位'],
    groups: [{ rows: [
      { header: '検査票のeGFR（体格をそろえた値）', cells: [{ text: `${small.indexed} mL/分/1.73 m²`, cite: { p: 1, sources: ['MATSUO'] } }] },
      { header: '個別化eGFR（1.73を外した値）', cells: [{ text: `${small.own} mL/分`, cite: { p: 2, sources: ['BSAINDEX'] } }] },
      { header: '推算CCr', cells: [{ text: `${small.ccr} mL/分`, cite: { p: 4, sources: ['COCKCROFT'] } }] },
    ] }],
  },
  [TWO_ANSWERS.slug]: {
    kind: 'table', id: 'two-methods', after: 3, basis: articleBasis(TWO_ANSWERS), title: '体重だけを変えて比べる', columns: ['実体重', 'Lorentz式', 'BMI 22'],
    groups: [{ rows: [56, 60, 62].map((kg) => ({
      header: `${kg} kg`, cells: [{ text: lorentz(String(kg)), cite: { p: 3, sources: ['ZHANG'] } }, { text: bmi22(kg), cite: { p: 3, sources: ['NAKAGAWA'] } }],
    })) }],
    notes: [{ label: '条件', text: '男性、身長165 cm、アルブミン3.6 g/dLの架空の例。' }, { label: '丸め方', text: `理想体重は${manLorentz} kgと${manBmi} kgのまま計算し、GNRIの表示だけを小数第1位に丸めた。` }],
  },
};

/** 検索で引く言葉（題にないもの）。 */
export const KIDNEY_NUTRITION_WORDS: Readonly<Record<string, readonly string[]>> = {
  [TWO_NUMBERS.slug]: ['腎機能', '推算CCr', 'Cockcroft-Gault', '個別化eGFR', '標準化eGFR', '体表面積', '小柄'],
  [LOOSE_BELT.slug]: ['腎機能', 'eGFR', 'シスタチンC', '筋肉量', '低筋量', '退院後'],
  [STILL_LOW.slug]: ['栄養', 'アルブミン', 'Bouillanne', '死亡', '合併症', 'オッズ比'],
  [TWO_ANSWERS.slug]: ['栄養', 'アルブミン', 'Lorentz', 'BMI 22', '理想体重', '検算'],
};
