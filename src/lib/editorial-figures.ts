import type { ConceptCitation } from '../../pipeline/concept/content';
import type { EditorialArticle } from '../../pipeline/editorial-publication';
import { sha256 } from '../../pipeline/hash';

// 編集初版の解説の冒頭に置く図表の定義。
// 文言は公開済みの本文を言い換えたもので、出典は本文の段落の引用を参照する（新しい出典・基準値は足さない）。
// 本文にない基準値・評価票の項目を載せるときは、原典照合と利用条件の確認を経てから追加する。
// basis は、図表を作ったときの本文（段落の文と引用）の指紋。本文が改訂されたら図表を出さず、単体試験で作り直しを促す。

/** 本文の何番目の段落の引用を使うか。sources を指定すると、その出典だけに絞る。 */
export interface FigureCite { p: number; sources?: string[] }
/** 図表の1行。text の **〜** は強調（「かつ」「または」など判定の条件）として表示する。 */
export interface FigureText { text: string; cite?: FigureCite }
export interface FigureGroup { label: string; qualifier?: string; items?: string[]; cite?: FigureCite }
export interface FigureDecision { condition: string; result: string; cite: FigureCite }
export interface FigureCriteria { groups: FigureGroup[]; decision?: FigureDecision }
export interface FigureStep { heading: string; lead?: FigureText; criteria?: FigureCriteria; lines?: FigureText[] }
/** header のない行は、まとまりの見出し（観点）の下に値だけを並べる（2つを比べる表）。 */
export interface FigureRow { header?: string; cells: FigureText[] }
export interface FigureRowGroup { label?: string; rows: FigureRow[] }
/** cite がない注記は、本文や出典によらない編集上の説明（記入例の断りなど）に限る。 */
export interface FigureNote { label: string; text?: string; items?: string[]; cite?: FigureCite }

interface FigureBase { id: string; basis: string; title: string; lead?: FigureText; notes?: FigureNote[] }
export interface StepsFigure extends FigureBase { kind: 'steps'; steps: FigureStep[] }
export interface CriteriaFigure extends FigureBase { kind: 'criteria'; criteria: FigureCriteria; lines?: FigureText[] }
/** wideHeader：行の見出し（場面など）が長く、値が短い表。見出しの列を広く取る。 */
export interface TableFigure extends FigureBase { kind: 'table'; columns: string[]; groups: FigureRowGroup[]; wideHeader?: boolean }
export type EditorialFigure = StepsFigure | CriteriaFigure | TableFigure;

const FIGURES: Record<string, EditorialFigure> = {
  'sarcopenia-awgs-2025': {
    kind: 'criteria', id: 'awgs-criteria', basis: 'edeb14c9314fc783', title: '診断に必要な2つの条件',
    criteria: {
      groups: [
        { label: '低筋力', items: ['握力で評価'], cite: { p: 1 } },
        { label: '低筋量', items: ['四肢骨格筋量をDXAまたはBIAで測定'], cite: { p: 2 } },
      ],
      decision: { condition: '両方を満たす場合', result: 'サルコペニアと診断', cite: { p: 0, sources: ['AWGS25'] } },
    },
    lines: [{ text: '身体機能は転帰の評価に用います。', cite: { p: 0, sources: ['AWGS25'] } }],
  },
  'sarcopenia-awgs-comparison': {
    kind: 'table', id: 'awgs-editions', basis: 'cc8b9342d7c49f7e', title: 'AWGSの版による診断条件の違い',
    columns: ['版', 'サルコペニアの診断条件'],
    groups: [{ rows: [
      { header: '2014年版・2019年版', cells: [{ text: '低筋量 ＋（低筋力 **または** 身体機能低下）', cite: { p: 0, sources: ['AWGS14', 'AWGS19'] } }] },
      { header: '2025年版', cells: [{ text: '低筋量 **かつ** 低筋力', cite: { p: 0, sources: ['AWGS25'] } }] },
    ] }],
  },
  'malnutrition-glim': {
    kind: 'steps', id: 'glim-flow', basis: 'b2e9e4acac7ed627', title: '診断の流れ',
    steps: [
      { heading: '栄養リスクのスクリーニング', lines: [{ text: '先に栄養リスクをスクリーニングし、その後で低栄養の診断に進みます。', cite: { p: 0 } }] },
      {
        heading: '診断条件',
        criteria: {
          groups: [
            { label: '表現型基準', qualifier: 'いずれか1つ以上', items: ['体重減少', '低BMI', '筋肉量減少'], cite: { p: 1 } },
            { label: '病因基準', qualifier: 'いずれか1つ以上', items: ['摂取または吸収の低下', '疾患負荷・炎症'], cite: { p: 1 } },
          ],
          decision: { condition: '表現型基準と病因基準の両方を満たす場合', result: '低栄養と診断', cite: { p: 0 } },
        },
        lines: [{ text: '各項目の当てはまり方は、原典の測定条件と対象集団で確認します。', cite: { p: 1 } }],
      },
      {
        heading: '重症度評価',
        lines: [
          { text: '低栄養と診断した後、**表現型基準**を使って重症度を評価します。', cite: { p: 2 } },
          { text: '記録には、診断に使った表現型と病因の根拠を残します。', cite: { p: 2 } },
        ],
      },
    ],
  },
  'delirium-4at': {
    kind: 'table', id: 'four-at-settings', basis: '33c149e59bee1b34', title: 'せん妄の兆候があるときの評価法', wideHeader: true,
    lead: { text: '病院や長期ケアの場で兆候が認められたら、場面に合う方法で評価します。', cite: { p: 0 } },
    columns: ['場面', '評価法'],
    groups: [{ rows: [
      { header: '集中治療室・術後回復室以外', cells: [{ text: '4AT', cite: { p: 0 } }] },
      { header: '集中治療室・術後回復室', cells: [{ text: 'CAM-ICU **または** ICDSC', cite: { p: 0 } }] },
    ] }],
    notes: [
      { label: '記録すること', items: ['使った評価法', '評価した時点', '情報が足りないときは、普段の状態を知る人に確認できたか'], cite: { p: 1 } },
      { label: '結果の読み方', text: '観察された経過や臨床評価とあわせて解釈し、原因を調べる工程とは分けて伝えます。', cite: { p: 2 } },
    ],
  },
  cga: {
    kind: 'steps', id: 'cga-flow', basis: 'e4f79e3c38868eec', title: '評価からケア計画まで',
    steps: [
      {
        heading: '4つの領域をあわせて把握する',
        lead: { text: '診療やケアの計画に結びつけるため、次の4つを把握します。', cite: { p: 0, sources: ['CGA24', 'CGAREV'] } },
        criteria: { groups: [{ label: '疾患・治療' }, { label: '身体機能' }, { label: '認知・気分' }, { label: '生活環境・支援' }] },
      },
      { heading: '本人の希望と照らし合わせる', lines: [{ text: '分かったことに、本人の希望を加えて整理します。', cite: { p: 2 } }] },
      {
        heading: 'ケア計画にまとめる',
        lines: [{ text: '担当者と次の確認時期も書き込みます。', cite: { p: 2 } }],
      },
    ],
    notes: [
      { label: 'CGAの研究や仕組みを読むとき', text: '誰がどの場で評価し、その結果を誰が計画に反映できるかも確かめます。', cite: { p: 1 } },
    ],
  },
  'dysphagia-diet-2021': {
    kind: 'table', id: 'diet-record', basis: 'c5f9358c0a4da424', title: '食事ととろみを分けて記録する',
    lead: { text: '食事の形態と飲料のとろみは、別々の欄に記録します。', cite: { p: 1 } },
    columns: ['記録する項目', '書く内容'],
    groups: [
      { label: '食事', rows: [
        { header: '食形態', cells: [{ text: '学会分類2021の食事の分類で、該当するコード', cite: { p: 1 } }] },
        { header: '調理条件', cells: [{ text: '記入例：主菜を細かく刻み、あんでまとめた' }] },
        { header: '食べたときに困った点', cells: [{ text: '記入例：口の中でばらけ、飲み込むまでに時間がかかった' }] },
      ] },
      { label: '飲料', rows: [
        { header: 'とろみ', cells: [{ text: '学会分類2021のとろみの分類で、該当する程度', cite: { p: 1 } }] },
      ] },
    ],
    notes: [
      { label: '呼び方だけで伝えない', text: '「やわらかい食事」のような呼び方は、施設によって内容が違うことがあります。', cite: { p: 0 } },
      { label: '食事を決めるとき', text: '分類に加えて、その人の嚥下評価と食べる場面も照らし合わせます。', cite: { p: 2 } },
      { label: '記入例について', text: '調理条件と困った点の記入例は、書き方を示すために編集部が作ったものです。特定のコードに当たる調理法を示すものではありません。' },
    ],
  },
  'frailty-fried-phenotype': {
    kind: 'steps', id: 'fried-flow', basis: '0324703b0004c976', title: '原著の判定の流れ',
    steps: [
      {
        heading: '5項目を確認する',
        lead: { text: '体重減少、疲労感、握力低下、歩行の遅さ、身体活動の低下を組み合わせて、身体的フレイルを捉えます。', cite: { p: 0 } },
        criteria: { groups: [{ label: '体重減少' }, { label: '疲労感' }, { label: '握力低下' }, { label: '歩行の遅さ' }, { label: '身体活動の低下' }] },
      },
      { heading: '該当した項目を数える', lines: [{ text: '5項目それぞれの該当・非該当を確かめ、該当数を合計します。', cite: { p: 0 } }] },
      {
        heading: '該当数で区分を確認する',
        criteria: { groups: [
          { label: '3項目以上', items: ['フレイル'], cite: { p: 0 } },
          { label: '1〜2項目', items: ['中間の状態'], cite: { p: 0 } },
        ] },
      },
    ],
    notes: [
      { label: '研究を読むとき', text: '「Fried基準」が原著どおりか、対象集団に合わせた修正版かを方法欄で確かめます。J-CHSは日本の高齢者向けに測定条件を調整した版です。', cite: { p: 1 } },
      { label: '結果を共有するとき', text: '使った版と、該当した項目を書いておきます。', cite: { p: 2 } },
    ],
  },
  'malnutrition-screening': {
    kind: 'steps', id: 'nutrition-screening-flow', basis: 'a05223eccdffb930', title: '陽性のあとに調べること',
    steps: [
      { heading: 'スクリーニング', lines: [{ text: '詳しい栄養評価が必要な人を見つけます。', cite: { p: 0 } }] },
      {
        heading: '詳しい評価',
        lines: [
          { text: 'GLIM 2019では、リスクの判定に続いて、体の変化とその原因に関する項目を確認します。', cite: { p: 0 } },
          { text: '体重減少が分からないときは、以前の測定値を探したり、摂取の経過を尋ねたりします。', cite: { p: 1 } },
        ],
      },
      {
        heading: '結果を伝える',
        lines: [
          { text: '陽性という判定と一緒に、利用できた情報と欠けている情報を伝えます。', cite: { p: 1 } },
          { text: '評価した日、用いたスクリーニング法、追加評価の結果は分けて記録します。', cite: { p: 2 } },
        ],
      },
    ],
  },
  'dysphagia-screening': {
    kind: 'steps', id: 'swallowing-screening-flow', basis: '0b1cda2eda4cfd4a', title: 'スクリーニングから詳しい評価まで',
    steps: [
      { heading: 'スクリーニング', lines: [{ text: '食事中のせきなど観察できる兆候から、嚥下に問題がありそうな人を見つけます。', cite: { p: 0 } }] },
      {
        heading: '結果を引き継ぐ',
        lines: [{ text: '使った方法、実施した条件、観察したことを伝えます。方法を変えたときや実施できなかったときは、その経緯も残します。', cite: { p: 1 } }],
      },
      {
        heading: '詳しい評価につなぐ',
        lead: { text: '見つけた兆候と知りたいことに応じて、評価を選びます。', cite: { p: 2 } },
        criteria: { groups: [{ label: '病歴や食事場面を詳しく見る評価' }, { label: '画像や内視鏡で調べる評価' }] },
      },
    ],
  },
  'dysphagia-instrumental': {
    kind: 'table', id: 'vf-ve-comparison', basis: 'baa4355439932a9e', title: 'VFとVEの違い',
    columns: ['VF（嚥下造影検査）', 'VE（嚥下内視鏡検査）'],
    groups: [
      { label: '方法', rows: [{ cells: [{ text: 'X線透視を使う', cite: { p: 0 } }, { text: '鼻から内視鏡を入れる', cite: { p: 0 } }] }] },
      { label: '観察すること', rows: [{ cells: [{ text: '食べ物の通過と嚥下の動き', cite: { p: 0 } }, { text: '咽頭・喉頭の様子、唾液や食べ物が残る様子', cite: { p: 0 } }] }] },
      { label: '知りたいことの例', rows: [{ cells: [{ text: '口の中の動きも含めた通過', cite: { p: 1 } }, { text: '咽頭の状態や分泌物', cite: { p: 1 } }] }] },
    ],
    notes: [
      { label: '申し送りに書くこと', items: ['試した食形態', '姿勢', '観察されたこと', 'その日に本人がどの程度食べられたか'], cite: { p: 2 } },
    ],
  },
  'medication-pim-criteria': {
    kind: 'table', id: 'pim-criteria-comparison', basis: 'bba35d6876a8a5dd', title: 'Beers基準とSTOPP/STARTの違い',
    columns: ['Beers基準', 'STOPP/START'],
    groups: [{ label: '検討すること', rows: [{ cells: [
      { text: '主に米国の高齢者で、注意が要る薬物使用', cite: { p: 0, sources: ['BEERS'] } },
      { text: '処方中の問題に加え、抜けている治療の候補を別の視点で', cite: { p: 0, sources: ['STOPP'] } },
    ] }] }],
    notes: [
      { label: '研究結果を比べるとき', items: ['使用した版', '対象者', '処方漏れを集計に含めたか'], cite: { p: 1 } },
      { label: '現場で記録するとき', text: 'どの基準に該当したかと、その人に見直しが必要な理由を分けて書きます。', cite: { p: 2 } },
    ],
  },
  'falls-risk-stratification': {
    kind: 'steps', id: 'falls-risk-flow', basis: '3bbedf2cc6ae1a25', title: '評価経路の流れ',
    steps: [
      {
        heading: '使う場面を確かめる',
        lines: [
          { text: '地域で暮らす高齢者向けの評価経路です。', cite: { p: 0 } },
          { text: '病院や入所施設で使うときは、施設ごとの評価の考え方を先に確認します。', cite: { p: 1 } },
        ],
      },
      {
        heading: '手がかりを集める',
        lead: { text: '次のような情報から、詳しい評価が必要な人を見つけます。', cite: { p: 0 } },
        criteria: { groups: [
          { label: '過去の転倒' }, { label: '歩行・バランスの問題' }, { label: 'けがを伴った転倒' },
          { label: '繰り返した転倒' }, { label: '起き上がれなかった状況' },
        ] },
      },
      {
        heading: 'リスク区分を記録する',
        lines: [
          { text: '区分には、どの場面で使う評価経路かを添えます。', cite: { p: 1 } },
          { text: '境界値や測定条件を記録票に載せるときは、採用するガイドラインの表と対象者の範囲に戻ります。', cite: { p: 2 } },
        ],
      },
    ],
  },
};

/** 本文（段落の文と引用）の指紋。図表の basis と比べる。 */
export const articleBasis = (article: EditorialArticle) => sha256(article.paragraphs).slice(0, 16);

/** 定義された図表。本文の指紋は確かめない（試験用）。 */
export const figureDefinition = (referenceId: string): EditorialFigure | undefined =>
  Object.hasOwn(FIGURES, referenceId) ? FIGURES[referenceId] : undefined;

/** 公開する図表。本文が図表を作ったときの版から変わっていれば出さない。 */
export function figureFor(article: EditorialArticle): EditorialFigure | undefined {
  const figure = article.reference_id ? figureDefinition(article.reference_id) : undefined;
  return figure && figure.basis === articleBasis(article) ? figure : undefined;
}

export const figuredReferenceIds = () => Object.keys(FIGURES);

/** 図表の引用を本文の段落の引用から取り出す。見つからなければ公開ビルドを止める。 */
export function figureCitations(article: EditorialArticle, cite: FigureCite): ConceptCitation[] {
  const paragraph = article.paragraphs[cite.p];
  const citations = (paragraph?.citations ?? []).filter(({ source_id }) => !cite.sources || cite.sources.includes(source_id));
  if (citations.length === 0) throw new Error(`Editorial figure: ${article.slug} paragraph ${cite.p} has no citation for ${cite.sources?.join(',') ?? 'any source'}`);
  return citations;
}

/** 図表に出てくる引用をすべて列挙する（試験用）。 */
export function figureCites(figure: EditorialFigure): FigureCite[] {
  const texts: (FigureText | undefined)[] = [figure.lead];
  const cites: (FigureCite | undefined)[] = [];
  const criteria = (c?: FigureCriteria) => {
    if (!c) return;
    cites.push(...c.groups.map((g) => g.cite), c.decision?.cite);
  };
  if (figure.kind === 'steps') {
    for (const step of figure.steps) { texts.push(step.lead, ...(step.lines ?? [])); criteria(step.criteria); }
  } else if (figure.kind === 'criteria') {
    criteria(figure.criteria); texts.push(...(figure.lines ?? []));
  } else {
    for (const group of figure.groups) for (const row of group.rows) texts.push(...row.cells);
  }
  cites.push(...texts.map((t) => t?.cite), ...(figure.notes ?? []).map((n) => n.cite));
  return cites.filter((c): c is FigureCite => c !== undefined);
}

/** **〜** を強調として分ける。 */
export function emphasisParts(text: string): { text: string; strong: boolean }[] {
  return text.split('**').map((part, i) => ({ text: part, strong: i % 2 === 1 })).filter((part) => part.text.length > 0);
}
