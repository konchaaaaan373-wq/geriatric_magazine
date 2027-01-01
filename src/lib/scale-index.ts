import type { JsonLd } from './seo';
import { absoluteUrl } from './data';

// 評価尺度・診断基準一覧（確認用のビルドだけ。ADR-0021 追補）。
// 9つの記事への入口。文は各記事にある範囲だけで書き、根拠と原典は各記事に置く（ここに新しい医学的な主張を足さない）。

export const SCALE_INDEX_PATH = '/reference/scales-and-criteria/';
export const SCALE_INDEX_TITLE = '老年医学の評価尺度・診断基準一覧';
/** 道筋とトップの入口での短い名前。 */
export const SCALE_INDEX_NAME = '尺度・基準の一覧';
export const SCALE_INDEX_DESCRIPTION = 'フレイル、栄養、サルコペニア、ADLの評価尺度と診断基準9つを、確かめたいことから選べる一覧。CFS、J-CHS、Fried、基本チェックリスト、MNA-SF、GLIM、AWGS、EWGSOP2、Barthel Indexの必要な情報、限界、違いをまとめました。';

export interface Scale {
  id: string; abbr: string; name: string; slug: string;
  /** この尺度で確かめられること（臨床の問い）。 */
  question: string; needs: string; limit: string;
}
export interface ScaleGroup { id: string; name: string; purpose: string; scales: Scale[] }

export const SCALE_GROUPS: readonly ScaleGroup[] = [
  { id: 'frailty', name: 'フレイル', purpose: '体と暮らしの余力をみる', scales: [
    { id: 'cfs', abbr: 'CFS', name: 'Clinical Frailty Scale', slug: 'clinical-frailty-scale',
      question: '急な病気の前は、どう暮らしていたか',
      needs: '普段の動き、生活機能、認知の様子と、それを知る人の話',
      limit: '臨床判断なので、評価者で差が出ることがある。若い人や、安定した一つの障害だけがある人には向かない' },
    { id: 'j-chs', abbr: 'J-CHS', name: '日本版CHS基準（2020年）', slug: 'frailty-j-chs-2020',
      question: '身体的フレイルに当たるか',
      needs: '握力と通常歩行速度の実測、体重減少・疲労感・身体活動の聞き取り',
      limit: '身体面の基準。心理面と社会面は別にみる' },
    { id: 'fried', abbr: 'Fried', name: 'Friedらの表現型', slug: 'fried-phenotype',
      question: 'その論文は、何をフレイルと呼んでいるか',
      needs: '原法か修正版か。各項目の測り方と区切りの値',
      limit: '米国の集団から決めた値。日本の高齢者にはJ-CHSがある' },
    { id: 'kcl', abbr: 'KCL', name: '基本チェックリスト', slug: 'kihon-checklist',
      question: '暮らしのどこに困りごとがあるか',
      needs: '25項目の回答と、行政の基準で読むか総点で読むか',
      limit: '総点は、介護予防の事業の対象を決める基準ではない' },
  ] },
  { id: 'nutrition', name: '栄養', purpose: 'おそれを拾い、診断につなぐ', scales: [
    { id: 'mna-sf', abbr: 'MNA-SF', name: '簡易栄養状態評価表', slug: 'mna-sf-scope',
      question: '低栄養のおそれがあるか',
      needs: '公式の用紙、普段の食事を知る人の話、BMI（測れなければ下腿周囲長を使う版）',
      limit: 'スクリーニングの道具。点だけで低栄養とは診断しない' },
    { id: 'glim', abbr: 'GLIM', name: '低栄養の診断基準', slug: 'glim-diagnosis',
      question: '低栄養と診断できるか、どのくらい重いか',
      needs: 'スクリーニングの結果、体重の経過、BMI、筋肉量、食事量、病気や炎症',
      limit: '重症度を分けるアジアのBMIには、合意された値がない' },
  ] },
  { id: 'sarcopenia', name: 'サルコペニア', purpose: '筋力と筋量を合わせてみる', scales: [
    { id: 'awgs', abbr: 'AWGS', name: 'アジアの診断基準（2025年）', slug: 'sarcopenia-awgs-2025',
      question: 'アジアの基準で、サルコペニアに当たるか',
      needs: '年齢、性別、握力、四肢骨格筋量。筋量は測定法と補正の方法も',
      limit: '握力だけでは診断しない。50歳未満の値はない' },
    { id: 'ewgsop2', abbr: 'EWGSOP2', name: '欧州の診断基準（2019年）', slug: 'sarcopenia-ewgsop2',
      question: '欧州の基準では、どの段階まで言えるか',
      needs: '握力か椅子からの立ち上がり、筋量か筋質。重症度には身体機能',
      limit: '欧州の集団が中心。筋量や筋質を測るまで、診断は確定しない' },
  ] },
  { id: 'adl', name: 'ADL', purpose: '手助けが要る動作をみる', scales: [
    { id: 'barthel', abbr: 'Barthel', name: 'バーセルインデックス（BI）', slug: 'barthel-index',
      question: 'いま、どの動作に手助けが要るか',
      needs: '使う版と満点、評価した日と場所、動作ごとの手助け',
      limit: '認知機能、買い物、薬の管理は点に表れない。満点でも困りごとは残りうる' },
  ] },
];
export const SCALES: readonly Scale[] = SCALE_GROUPS.flatMap((g) => g.scales);
export const scaleForSlug = (slug: string): Scale | undefined => SCALES.find((s) => s.slug === slug);

/** 説明用の架空の例。握力は、AWGS 2025（65歳以上の女性）では低筋力、EWGSOP2では低筋力に当たらない値。 */
export const CASE_GRIP = 17;
export const SCALE_CASE = {
  title: '入院してから、歩けなくなった人',
  intro: '82歳の女性。肺炎で入院して7日目、一人では歩けない。入院前は、屋内を杖で歩き、買い物は家族と一緒に行っていた。',
  steps: [
    { when: '入院の2週間前', what: '普段の暮らし', scales: ['cfs'],
      text: '本人と家族に、熱が出る前の様子を聞きます。CFSでみるのは、この時の状態です。いま歩けないことは、点に含めず別に書きます。' },
    { when: '入院7日目', what: '今の手助け', scales: ['barthel'],
      text: '起き上がりや移動に、どんな手助けが要るか。Barthel Indexは、評価した日、版、満点を添えて書きます。CFSの代わりにはなりません。' },
    { when: '同じ頃', what: '食事と体重', scales: ['mna-sf', 'glim'],
      text: 'MNA-SFで「低栄養のおそれ」となったら、そこで終えず、体重の経過や食事量、病気の影響を確かめ、GLIMで診断できるかをみます。' },
    { when: '測れるとき', what: '筋力と筋量', scales: ['awgs', 'ewgsop2'],
      text: `握力は${CASE_GRIP} kgでした。AWGSでは低筋力に当たり、EWGSOP2では当たりません。当たる場合も、握力だけで診断は確定しません。急な病気の後に測ったことも書いておきます。` },
  ],
} as const;

export const SCALE_PAIRS: readonly { a: string; b?: string; title: string; difference: string; example: string }[] = [
  { a: 'cfs', b: 'barthel', title: 'CFSとBarthel Index', difference: 'CFSは急な病気の前の状態、Barthel Indexは評価した時点の動作をみる。',
    example: '入院前は一人で外出、いまは移動に介助。二つの時点を並べて書く。' },
  { a: 'mna-sf', b: 'glim', title: 'MNA-SFとGLIM', difference: 'MNA-SFはおそれを拾う。GLIMは、表現型と病因を1つ以上ずつ確かめて診断する。',
    example: 'MNA-SFが7点。区分の名前は「低栄養」でも、GLIMの診断はまだついていない。' },
  { a: 'awgs', b: 'ewgsop2', title: 'AWGSとEWGSOP2', difference: '握力の基準値も、身体機能の扱いも違う。EWGSOP2では重症度をみるために、AWGSでは転帰として使う。',
    example: '70歳の男性で握力27 kg。AWGSでは低筋力に当たり、EWGSOP2では当たらない。' },
  { a: 'fried', b: 'j-chs', title: 'FriedとJ-CHS', difference: '5項目の考え方は同じで、測り方と値が違う。',
    example: '6か月で意図せず3 kg減った。J-CHSの体重減少に当たるが、Friedの原法では1年間の減り方を確かめる。' },
  { a: 'kcl', title: 'KCLの二つの読み方', difference: '行政の基準は領域ごとに、研究のフレイルは25項目の総点でみる。',
    example: '運動器が1項目、口腔が2項目。総点は3でも、行政の口腔の基準に当たる。' },
  { a: 'barthel', title: 'Barthel Indexの満点', difference: '100点満点と20点満点があり、段階を増やした改変版もある。',
    example: '紹介状に「BI 20点」とだけある。満点と版が分かるまで、解釈しない。' },
];

/** 画面に見えている一覧と同じ並びの構造化データ。 */
export const scaleIndexJsonLd = (path: (slug: string) => string): JsonLd => ({
  '@context': 'https://schema.org', '@type': 'CollectionPage',
  name: SCALE_INDEX_TITLE, description: SCALE_INDEX_DESCRIPTION, url: absoluteUrl(SCALE_INDEX_PATH), inLanguage: 'ja',
  mainEntity: { '@type': 'ItemList', numberOfItems: SCALES.length,
    itemListElement: SCALES.map((s, i) => ({ '@type': 'ListItem', position: i + 1, name: `${s.abbr}（${s.name}）`, url: absoluteUrl(path(s.slug)) })) },
});
