import type { ConceptCitation } from '../../pipeline/concept/content';
import type { EditorialArticle } from '../../pipeline/editorial-publication';
import { sha256 } from '../../pipeline/hash';

// 編集初版の解説の冒頭に置く図表と、本文の途中に置く図表の定義。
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
/** headerWidth：行の見出しの列の幅。wide は見出し（場面など）が長く値が短い表、narrow は見出しが年などの短い語の表。行の見出しがある表にだけ使う。 */
export interface TableFigure extends FigureBase { kind: 'table'; columns: string[]; groups: FigureRowGroup[]; headerWidth?: 'wide' | 'narrow' }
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
    kind: 'table', id: 'four-at-settings', basis: '33c149e59bee1b34', title: 'せん妄の兆候があるときの評価法', headerWidth: 'wide',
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
  },  'frailty-frailty-index': {
    kind: 'steps', id: 'fi-calculation', basis: '4fc8d4db16edf55b', title: '計算の手順',
    steps: [
      {
        heading: '項目を選ぶ',
        lead: { text: '項目には、次のような健康上の問題が入り得ます。', cite: { p: 1 } },
        criteria: { groups: [{ label: '疾患' }, { label: '症状' }, { label: '生活機能' }] },
      },
      { heading: '項目ごとに点数をつける', lines: [{ text: '各項目を0〜1の値で表します。', cite: { p: 0 } }] },
      { heading: '合計を項目数で割る', lines: [{ text: '点数の合計を、評価に使った項目数で割った割合がFIです。', cite: { p: 0 } }] },
    ],
    notes: [
      { label: '報告の方法で確かめること', items: ['項目数', '回答できなかった項目の扱い', '各項目の符号化'], cite: { p: 2 } },
      { label: '研究どうしを比べるとき', text: '同じFIという名称でも、項目セットとデータの出所を確かめます。', cite: { p: 1 } },
      { label: '数値だけでは分からないこと', text: 'どの困り事が積み上がったかは、FIの数値だけでは分かりません。', cite: { p: 2 } },
    ],
  },
  'frailty-clinical-frailty-scale': {
    kind: 'steps', id: 'cfs-record', basis: '9210c783aff3bbce', title: '評価から記録まで',
    steps: [
      { heading: '情報を集める', lines: [{ text: '生活機能など、臨床で得た情報を集めます。', cite: { p: 0 } }] },
      { heading: '程度をまとめる', lines: [{ text: '評価者が情報を合わせて判断し、健常さやフレイルの程度をまとめます。', cite: { p: 0 } }] },
      {
        heading: '記録する',
        lead: { text: '点数とあわせて、次の情報を添えます。', cite: { p: 2, sources: ['CFS'] } },
        criteria: { groups: [{ label: '評価日' }, { label: '参照した生活状況' }, { label: '判断の根拠' }] },
        lines: [{ text: '使った版も書いておくと、論文や他の記録と比べやすくなります。', cite: { p: 1 } }],
      },
    ],
    notes: [
      { label: '版の移り変わり', text: '初期の7段階版は2007年に9段階へ拡張され、2020年のVersion 2.0で説明やラベルが更新されました。', cite: { p: 1 } },
      { label: '原本や翻訳を使うとき', text: '開発元が案内する版と利用手続きを確かめます。', cite: { p: 2, sources: ['CFSRIGHTS'] } },
    ],
  },
  'frailty-kihon-checklist': {
    kind: 'steps', id: 'kcl-use', basis: '0e18330c8f337c6e', title: '使い方の流れ',
    steps: [
      {
        heading: '目的と採点法を決める',
        lines: [
          { text: '自治体の介護予防事業で対象を把握する用途があり、研究ではフレイルの把握にも使われています。', cite: { p: 0 } },
          { text: '記録や研究では、どの目的で、どの採点法を使ったかを明示します。', cite: { p: 1 } },
        ],
      },
      { heading: '質問で情報を集める', lines: [{ text: '体力の測定を含むJ-CHSと違い、生活上の情報を質問から集めます。', cite: { p: 1 } }] },
      {
        heading: '困っている領域を聞き取る',
        lead: { text: '合計だけで面談を終えず、本人が困っている領域を聞き取る入口にします。', cite: { p: 2 } },
        criteria: { groups: [{ label: '例：外出が減ったとき', qualifier: 'それぞれ別に確認', items: ['移動能力', '移動手段', '本人の希望'], cite: { p: 2 } }] },
      },
    ],
  },
  'medication-beers-2023': {
    kind: 'steps', id: 'beers-use', basis: '64fbb1fa08a925cf', title: '基準を当てはめる流れ',
    steps: [
      {
        heading: '対象を確かめる',
        criteria: { groups: [
          { label: '想定する人', items: ['米国の外来、急性期、施設などの65歳以上'], cite: { p: 0 } },
          { label: '適用外', items: ['ホスピスと終末期ケア'], cite: { p: 0 } },
        ] },
      },
      {
        heading: '該当した条件を確かめる',
        lead: { text: '薬名に該当したら、どちらの条件に当たるかを確かめます。', cite: { p: 1 } },
        criteria: { groups: [{ label: '一般に注意が要る薬' }, { label: '特定の疾患・状況で注意が要る薬' }] },
        lines: [{ text: '該当した条件と、本人の治療目的を揃えて確認します。', cite: { p: 1 } }],
      },
      { heading: '国内の情報と照らす', lines: [{ text: '国内で使われる薬と原著の想定が違う場合は、国内の指針や添付文書も参照します。', cite: { p: 2 } }] },
    ],
    notes: [
      { label: '症例の検討で記録すること', items: ['基準の版', '該当した条件', '本人にとっての利益と負担'], cite: { p: 2 } },
    ],
  },
  'medication-stopp-start-v3': {
    kind: 'table', id: 'stopp-start-views', basis: 'f1bd762aa6b0ca5b', title: 'STOPPとSTARTの視点',
    lead: { text: '処方の見直しでは、2つの視点の両方を確かめます。', cite: { p: 1 } },
    columns: ['STOPP', 'START'],
    groups: [
      { label: '検討すること', rows: [{ cells: [{ text: '不適切となり得る処方', cite: { p: 0 } }, { text: '適応があるのに処方されていない可能性', cite: { p: 0 } }] }] },
      { label: '見直しで確かめること', rows: [{ cells: [{ text: '薬を減らす余地', cite: { p: 1, sources: ['STOPP'] } }, { text: 'まだ十分に扱えていない治療の必要性', cite: { p: 1, sources: ['STOPP'] } }] }] },
    ],
    notes: [
      { label: '検討に添える情報', items: ['本人が使っている薬の一覧', 'アレルギー歴', '併存疾患', '今の治療目標'], cite: { p: 1 } },
      { label: '引用・記録するとき', text: '第3版の基準項目を引用するときは訂正も確かめ、どちらの視点で評価したかと版を記録します。', cite: { p: 2 } },
    ],
  },
  'malnutrition-mna-sf': {
    kind: 'steps', id: 'mna-sf-flow', basis: '09258a6437785f4a', title: '評価から診断までの流れ',
    steps: [
      {
        heading: 'MNA-SFで評価する',
        lines: [
          { text: '高齢者の栄養状態を、短い評価で把握します。', cite: { p: 0 } },
          { text: 'BMIが得られない場合に下腿周囲長を用いる選択肢も、改訂版の妥当性研究で検討されました。', cite: { p: 0 } },
        ],
      },
      { heading: '詳しい評価へつなぐ', lines: [{ text: '結果は、迅速に詳しい評価へつなぐ手がかりになります。', cite: { p: 1, sources: ['MNA'] } }] },
      {
        heading: 'GLIMで診断する場合',
        lead: { text: '次のような追加情報を集め、該当する基準自体を確認します。', cite: { p: 1, sources: ['GLIM'] } },
        criteria: { groups: [{ label: '体重' }, { label: '筋量' }, { label: '摂取状況' }] },
      },
    ],
    notes: [
      { label: '記録に添えること', items: ['MNA-SFの版', '測定に使用した情報', '測れなかった項目'], cite: { p: 2 } },
      { label: '経過を追うとき', text: '原著の報告年が違う版や、別の短縮尺度の点数とは混ぜずに追います。', cite: { p: 2 } },
    ],
  },
  'oral-hypofunction': {
    kind: 'criteria', id: 'oral-function-domains', basis: '2c138b65ddd8356e', title: '評価の枠組み',
    criteria: { groups: [
      { label: '口腔機能低下症の評価で見る機能', items: ['口腔の清潔さ', '乾燥', '咬合', '唇や舌の運動', '舌の力', '咀嚼', '嚥下'], cite: { p: 0 } },
    ] },
    lines: [
      { text: 'オーラルフレイルのチェックは口の困り事を早めに拾い、口腔機能低下症の評価は複数の機能を検査して判断します。得られる情報の種類が違います。', cite: { p: 1 } },
    ],
    notes: [
      { label: '受診時に伝えること', items: ['食べにくいと感じる食品', '口の乾きが困る場面'], cite: { p: 2 } },
      { label: '検査条件', text: '版ごとの個々の検査条件は学会文書で確認します。', cite: { p: 2 } },
    ],
  },
  'dysphagia-iddsi': {
    kind: 'steps', id: 'iddsi-handoff', basis: '4f2e255e9db48cf4', title: '食形態の指定を引き継ぐ',
    steps: [
      { heading: '分類名を確かめる', lines: [{ text: '別の施設から食形態の指定を受け取ったら、どの分類名で表したかをまず確認します。', cite: { p: 1 } }] },
      { heading: '名称や番号だけで読み替えない', lines: [{ text: '別方式に読み替えると、実際に意図した性状を取り違えるおそれがあります。', cite: { p: 1 } }] },
      {
        heading: '伝えるときに残す',
        lead: { text: '伝達では、次の両方を残します。', cite: { p: 2 } },
        criteria: { groups: [{ label: 'レベル名' }, { label: '提供時に確認したこと' }] },
        lines: [{ text: '同じ食品を作る場面や、他施設への移行に役立ちます。', cite: { p: 2 } }],
      },
    ],
    notes: [
      { label: '版', text: '公式資料では、2026年12月の確認時点で枠組みが2.2版、検査方法が2.0版と案内されています。', cite: { p: 0 } },
    ],
  },
  'physical-function-grip': {
    kind: 'steps', id: 'grip-record', basis: '200b1be613f61d9c', title: '握力値に添える情報',
    steps: [
      {
        heading: '測定条件を残す',
        lead: { text: '同じ人の経過を追うときは、次の条件を残します。', cite: { p: 1 } },
        criteria: { groups: [{ label: '使用機器' }, { label: '左右' }, { label: '姿勢' }, { label: '測定回数' }, { label: '採用した値の取り方' }] },
        lines: [{ text: '手の痛みや動かしにくさがあるときは、その状態も数値と一緒に伝えます。', cite: { p: 1 } }],
      },
      { heading: '基準の数値と比べる', lines: [{ text: '評価した年齢区分と基準の版を併記します。', cite: { p: 2 } }] },
      { heading: '筋量と組み合わせて読む', lines: [{ text: '握力の結果は、筋量の測定結果と組み合わせて読みます。', cite: { p: 2 } }] },
    ],
    notes: [
      { label: '前回値と比べるとき', text: '測定条件ごとに記録しておくと、違いが筋力の変化か測り方の違いかを考えやすくなります。', cite: { p: 0 } },
    ],
  },  'frailty-assessment-comparison': {
    kind: 'table', id: 'assessment-purposes', basis: '049c6751ef06c47f', title: '目的と評価法',
    columns: ['評価の目的', '評価法'], headerWidth: 'wide',
    groups: [{ rows: [
      { header: '身体的な表現型を分類する', cells: [{ text: 'Friedの表現型', cite: { p: 0, sources: ['FRIED'] } }] },
      { header: '健康上の欠損を数える', cells: [{ text: 'Frailty Index', cite: { p: 0, sources: ['FI'] } }] },
      { header: '臨床判断を要約する', cells: [{ text: 'Clinical Frailty Scale', cite: { p: 0, sources: ['CFS'] } }] },
      { header: '質問から生活上の問題を拾う', cells: [{ text: '基本チェックリスト', cite: { p: 0, sources: ['KCL'] } }] },
    ] }],
    notes: [
      { label: '場面で変わること', text: '転倒や低活動の背景を探るときは項目別の情報が役立ちます。複数の生活領域の状態を共有したいときは、必要な情報源と評価者の役割が変わります。', cite: { p: 1 } },
      { label: '新しい尺度を採用する前に書き出すこと', items: ['対象', '評価目的', '測定できる情報'], cite: { p: 2 } },
    ],
  },
  'frailty-domains': {
    kind: 'criteria', id: 'frailty-domains-scope', basis: '54d4d4f933dd5666', title: 'フレイルに含まれる側面',
    lead: { text: '日本老年医学会の声明は、次の側面を含む概念として説明しています。', cite: { p: 0 } },
    criteria: { groups: [{ label: '身体' }, { label: '心理・認知' }, { label: '社会' }] },
    lines: [
      { text: '独居などの生活環境にも言及しています。', cite: { p: 0 } },
      { text: 'どこまでを構成要素にするかは、文書や研究モデルで異なります。Friedらは身体的な表現型を測り、CIBERFESの文書は心理・社会的な要因を発生や進行に関わる要素としても論じています。', cite: { p: 1 } },
    ],
    notes: [
      { label: '一つの記録に併記すること', items: ['身体面の評価', '本人が参加できなくなった活動', '受けられる支援'], cite: { p: 2 } },
    ],
  },
  'oral-frailty': {
    kind: 'steps', id: 'oral-frailty-flow', basis: 'f74cf085b0eb201d', title: '気付いてから歯科につなぐまで',
    steps: [
      { heading: 'チェックする', lines: [{ text: 'チェックの結果は、本人の口の困り事を確かめる入口です。', cite: { p: 1 } }] },
      { heading: '困り事を具体的に聞く', lines: [{ text: '以前より食べにくい品が増えたときは、どの食品が、どのような場面で難しいかを聞きます。', cite: { p: 1 } }] },
      {
        heading: '歯科の評価につなぐ',
        lead: { text: '口腔機能低下症の評価や歯科での検査につなぐときは、次を分けて伝えます。', cite: { p: 2 } },
        criteria: { groups: [{ label: '本人の訴え' }, { label: '見た変化' }, { label: '歯科で測る項目' }] },
      },
    ],
  },
  'dementia-mci': {
    kind: 'steps', id: 'mci-follow', basis: '72a292545aadc0b5', title: '面談から経過の確認まで',
    steps: [
      {
        heading: '生活上の変化を聞く',
        lead: { text: '何を忘れるかに加えて、次のような変化を本人の話から確かめます。', cite: { p: 1 } },
        criteria: { groups: [{ label: '金銭の管理' }, { label: '服薬の管理' }] },
        lines: [{ text: 'もともとの暮らし方や支えが変わった時期も合わせて聞きます。', cite: { p: 1 } }],
      },
      {
        heading: '次回に尋ねることを記録する',
        lines: [
          { text: '次回の評価で何を尋ねるかを、具体的な活動や困り事で記録します。', cite: { p: 2 } },
          { text: '本人が負担を感じる支援がある場合は、その理由も確認します。', cite: { p: 2 } },
        ],
      },
      { heading: '定期的に変化を確かめる', lines: [{ text: '経過には幅があるため、定期的に変化を確認します。', cite: { p: 0 } }] },
    ],
  },
  'care-frameworks-icope': {
    kind: 'steps', id: 'icope-pathway', basis: 'bd095a43dcc716f3', title: 'ケアの流れ（第2版）',
    lead: { text: '第2版が示す流れです。', cite: { p: 1 } },
    steps: [
      { heading: '基本評価', lines: [{ text: '機能の変化と社会的な支援ニーズを捉えます。', cite: { p: 0 } }] },
      { heading: '詳しい評価', lines: [{ text: '初回の短い評価で見つかった困り事を、どこで詳しく扱うかを決めると、ケア経路が具体的になります。', cite: { p: 1 } }] },
      { heading: '個別計画', lines: [{ text: '本人の希望と、実施した評価の範囲を計画に残します。', cite: { p: 2 } }] },
      { heading: 'フォロー' },
    ],
    notes: [
      { label: '地域で用いるとき', text: '支援先や職種の役割を、その地域で実際に使える資源に合わせて調整します。', cite: { p: 2 } },
    ],
  },
  'advance-care-planning': {
    kind: 'steps', id: 'acp-conversation', basis: '02a1d8cd0da025fc', title: '話し合いの進め方',
    lead: { text: '本人が、身近な人や医療・ケアチームと話し合います。', cite: { p: 0 } },
    steps: [
      {
        heading: '大切にしていることを聞く',
        lead: { text: '最初の会話では、具体的な処置を選ぶ前に次のことを聞けます。', cite: { p: 1 } },
        criteria: { groups: [{ label: '生活で大事にしていること' }, { label: '何を不安に思うか' }] },
        lines: [{ text: '意思を伝えづらくなったときに頼りたい人を考える機会にもなります。', cite: { p: 0 } }],
      },
      { heading: '話し合いを重ねる', lines: [{ text: '本人の気持ちが変わることを前提に、話し合いを重ねます。', cite: { p: 1 } }] },
      {
        heading: '記録して次の相談に使う',
        lead: { text: '本人と共有する範囲を確かめて、次のことを記録します。', cite: { p: 2 } },
        criteria: { groups: [{ label: '誰と話したか' }, { label: '本人が何を大切にしていたか' }] },
      },
    ],
  },  'frailty': {
    kind: 'table', id: 'frailty-measures', basis: 'f7a0cb1bb560dbfd', title: '評価法ごとにみているもの',
    lead: { text: '点数だけを見比べず、目的と対象集団を先に確かめます。', cite: { p: 3 } },
    columns: ['評価法', 'みているもの'],
    groups: [{ rows: [
      { header: 'Friedの表現型', cells: [{ text: '体重減少、疲労感、活動量の低下、歩行の遅さ、筋力の低下を組み合わせた身体的な特徴', cite: { p: 4, sources: ['FRIED'] } }] },
      { header: 'J-CHS', cells: [{ text: '身体的フレイルの表現型を、日本の高齢者に合わせた基準', cite: { p: 7 } }] },
      { header: 'Frailty Index', cells: [{ text: '複数の健康上の問題（欠損）の蓄積', cite: { p: 5 } }] },
      { header: 'CFS', cells: [{ text: '集めた情報をもとにした臨床判断（質問票ではない）', cite: { p: 6 } }] },
      { header: '基本チェックリスト', cells: [{ text: '介護予防の文脈で用いる質問票', cite: { p: 7 } }] },
    ] }],
    notes: [
      { label: '別々に確かめること', items: ['概念の定義', '評価法の項目', '判定の閾値', '重症度の区分'], cite: { p: 11 } },
      { label: '判断の根拠にならないこと', text: '年齢が高いこと、病気が複数あること、介助を要することだけでは、フレイルと判断する根拠になりません。', cite: { p: 2 } },
    ],
  },
  'sarcopenia': {
    kind: 'table', id: 'sarcopenia-measures', basis: '03f3db09bfaa85e9', title: '記録する指標とみるもの',
    lead: { text: 'AWGS 2025では、筋力と筋量の両方の低下を確認します。', cite: { p: 0, sources: ['AWGS25'] } },
    columns: ['指標', 'みるもの'], headerWidth: 'wide',
    groups: [
      { label: '診断の判定', rows: [
        { header: '握力', cells: [{ text: '筋力', cite: { p: 2 } }] },
        { header: '四肢骨格筋量', cells: [{ text: '筋の量', cite: { p: 2 } }] },
      ] },
      { label: '生活機能の評価', rows: [
        { header: '歩行などの身体機能', cells: [{ text: '筋の状態が日常の動作にどう関わるか', cite: { p: 2 } }] },
      ] },
    ],
    notes: [
      { label: '年齢の区分', text: '50〜64歳にも年齢別の基準が設けられています。', cite: { p: 1 } },
    ],
  },
  'falls': {
    kind: 'steps', id: 'falls-assessment-flow', basis: '58b0bed2ca8dd986', title: '評価の進め方',
    steps: [
      { heading: '転倒歴から始める', lines: [{ text: '転倒歴を評価の入口にします。', cite: { p: 0 } }] },
      {
        heading: '起きた場所や動作を聞く',
        lines: [
          { text: '聞いた内容によって、優先して評価する項目が変わります。', cite: { p: 1 } },
          { text: '例：夜間にトイレへ向かう途中だった場合は、動作と環境の両方を確かめます。', cite: { p: 1 } },
        ],
      },
      {
        heading: '要因を把握する',
        lead: { text: '次のような要因を把握します。', cite: { p: 0 } },
        criteria: { groups: [{ label: '歩行・バランス' }, { label: '薬剤' }, { label: '立ち上がったときの症状' }, { label: '視覚' }, { label: '生活環境' }] },
      },
      {
        heading: '調整できる手段に結びつける',
        lines: [
          { text: '変えられる要因と、実際に調整できる手段を結びつけます。', cite: { p: 2 } },
          { text: '職種ごとの観察を同じ出来事に結びつけると、重複や抜けを見つけやすくなります。', cite: { p: 2 } },
        ],
      },
    ],
    notes: [
      { label: '詳しい評価へ進むとき', text: '世界転倒ガイドラインは、本人のリスクに応じて詳しい評価へ進む枠組みを示しています。', cite: { p: 0, sources: ['FALLS'] } },
    ],
  },
  'malnutrition': {
    kind: 'criteria', id: 'malnutrition-views', basis: 'e2ce980597a9fe88', title: '評価で組み合わせる情報',
    criteria: { groups: [{ label: '体重や筋肉量の変化' }, { label: '食べる量' }, { label: '病気の影響' }] },
    lines: [
      { text: '今の体格だけでは、最近の変化や食べづらさが見えにくいことがあります。', cite: { p: 0 } },
      { text: '栄養スクリーニングの結果は、診断のために何を調べるかを決める入口として使います。', cite: { p: 2 } },
    ],
    notes: [
      { label: '食べる量が減ったときに聞くこと', items: ['食事を買う・作る', '口に運ぶ', '噛む・飲み込む'], cite: { p: 1 } },
      { label: '記録に分けて残すこと', items: ['体重の推移', '摂取の経過', '病気の情報'], cite: { p: 2 } },
    ],
  },
  'dysphagia': {
    kind: 'steps', id: 'eating-process', basis: '62d601e17c2807b6', title: '食べる過程',
    lead: { text: 'どの過程で困っているかをみます。', cite: { p: 0 } },
    steps: [{ heading: '口に入れる' }, { heading: '噛んでまとめる' }, { heading: '飲み込む' }],
    notes: [
      { label: '食事中のせき以外に見られる変化', items: ['口に食べ物が残る', '食べるのに時間がかかる', '特定の食形態で困る'], cite: { p: 1 } },
      { label: '観察に添えること', items: ['その日の食事', '姿勢'], cite: { p: 1 } },
      { label: '観察で原因がはっきりしないとき', text: '専門職が必要に応じて機器を使った評価を選び、最初に把握した困り事を検査の目的に結びつけます。', cite: { p: 2 } },
    ],
  },
  'oral-function': {
    kind: 'criteria', id: 'oral-aspects', basis: '0f420a979e059558', title: '口の状態を捉える側面',
    criteria: { groups: [{ label: '口の清潔さ' }, { label: '乾き' }, { label: '噛む機能' }, { label: '飲み込む機能' }] },
    lines: [
      { text: '観察しやすい口の中の状態と、食事中に本人が感じる困り事を合わせて扱います。', cite: { p: 0 } },
      { text: '見えている所見と本人の感覚は、別々に確認します。', cite: { p: 1 } },
    ],
    notes: [
      { label: '食事量や選ぶ食品が変わったとき', text: '入れ歯の具合や口の違和感が関連することがあります。症状がいつ起きるかを聞きます。', cite: { p: 1 } },
      { label: 'チームで共有するときに分ける欄', items: ['口のケアの状況', '噛む・飲み込む困り事'], cite: { p: 2 } },
    ],
  },
  'medication': {
    kind: 'steps', id: 'polypharmacy-review', basis: 'f1448d77a3323bc4', title: '処方を確かめる流れ',
    lead: { text: '同じ数の薬でも、それぞれの目的や利益、困り事は異なります。', cite: { p: 1 } },
    steps: [
      { heading: '使っている薬を把握する', lines: [{ text: '処方薬・市販薬などを把握します。', cite: { p: 1 } }] },
      { heading: '経過を確かめる', lines: [{ text: '担当が変わった時期や症状の経過を確認します。', cite: { p: 1 } }] },
      {
        heading: '見直しで共有する',
        lead: { text: '薬を見直す場面では、次のことを共有します。', cite: { p: 2 } },
        criteria: { groups: [{ label: '本人が困っていること' }, { label: '薬の目的' }, { label: '今後どのように効果や症状を見ていくか' }] },
      },
    ],
    notes: [
      { label: '薬の数', text: '話し合いへの入口の一つです。', cite: { p: 2 } },
    ],
  },
  'delirium': {
    kind: 'steps', id: 'delirium-noticing', basis: 'cda81094d1a3e1fd', title: '気付いてから共有するまで',
    steps: [
      {
        heading: '変化に気付く',
        lead: { text: '数時間から数日で、次のようなことが普段と変わり、程度が揺れ動くことがあります。', cite: { p: 0 } },
        criteria: { groups: [{ label: '注意' }, { label: '考え方' }, { label: '行動や活動性' }] },
      },
      {
        heading: '始まった時期を確かめる',
        lines: [
          { text: '本人と普段を知る人から、いつ変化が始まったかを確かめます。', cite: { p: 0 } },
          { text: '時間帯によって様子が違うことがあるため、新しく見られた変化を時刻とともに記録します。', cite: { p: 1 } },
        ],
      },
      {
        heading: '医療職に早めに共有する',
        lead: { text: '報告には次のことを添えます。', cite: { p: 2 } },
        criteria: { groups: [{ label: '元の認知状態' }, { label: '変わった時期' }, { label: '具体的な様子' }] },
      },
    ],
  },  // ここから記事（/articles/）。鍵は「articles/スラッグ」。
  'articles/sarcopenia-possible': {
    kind: 'criteria', id: 'possible-sarcopenia', basis: 'b62e05b407e5b0b7', title: 'possible sarcopeniaの捉え方',
    lead: { text: '筋量をすぐ測れない場面で使う区分です。', cite: { p: 0 } },
    criteria: {
      groups: [{ label: '低筋力' }, { label: '身体機能低下' }],
      decision: { condition: 'いずれかを手がかりに', result: '早い段階で対象を捉える', cite: { p: 0 } },
    },
    notes: [
      { label: '研究を読むとき', text: '2025年版の低筋力・低筋量による診断とは、使う情報が違います。「possible」の該当者を数えた研究は、筋量まで計測した集団と読み分けます。', cite: { p: 1 } },
      { label: '記録に残すこと', items: ['使った版', '測れた指標', '測っていない項目'], cite: { p: 2 } },
    ],
  },
  'articles/sarcopenia-dxa': {
    kind: 'steps', id: 'dxa-reading', basis: '878567dca3729294', title: 'DXAの値を読む手順',
    steps: [
      { heading: '測り方を知る', lines: [{ text: 'X線の吸収の違いを利用して、身体の組成を推定します。', cite: { p: 0 } }] },
      {
        heading: '指標を確かめる',
        lines: [
          { text: 'サルコペニアの文脈では、四肢の除脂肪量を筋量の指標として扱います。', cite: { p: 0 } },
          { text: '検査票の全身値と四肢の値は、指し示す範囲が異なります。', cite: { p: 1 } },
        ],
      },
      { heading: '補正を確かめる', lines: [{ text: '四肢の値をそのまま使ったのか、身長や体格の指標で補正したのかを確認します。', cite: { p: 1 } }] },
    ],
    notes: [
      { label: '縦断比較のために残すこと', items: ['測定装置', '指標名', '単位', '補正法'], cite: { p: 2 } },
    ],
  },
  'articles/sarcopenia-bia': {
    kind: 'steps', id: 'bia-comparison', basis: 'b73c6bd038add9c5', title: '比べる前に確かめること',
    steps: [
      { heading: '測定値の名称と機器を確かめる', lines: [{ text: '装置や推定式で体組成を見積もる方法なので、測定値の名称と採用した機器を確認します。', cite: { p: 0 } }] },
      {
        heading: '条件の変化を記録する',
        lead: { text: '入院時と退院後のように条件が変わるときは、次を記録します。', cite: { p: 1 } },
        criteria: { groups: [{ label: '同じ装置だったか' }, { label: '体液状態に大きな変化がなかったか' }] },
        lines: [{ text: '推定式の対象集団や水分状態は、測定値の解釈に関わります。', cite: { p: 1 } }],
      },
      { heading: 'DXAの値と混ぜない', lines: [{ text: '測定法の表示を残したまま比較します。別の方法で得られた差を、そのまま筋量の変化として扱いません。', cite: { p: 2 } }] },
    ],
  },
  'articles/sarcopenia-body-performance': {
    kind: 'table', id: 'gait-speed-role', basis: '9061fcd980407efe', title: '歩行速度の位置づけ',
    columns: ['AWGS 2019', 'AWGS 2025'],
    groups: [{ label: '歩行速度の扱い', rows: [{ cells: [
      { text: '判定にも用いる', cite: { p: 1, sources: ['AWGS19'] } },
      { text: 'アウトカムとして扱う（診断は低筋力と低筋量）', cite: { p: 0 } },
    ] }] }],
    notes: [
      { label: '研究で区別すること', items: ['組み入れ条件', '診断項目', '介入のアウトカム'], cite: { p: 1 } },
      { label: '記録に添えること', items: ['歩行距離', '通常速度か最大速度か', '補助具の使用'], cite: { p: 2 } },
    ],
  },
  'articles/basic-adl': {
    kind: 'criteria', id: 'basic-adl-items', basis: '56da527dacf87902', title: '基本的ADLが捉える動作',
    lead: { text: '日常生活の基本的な身体動作で、次のような動作を含みます。', cite: { p: 0 } },
    criteria: { groups: [{ label: '入浴' }, { label: '更衣' }, { label: '排泄' }, { label: '食事' }] },
    lines: [{ text: 'Katzの指標は、これらの動作で自立しているかを把握する一例です。', cite: { p: 0 } }],
    notes: [
      { label: '合計点に加えて残すこと', text: 'どの部分に手伝いが要るか。衣服を出すと始められるのか、袖を通す動作そのものに介助が要るのかで、支援が変わります。', cite: { p: 1 } },
      { label: '引き継ぎに残すこと', items: ['評価した場所', '利用できた補助具', '実際の介助'], cite: { p: 2 } },
    ],
  },
  'articles/instrumental-adl': {
    kind: 'criteria', id: 'iadl-items', basis: '6d78f2b7049f9051', title: 'IADLに含まれる活動',
    lead: { text: '地域で暮らしを組み立てるための活動です。', cite: { p: 0 } },
    criteria: { groups: [{ label: '買い物' }, { label: '交通手段の利用' }, { label: '服薬の管理' }, { label: '金銭の管理' }] },
    lines: [
      { text: '基本的な身の回りの動作が自立していても、ここに支援を要することがあります。', cite: { p: 0 } },
      { text: '以前から家族が担当していた活動は、本人の能力低下と区別して聞き取ります。', cite: { p: 1 } },
    ],
    notes: [
      { label: '難しくなった活動があるとき', text: 'いつ、何が変わったのかを書き留めます。', cite: { p: 1 } },
      { label: '例：買い物のどこで困るか', items: ['移動', '品物の選択', '会計'], cite: { p: 2 } },
    ],
  },
  'articles/capacity-vs-performance': {
    kind: 'table', id: 'capacity-performance', basis: 'ff5074c3c45b6a6b', title: '「できる」と「している」の違い',
    lead: { text: '検査でできた動作と暮らしでの実際を併記すると、環境を調整できる箇所が見つかります。', cite: { p: 1 } },
    columns: ['できるADL', 'しているADL'],
    groups: [
      { label: 'ICFの視点', rows: [{ cells: [{ text: '標準的な環境などでの能力', cite: { p: 0 } }, { text: '実際の環境で行っている活動・参加', cite: { p: 0 } }] }] },
      { label: '例', rows: [{ cells: [{ text: '診察室では歩ける', cite: { p: 1 } }, { text: '自宅では狭い通路や暗い照明のために移動を控える', cite: { p: 1 } }] }] },
    ],
    notes: [
      { label: '差を話し合うときに確かめること', items: ['本人の選択', '道具の有無', 'その場で得られる支援'], cite: { p: 2 } },
      { label: '起点にすること', text: '評価ツールの点数を直すことより、本人にとって意味のある活動を起点にします。', cite: { p: 2 } },
    ],
  },
  'articles/gait-speed-vs-tug': {
    kind: 'table', id: 'gait-tug-comparison', basis: '76ceeb69b5691309', title: '歩行速度とTUGの違い',
    columns: ['歩行速度', 'TUG'],
    groups: [
      { label: '測る動き', rows: [{ cells: [{ text: '定めた区間を歩く速さ', cite: { p: 0 } }, { text: '椅子から立ち上がり、歩いて方向を変え、座るまでの一連の動作', cite: { p: 0 } }] }] },
      { label: '使い方', rows: [{ cells: [{ text: '一定の条件で経過を記録しやすい', cite: { p: 1 } }, { text: '方向転換や立ち上がりで困る場面を観察できる', cite: { p: 1 } }] }] },
    ],
    notes: [
      { label: '報告書に添えること', items: ['検査名', '歩行距離', '補助具', '介助の有無'], cite: { p: 2 } },
    ],
  },
  'articles/involuntary-weight-loss': {
    kind: 'steps', id: 'weight-loss-check', basis: 'a836e13c84bbf467', title: '体重減少を評価する手順',
    steps: [
      {
        heading: '変化を確かめる',
        lead: { text: '次のことを確かめます。', cite: { p: 0 } },
        criteria: { groups: [{ label: 'いつの体重からどれだけ変わったか' }, { label: '本人が減量を意図したか' }] },
      },
      { heading: '値と測定日を対で残す', lines: [{ text: '基準と比較するために、体重の値と測定日を対で残します。', cite: { p: 0 } }] },
      {
        heading: '測定値に関わる状況を確かめる',
        lines: [
          { text: '急に変わったときは、食事量の経過に加えて、体液量の変化なども確認します。', cite: { p: 1 } },
          { text: '未測定の過去体重を推測して判定に使うと、変化の意味が不明確になります。', cite: { p: 1 } },
        ],
      },
    ],
    notes: [
      { label: '申し送りで区別すること', items: ['家庭で測った値', '診療で測った値', '本人の申告'], cite: { p: 2 } },
    ],
  },
  'articles/delirium-and-dementia': {
    kind: 'table', id: 'delirium-dementia-course', basis: 'd763c235b435c43b', title: '経過の聞き分け',
    lead: { text: '認知症がある人でも、せん妄が重なることがあります。', cite: { p: 1 } },
    columns: ['せん妄', '認知症'],
    groups: [{ label: '経過の手掛かり', rows: [{ cells: [
      { text: '急な変化や、一日の中での揺れ', cite: { p: 0, sources: ['DELIR'] } },
      { text: '以前と比べた認知・生活機能の変化が、どのように続いてきたか', cite: { p: 0, sources: ['DEMENTIA'] } },
    ] }] }],
    notes: [
      { label: '分けて聞くこと', items: ['普段から難しいこと', '今日になって難しくなったこと'], cite: { p: 1 } },
      { label: '区別が難しいとき', text: '直近の急な変化を先にチームへ伝えます。基礎の認知機能と新たな問題を分けて評価しやすくなります。', cite: { p: 2 } },
    ],
  },
  'articles/cognitive-screen-context': {
    kind: 'steps', id: 'cognitive-screen-check', basis: '858a1be19fdfacc5', title: '点数を読む前後に確かめること',
    steps: [
      {
        heading: '検査の条件を確かめる',
        lines: [
          { text: '眼鏡や補聴器を普段使っている場合は、評価時に使えたか、指示が聞き取れたかを確かめます。', cite: { p: 1 } },
          { text: '途中で聞き取りや読字が難しかった場面があれば記録します。', cite: { p: 1 } },
        ],
      },
      {
        heading: 'ほかの情報と合わせて読む',
        lead: { text: '短い認知機能検査は評価の一部です。次の情報と合わせて読みます。', cite: { p: 0 } },
        criteria: { groups: [{ label: '本人の経過' }, { label: '生活機能' }, { label: '診察での情報' }] },
      },
      {
        heading: '次回に備えて残す',
        criteria: { groups: [{ label: '検査名と版' }, { label: '評価日' }, { label: '測定条件' }] },
        lines: [{ text: '生活の変化と検査値の変化を一緒に確認しやすくなります。', cite: { p: 2 } }],
      },
    ],
  },
  'articles/sleep-time-in-bed': {
    kind: 'criteria', id: 'sleep-times', basis: 'd1cb30e261429cf2', title: '眠れないという訴えがあるときに整理すること',
    lead: { text: '床上時間と実際に眠っていた時間を分けて聞きます。', cite: { p: 0 } },
    criteria: { groups: [{ label: '寝床に入った時刻' }, { label: '眠りに入れたと思う時刻' }, { label: '起床' }, { label: '途中で起きた時間帯' }] },
    lines: [{ text: '早く床に入っている事情があれば、その理由も聞きます。', cite: { p: 1 } }],
    notes: [
      { label: '日中に長く横になっているとき', text: '痛みや活動の機会など、生活の事情を一緒に把握します。', cite: { p: 2 } },
    ],
  },
  'articles/falls-history': {
    kind: 'steps', id: 'falls-history-record', basis: '1405be7066efe276', title: '転倒歴の聞き取りと記録',
    steps: [
      {
        heading: '回数とともに確かめる',
        lead: { text: '回数に加えて、次のことを確かめます。', cite: { p: 0 } },
        criteria: { groups: [{ label: '直前の動作' }, { label: 'けが' }, { label: '意識を失った可能性' }, { label: '自力で起き上がれたか' }] },
        lines: [{ text: '目撃者の説明が得られる場合は併記します。', cite: { p: 0 } }],
      },
      {
        heading: '確認できた事実から記録する',
        lines: [
          { text: '立ち上がった直後か、つまずいたか、気付いたときには倒れていたかで、考えるべき背景が違います。', cite: { p: 1 } },
          { text: '推測で原因を付けません。', cite: { p: 1 } },
        ],
      },
      {
        heading: '順にまとめて伝える',
        lead: { text: '次の順にまとめると、次に調べる項目を選びやすくなります。', cite: { p: 2 } },
        criteria: { groups: [{ label: '発生時期' }, { label: '場所' }, { label: 'けがや受診の有無' }, { label: '発生前後の様子' }] },
      },
    ],
  },
  'articles/orthostatic-symptoms-and-falls': {
    kind: 'steps', id: 'orthostatic-record', basis: 'c46b0d82145e9265', title: '立ち上がり時の症状の確かめ方',
    steps: [
      {
        heading: '症状が出た時期を聞く',
        lead: { text: '症状が出たのは、どちらの時期かを確かめます。', cite: { p: 1 } },
        criteria: { groups: [{ label: '立ち上がり直後' }, { label: 'しばらく立ってから' }] },
      },
      { heading: '姿勢を一緒に記録する', lines: [{ text: '症状を感じた姿勢と測定時の姿勢を一緒に記録すると、測定結果を読み解きやすくなります。', cite: { p: 1 } }] },
      {
        heading: '意識を失った可能性を伝える',
        lines: [
          { text: '転倒前に意識を失った可能性があるときは、後の評価担当者へ伝えます。', cite: { p: 2 } },
          { text: '「ふらつきがあった」とだけ要約すると、きっかけの違いが失われます。', cite: { p: 2 } },
        ],
      },
    ],
  },
  'articles/concerns-about-falling': {
    kind: 'criteria', id: 'fall-concern', basis: '06b1f4dbab23f12b', title: '転倒への不安を聞く観点',
    lead: { text: '次のような活動のうち、避けるようになったものを尋ねます。', cite: { p: 0 } },
    criteria: { groups: [{ label: '外出' }, { label: '入浴' }, { label: '階段' }] },
    lines: [{ text: 'もともとしなかった活動は、現在避けている活動と区別して聞きます。', cite: { p: 1 } }],
    notes: [
      { label: '評価尺度を使うときに残すこと', items: ['評価した活動', '尺度名'], cite: { p: 1 } },
      { label: '続けたい活動を確かめる', text: '「危ないから中止」という一方向の話し合いを避け、練習や環境調整を検討できます。', cite: { p: 2 } },
    ],
  },
  'articles/home-fall-hazards': {
    kind: 'criteria', id: 'home-route-check', basis: '6ebad13651755763', title: '動線で確かめること',
    lead: { text: '本人が実際に歩く動線で見ます。', cite: { p: 0 } },
    criteria: {
      groups: [
        { label: '見る場所', items: ['玄関', '寝室からトイレ', '浴室'], cite: { p: 0 } },
        { label: '見ること', items: ['足元を照らせるか', '通り道に物があるか', 'つかまれる場所があるか'], cite: { p: 0 } },
      ],
    },
    lines: [{ text: '同じ段差も、履物や手荷物、その時間帯の明るさで状況が変わります。', cite: { p: 1 } }],
    notes: [
      { label: '本人に聞くこと', items: ['実際に困る場面', '普段の対処'], cite: { p: 1 } },
      { label: '写真や評価票に添えること', items: ['位置', '時間帯', '困っている動作'], cite: { p: 2 } },
    ],
  },
  'articles/post-fall-review': {
    kind: 'steps', id: 'post-fall-steps', basis: '8555ee046c02c3ea', title: '転倒後の振り返りの流れ',
    steps: [
      {
        heading: '要因を区別する',
        lead: { text: '本人とスタッフが集めた情報から、次を区別します。', cite: { p: 0 } },
        criteria: { groups: [{ label: '対応できる要因' }, { label: 'まだ分からない点' }] },
      },
      { heading: '見直した項目を残す', lines: [{ text: '歩行、薬剤、視覚、環境などのうち、何を見直したかを残します。', cite: { p: 0 } }] },
      { heading: '暮らしの中で使えるか確かめる', lines: [{ text: '対策を決めた後は、本人の暮らしの中で使えるかを確認します。', cite: { p: 1 } }] },
      {
        heading: '再評価で尋ねる',
        lead: { text: '転倒の有無に加えて、次を尋ねます。', cite: { p: 2 } },
        criteria: { groups: [{ label: '本人が続けられた活動' }, { label: '選んだ対策が役立ったか' }] },
      },
    ],
    notes: [{ label: '例：夜間の移動で転倒したとき', items: ['本人の動線', '必要な支え', '夜間の明かり', '体調'], cite: { p: 1 } }],
  },
  'articles/sedating-medication-and-falls': {
    kind: 'steps', id: 'sedating-med-check', basis: '06b7461d32d2bbee', title: '眠気を来しうる薬の確かめ方',
    steps: [
      { heading: '使用時刻と体調を確かめる', lines: [{ text: '同じ薬でも、使用時刻や使用した日の体調によって、本人が経験した症状は異なります。', cite: { p: 0 } }] },
      {
        heading: '頓用薬は転倒の前後を確かめる',
        lead: { text: '処方箋の用法だけでは、転倒の前後に本当に使ったかを把握できません。分かる範囲で経過を確認します。', cite: { p: 1 } },
        criteria: { groups: [{ label: '本人' }, { label: '家族' }, { label: '介護スタッフ' }] },
      },
      {
        heading: '処方者へ伝える',
        lead: { text: 'リスクの可能性を見つけたら、次と併せて伝えます。', cite: { p: 2 } },
        criteria: { groups: [{ label: '薬の効果' }, { label: '本人の希望' }] },
        lines: [{ text: '転倒歴だけで薬の扱いを決めず、全体の評価に組み込みます。', cite: { p: 2 } }],
      },
    ],
  },
  'articles/medication-reconciliation': {
    kind: 'steps', id: 'med-reconciliation', basis: '39de465c780fb0e9', title: '薬剤照合の進め方',
    steps: [
      {
        heading: '情報源をそろえる',
        lead: { text: '使える情報源を突き合わせます。', cite: { p: 1 } },
        criteria: { groups: [{ label: '診療録' }, { label: '本人や家族の話' }, { label: 'お薬手帳' }, { label: '薬局の記録' }] },
      },
      {
        heading: '薬を分けて確認する',
        lead: { text: '次のように分けて確認すると、状況が見えます。', cite: { p: 1 } },
        criteria: { groups: [{ label: '処方薬' }, { label: '市販薬' }, { label: '頓用' }, { label: '最近中止した薬' }] },
      },
      {
        heading: '違いを区別する',
        lead: { text: '入院、転院、退院などの移行期では、次を区別します。', cite: { p: 0 } },
        criteria: { groups: [{ label: '意図した処方変更' }, { label: '情報の欠落' }] },
      },
      {
        heading: '不一致を記録する',
        lead: { text: '不一致を見つけたら、次を記録します。', cite: { p: 2 } },
        criteria: { groups: [{ label: '誰に確認したか' }, { label: '次に引き継ぐ処方' }] },
        lines: [{ text: '中止の意図が伝わらず、以前の処方が再開されるような混乱を防ぎます。', cite: { p: 2 } }],
      },
    ],
  },
  'articles/multimorbidity-treatment-burden': {
    kind: 'criteria', id: 'treatment-burden', basis: '88b10f432d5be5f8', title: '服薬負担を把握する観点',
    lead: { text: 'それぞれの処方が適切でも、手間が重なることがあります。次のことを尋ねます。', cite: { p: 0 } },
    criteria: { groups: [{ label: '治療に割く時間' }, { label: '毎日の生活で調整しづらいこと' }] },
    lines: [{ text: '例：診療科ごとに処方日が違うと、受診と薬の受け取りを何度も調整することがあります。', cite: { p: 1 } }],
    notes: [
      { label: '一緒に検討すること', items: ['薬剤の整理', '薬を使い続けるための工夫'], cite: { p: 1 } },
      { label: '複数の処方者が関わるとき', text: '誰が処方全体を把握し、本人の負担を確認するかを共有します。生活上の無理は、治療目標と並べて伝えます。', cite: { p: 2 } },
    ],
  },
  'articles/medication-adverse-event-timeline': {
    kind: 'steps', id: 'adverse-event-timeline', basis: 'a70e55c5f56b153c', title: '副作用が疑われたときの時系列',
    steps: [
      {
        heading: '同じ時系列に置く',
        lead: { text: '次を同じ時系列に置きます。', cite: { p: 0 } },
        criteria: { groups: [{ label: '症状' }, { label: '薬の開始・変更時期' }] },
        lines: [{ text: '症状が先に始まっていたかどうかも評価に関わります。', cite: { p: 0 } }],
      },
      {
        heading: '重なった出来事を並べる',
        lead: { text: '薬剤以外の事情が重なっている場合もあります。', cite: { p: 1 } },
        criteria: { groups: [{ label: '病状の変化' }, { label: '脱水' }, { label: '食事量の低下' }] },
        lines: [{ text: '並べて記録すると、追加で確かめる情報が分かります。', cite: { p: 1 } }],
      },
      {
        heading: '区別して記録する',
        lead: { text: '次を区別して記録します。', cite: { p: 2 } },
        criteria: { groups: [{ label: '症状が出た日' }, { label: '服薬の変更日' }, { label: '担当者へ確認した内容' }] },
        lines: [{ text: '受診先が異なる場合も、同じ経過を参照できます。', cite: { p: 2 } }],
      },
    ],
  },
  'articles/deprescribing-conversation': {
    kind: 'steps', id: 'deprescribing-steps', basis: 'a9542f803fb44cef', title: '減薬の相談の流れ',
    steps: [
      { heading: '減らしたい薬と不安を聞く', lines: [{ text: '最初に、本人が減らしたい薬や不安に思う症状を聞くと、議論の焦点が定まります。', cite: { p: 0 } }] },
      {
        heading: '利益と負担を話し合う',
        lead: { text: '次のことを話し合います。', cite: { p: 0 } },
        criteria: { groups: [{ label: 'いまの薬に期待する利益' }, { label: '本人の負担' }, { label: '見直しで気をつける事柄' }] },
      },
      {
        heading: '確認と見直しの予定を共有する',
        lead: { text: '変更を選んだ場合は、次まで共有します。', cite: { p: 1 } },
        criteria: { groups: [{ label: '誰がどの症状を確認するか' }, { label: 'いつ見直すか' }] },
        lines: [{ text: '現状の処方を続けたいときも、希望と理由を記録すると次の相談に使えます。', cite: { p: 1 } }],
      },
    ],
    notes: [{ label: 'ケアの記録で分けること', items: ['処方者と相談した内容', '本人に伝えたこと', 'その後の経過'], cite: { p: 2 } }],
  },
  'articles/taking-medications-daily': {
    kind: 'criteria', id: 'medication-taking-barriers', basis: 'a40e4a7ead68e031', title: '服薬でつまずく背景',
    lead: { text: '普段どの場面で困るかを聞くと、支援を具体化できます。', cite: { p: 0 } },
    criteria: { groups: [{ label: '覚えにくさ' }, { label: '包装を開けにくいこと' }, { label: '飲み込みづらさ' }, { label: '生活時間とのずれ' }] },
    lines: [{ text: '本人が薬の管理を希望する場合も、準備、確認、服用のうち困っている部分だけを支える方法があります。', cite: { p: 1 } }],
    notes: [
      { label: '分担を確かめる', text: '現在、誰がどの作業を担っているかを明らかにします。', cite: { p: 1 } },
      { label: '記録に残すこと', text: '初めて訪問する職種にも分かるよう、うまくいっている支援を残します。', cite: { p: 2 } },
    ],
  },
  'articles/medication-list-at-discharge': {
    kind: 'criteria', id: 'discharge-med-list', basis: 'cd44048cde1b54de', title: '退院時の薬剤一覧に添えること',
    lead: { text: '入院前からの変更とその理由を添え、次を区別します。', cite: { p: 0 } },
    criteria: { groups: [{ label: '新規' }, { label: '再開' }, { label: '変更' }, { label: '中止' }] },
    lines: [{ text: '区別すると、次の処方担当が照合に使えます。', cite: { p: 0 } }],
    notes: [
      { label: '一時的な処方で共有すること', items: ['想定した期限', 'その後に確認する人'], cite: { p: 1 } },
      { label: '点検すること', text: '本人に伝えた飲み方と、薬局や訪問支援者へ渡す情報にずれがないか。', cite: { p: 1 } },
      { label: '明記すること', text: '退院後に困ったことが起きたときの、薬の相談先。', cite: { p: 2 } },
    ],
  },  'articles/prefrailty-over-time': {
    kind: 'table', id: 'prefrailty-items', basis: '764c0c392cc71c37', title: '同じ区分でも中身が変わる例',
    lead: { text: '区分が同じでも、該当した項目が変わることがあります。', cite: { p: 2 } },
    columns: ['前回', '今回'],
    groups: [
      { label: '該当した項目', rows: [{ cells: [{ text: '身体活動', cite: { p: 2 } }, { text: '歩行速度', cite: { p: 2 } }] }] },
      { label: '該当した数', rows: [{ cells: [{ text: '1項目', cite: { p: 2 } }, { text: '1項目', cite: { p: 2 } }] }] },
    ],
    notes: [
      { label: '申し送りで伝えること', items: ['区分', '該当項目'], cite: { p: 2 } },
      { label: '別の尺度と比べる前にそろえること', items: ['基準名', '版', '対象にした期間'], cite: { p: 1 } },
    ],
  },
  'articles/cga-screening-depth': {
    kind: 'steps', id: 'cga-deepening', basis: 'daccdf4cab95f6e9', title: '短い評価から詳しい評価へ',
    steps: [
      {
        heading: '見つけた変化を手がかりにする',
        lead: { text: '例：歩行の変化を見つけたときは、体力に加えて次を把握します。', cite: { p: 0 } },
        criteria: { groups: [{ label: '痛み' }, { label: '生活環境' }, { label: '外出の頻度' }, { label: '本人の希望' }] },
      },
      {
        heading: '検査を足す目的を共有する',
        lines: [
          { text: 'ICOPEは、基本評価から詳しい評価へ進み、個別のケア計画につなぐ流れを示しています。', cite: { p: 1 } },
          { text: '検査を追加する目的を先に共有します。', cite: { p: 1 } },
        ],
      },
      {
        heading: 'チームで記録する',
        lead: { text: '次を並べて記録します。', cite: { p: 2 } },
        criteria: { groups: [{ label: '分かった困り事' }, { label: '次に見る領域' }, { label: '担当者' }] },
        lines: [{ text: '別の職種が調べた情報を取り直す場面を減らせます。', cite: { p: 2 } }],
      },
    ],
  },
  'articles/cga-social-context': {
    kind: 'criteria', id: 'social-support-check', basis: '16e7745d79c12cc3', title: '支援の状況を分けて聞く',
    lead: { text: '同居者の有無とは別に、次を聞きます。', cite: { p: 0 } },
    criteria: {
      groups: [
        { label: '必要な支援を実際に得られるか', items: ['食事', '買い物', '通院'] },
        { label: '本人がつながりをどう感じるか' },
      ],
    },
    lines: [{ text: '「独居」とだけ記録すると、近隣や親族に頼れる人も、支援を求められず困っている人も同じ記載になります。', cite: { p: 1 } }],
    notes: [
      { label: '記録で分けること', items: ['支援の相手', '頻度', '時間帯', '本人の希望'], cite: { p: 1 } },
      { label: '検討するときに確かめること', items: ['連絡先などの実務情報', '本人が望む支援の範囲'], cite: { p: 2 } },
    ],
  },
  'articles/functional-baseline': {
    kind: 'steps', id: 'baseline-history', basis: '4203e13263e2c121', title: '入院前の生活機能の聞き方',
    steps: [
      {
        heading: '活動ごとに分けて尋ねる',
        lead: { text: '例として、次をそれぞれ分けて尋ねます。', cite: { p: 1 } },
        criteria: { groups: [{ label: '家の中の移動' }, { label: '入浴' }, { label: '食事の準備' }, { label: '買い物' }] },
      },
      { heading: '誰がどこで確認したかを添える', lines: [{ text: '本人、家族、ケアスタッフで見ていた場面が異なる場合は、誰がどこで確認した情報かを添えます。', cite: { p: 1 } }] },
      {
        heading: '退院に向けて順に記録する',
        lead: { text: '次の順にすると、回復と支援の見通しを話し合いやすくなります。', cite: { p: 2 } },
        criteria: { groups: [{ label: '入院前の普段の状況' }, { label: '現在分かっていること' }, { label: '家の環境に戻ったときの確認点' }] },
      },
    ],
  },
  'articles/functional-goals': {
    kind: 'steps', id: 'goal-linking', basis: '7c9a083db3bdee0b', title: '評価結果を生活目標につなぐ',
    steps: [
      { heading: '続けたい活動と並べる', lines: [{ text: '例：「歩く力の低下」という所見を、「駅まで行って友人と会う」という生活の目的に結びつけます。', cite: { p: 0 } }] },
      {
        heading: '支援できる要素を挙げる',
        lead: { text: '同じ目標でも、支援できる要素は複数あります。', cite: { p: 1 } },
        criteria: { groups: [{ label: '歩行' }, { label: '休憩の場所' }, { label: '交通手段' }, { label: '同行者' }] },
      },
      {
        heading: '変化を確かめる場面を決める',
        lines: [
          { text: '目標を書いたら、どの場面で変化を確かめるかも記録します。', cite: { p: 2 } },
          { text: '「外出ができる」のような大きな言葉は、本人にとって意味のある頻度や行き先に置き換えます。', cite: { p: 2 } },
        ],
      },
    ],
  },
  'articles/cga-reassessment': {
    kind: 'steps', id: 'cga-recheck', basis: '7b4c2071585dcad1', title: '再評価で確かめること',
    steps: [
      {
        heading: '生活で何が変わったかを確かめる',
        lines: [
          { text: '前回と同じ尺度で点をつけることに加えて、本人の生活で何が変わったかを確かめます。', cite: { p: 0 } },
          { text: 'サービスや環境が変わった場合は、その前後の事情も整理します。', cite: { p: 0 } },
        ],
      },
      {
        heading: '変化の理由を分けて考える',
        lead: { text: '例：入浴介助が減ったときは、次のどれによるかで解釈が変わります。', cite: { p: 1 } },
        criteria: { groups: [{ label: '体力が戻った' }, { label: '手すりを設置した効果' }, { label: '入浴場所が変わった' }] },
        lines: [{ text: '評価日、場所、介助条件を残すと、変化の意味を検討できます。', cite: { p: 1 } }],
      },
      {
        heading: '続けることと見直すことを確かめる',
        lead: { text: '次の診療やケアに渡すなら、本人・関係者と次を確認します。', cite: { p: 2 } },
        criteria: { groups: [{ label: '続ける内容' }, { label: '見直す内容' }] },
        lines: [{ text: '前回の目標そのものが本人にとって変わった場合も、経過の一部として記録できます。', cite: { p: 2 } }],
      },
    ],
  },
  'articles/food-access-and-intake': {
    kind: 'criteria', id: 'meal-preparation-check', basis: '228c17538dda231c', title: '食事の準備から食べるまで',
    lead: { text: '食欲の情報とは分けて、どこが難しくなったかを確かめます。', cite: { p: 0 } },
    criteria: { groups: [{ label: '買い物' }, { label: '調理' }, { label: '容器の開封' }, { label: '食事中の姿勢' }] },
    lines: [
      { text: '例：家で準備する負担だけが増えた場合と、用意された食事でも食べづらい場合では、検討する対応が異なります。', cite: { p: 1 } },
      { text: '本人が続けたい食事の習慣も確認します。', cite: { p: 1 } },
    ],
    notes: [{ label: '見直したら記録すること', items: ['何を変えたか', '本人の反応', '食べる機会を作れたか', '食べやすくなったか'], cite: { p: 2 } }],
  },
  'articles/eating-observation': {
    kind: 'steps', id: 'mealtime-observation', basis: '7b10525afab677ea', title: '食卓での観察から引き継ぎまで',
    steps: [
      {
        heading: '困っている場面を具体化する',
        lead: { text: '次のような違いに目を向けます。', cite: { p: 0 } },
        criteria: { groups: [{ label: '姿勢' }, { label: '疲労' }, { label: '食べるペース' }, { label: '環境' }] },
      },
      {
        heading: '変化した段階を記録する',
        lines: [
          { text: '例：食事の後半に時間がかかる場合は、何を食べていたかと、食事のどの段階で変化したかを合わせて記録します。', cite: { p: 1 } },
          { text: '本人の「食べにくい」という訴えも、場面を添えると共有しやすくなります。', cite: { p: 1 } },
        ],
      },
      {
        heading: '順に整理して引き継ぐ',
        lead: { text: '次の順に整理できます。', cite: { p: 2 } },
        criteria: { groups: [{ label: '食形態' }, { label: '座り方' }, { label: '必要な介助' }, { label: '観察された変化' }] },
        lines: [{ text: '食事を続けるために有効だった支援も交えて伝えます。', cite: { p: 2 } }],
      },
    ],
  },
  'articles/delirium-multicomponent-care': {
    kind: 'criteria', id: 'delirium-prevention-factors', basis: 'cce07fecaeca9de2', title: '評価・調整する要素',
    lead: { text: 'NICEのガイドラインが示す要素には、次のものが含まれます。', cite: { p: 0 } },
    criteria: { groups: [{ label: '見当識' }, { label: '移動' }, { label: '睡眠' }, { label: '聞こえ' }, { label: '見え方' }] },
    lines: [{ text: '例：普段使っている眼鏡や補聴器が手元にあるか、時計や日付を本人が確認できるかを見ます。', cite: { p: 1 } }],
    notes: [
      { label: '入院時に共有する', text: 'こうした情報を共有すると、各職種が同じ環境で観察できます。', cite: { p: 1 } },
      { label: '記録で分けること', items: ['環境を整えたこと', '症状がどう変化したか'], cite: { p: 2 } },
    ],
  },
  'articles/cognition-informant-history': {
    kind: 'steps', id: 'informant-history', basis: 'da15e10873d6e99b', title: '家族などから聞く流れ',
    steps: [
      {
        heading: '両方から聞く',
        lead: { text: '次を合わせて確認します。', cite: { p: 0 } },
        criteria: { groups: [{ label: '本人から見た困り事' }, { label: '普段の暮らしを知る人が見た変化' }] },
      },
      {
        heading: '活動の例を聞く',
        lead: { text: '「最近忘れっぽい」という説明は、以前は本人が管理していた活動の例を聞くと具体的になります。', cite: { p: 1 } },
        criteria: { groups: [{ label: '請求書の支払い' }, { label: '通院の予定' }] },
        lines: [{ text: '本人がもともと担当していなかった活動は、別に扱います。', cite: { p: 1 } }],
      },
      {
        heading: '一致しない説明は両方を記録する',
        lines: [{ text: '観察した期間や場面が違う可能性があり、次の評価で確かめる点を見つける材料になります。', cite: { p: 2 } }],
      },
    ],
  },
  'articles/cognition-reversible-contributors': {
    kind: 'criteria', id: 'cognition-contributors', basis: '644250b051a14899', title: '結果に影響しうる背景',
    lead: { text: '認知機能の変化を評価するときは、次の背景も評価します。', cite: { p: 0 } },
    criteria: { groups: [{ label: 'せん妄' }, { label: '気分の低下' }, { label: '聞こえや見え方' }, { label: '薬剤' }] },
    lines: [
      { text: '変化の経過に沿って、何が確認済みかを記録します。', cite: { p: 0 } },
      { text: '家族が目撃した変化は、本人の訴えと分けて書きます。', cite: { p: 1 } },
    ],
    notes: [
      { label: 'はい・いいえで済まない点', items: ['急な変化があった時期', '新しく始まった薬', '普段の聞こえ方'], cite: { p: 1 } },
      { label: '評価チームに渡すときに分けること', items: ['原因を推測した欄', '観察・検査で分かったこと'], cite: { p: 2 } },
    ],
  },
  'articles/dementia-carer-support': {
    kind: 'criteria', id: 'carer-concerns', basis: 'ec94c8bb08954b8b', title: '家族介護者の困り事を聞く',
    lead: { text: '困り事は、次のような場面に表れます。', cite: { p: 1 } },
    criteria: { groups: [{ label: '家事や身体介助' }, { label: '外出の調整' }, { label: '夜間の見守り' }, { label: '相談先が分からないこと' }] },
    lines: [{ text: '人数や同居の有無と、実際に頼れる支援を一緒に確認します。', cite: { p: 1 } }],
    notes: [
      { label: '家族などが必要とする情報', items: ['状況の説明', 'ケアの工夫', '利用できる支援'], cite: { p: 0 } },
      { label: '本人と介護者に伝えること', items: ['どの困り事を誰が扱うか', 'どこへ相談するか'], cite: { p: 2 } },
      { label: '確認するときに聞くこと', items: ['支援によって続けられた活動', '負担の変化'], cite: { p: 2 } },
    ],
  },  'articles/fracture-liaison-service': {
    kind: 'criteria', id: 'fls-handoff', basis: 'e5aaccc060623810', title: '担当が異なるときに明確にすること',
    lead: { text: '骨折の治療担当と、骨粗鬆症・転倒予防を扱う担当が異なるときは、次を明確にします。', cite: { p: 1 } },
    criteria: { groups: [{ label: '初回骨折の情報' }, { label: '評価まで進んだか' }, { label: '誰が経過を確認するか' }] },
    notes: [{ label: '地域へ引き継ぐときに加えること', items: ['再骨折予防の受診先', '連絡先'], cite: { p: 2 } }],
  },
  'articles/low-intake-or-assimilation': {
    kind: 'criteria', id: 'intake-or-assimilation', basis: '7c1abc9bfd2a8217', title: '摂取の低下を整理する',
    lead: { text: 'GLIMの病因基準を調べる際は、次のどちらを疑う経過かを整理します。', cite: { p: 0 } },
    criteria: { groups: [{ label: '食べられる量が減る' }, { label: '食べた栄養を吸収しにくい' }] },
    notes: [
      { label: '食べる量を以前と比べること', items: ['主食やおかずの残り', '間食', '食事回数'], cite: { p: 1 } },
      { label: '消化器症状などが続くとき', text: '量の確認と並行して、症状の時期や続き方を記録します。', cite: { p: 1 } },
      { label: '「食べられない」から聞き分けること', items: ['食欲', '食事準備', '口から食べる機能', '食後の困り事'], cite: { p: 2 } },
    ],
  },
  'articles/napping-and-night-sleep': {
    kind: 'criteria', id: 'nap-and-night', basis: '89e8ec1f4223b49c', title: '昼寝と夜の睡眠を並べて見る',
    lead: { text: '昼寝の次のことを、夜の睡眠と並べます。', cite: { p: 0 } },
    criteria: { groups: [{ label: '時刻' }, { label: '長さ' }] },
    lines: [{ text: '昼の休養に使っている場合と、意図せず眠り込んでいる場合では、経過の聞き方が変わります。', cite: { p: 1 } }],
    notes: [
      { label: '聞くこと', items: ['どの活動中に眠くなるか', '本人が何に困るか'], cite: { p: 1 } },
      { label: '相談で確かめること', items: ['夜に休めたか', '日中の生活が成り立っているか'], cite: { p: 2 } },
    ],
  },
  'articles/sleep-environment-in-care': {
    kind: 'steps', id: 'care-sleep-environment', basis: 'c347fd19f858d457', title: '入院・入所での睡眠環境の確かめ方',
    steps: [
      {
        heading: '自宅との違いを並べる',
        lead: { text: '次を自宅と並べると、変化の背景が見えてきます。', cite: { p: 0 } },
        criteria: { groups: [{ label: '寝る時刻' }, { label: '照明や物音' }, { label: '夜間に起きる理由' }, { label: '日中の過ごし方' }] },
      },
      {
        heading: '眠る時間帯と目が覚める介入を共有する',
        lines: [
          { text: '夜間の処置や見守りが続く場面では、本人がどの時間帯に眠り、どの介入で目が覚めるかを共有します。', cite: { p: 1 } },
          { text: '必要なケアの予定と、本人が休める時間をチームで確かめます。', cite: { p: 1 } },
        ],
      },
      {
        heading: '調整したあとに確かめる',
        lead: { text: '夜間の観察だけでは把握しにくい、次のことを確認します。', cite: { p: 2 } },
        criteria: { groups: [{ label: '本人が休めたと感じるか' }, { label: '昼間にしたい活動ができたか' }] },
      },
    ],
  },
  'articles/hearing-loss-consultation': {
    kind: 'steps', id: 'hearing-consultation', basis: '7e7fc41ee929b733', title: '聞こえに合わせた面談の進め方',
    steps: [
      {
        heading: '聞こえやすい条件を確かめる',
        lead: { text: '本人に聞こえやすい、次の条件を確かめます。', cite: { p: 0 } },
        criteria: { groups: [{ label: '距離' }, { label: '向き' }, { label: '環境' }] },
      },
      {
        heading: '本人の希望に合わせた方法を選ぶ',
        lead: { text: '本人の希望に合わせて、次のような方法を考えます。', cite: { p: 1 } },
        criteria: { groups: [{ label: '静かな場所を選ぶ' }, { label: '顔が見える位置で話す' }, { label: '重要事項を文面で渡す' }] },
        lines: [{ text: '普段使う補聴器や別の伝達方法は、同席者にも共有します。', cite: { p: 1 } }],
      },
      {
        heading: '受け取った内容を確認する',
        lines: [
          { text: '説明のあとには、本人が受け取った内容と疑問を確認します。', cite: { p: 2 } },
          { text: '聞き取りの条件を整えてから意向を聞くと、重要な話し合いに参加しやすくなります。', cite: { p: 2 } },
        ],
      },
    ],
  },
  'articles/sensory-aids-in-acute-care': {
    kind: 'criteria', id: 'sensory-aids-handoff', basis: '0818f98290f7c516', title: '補助具の申し送り',
    lead: { text: '申し送りでは、補助具について次をそろえて伝えます。', cite: { p: 2 } },
    criteria: { groups: [{ label: '所在' }, { label: '使える状態にあるか' }] },
    lines: [{ text: '眼鏡や補聴器が病室にあっても、本人が自分で取り出して使えるかは別に確かめます。', cite: { p: 0 } }],
    notes: [
      { label: '入院前の様子を知る人に聞くこと', items: ['置き場所', '使い方', '使用場面'], cite: { p: 1 } },
      { label: '次の勤務者に必要な情報', items: ['眼鏡の使い分け', '補聴器の装着や準備をする人'], cite: { p: 1 } },
    ],
  },
  'articles/vision-and-mobility': {
    kind: 'criteria', id: 'vision-mobility-check', basis: '2a9314f5396d8014', title: '移動場面で見え方を確かめる',
    lead: { text: '視力に加え、段差や物が見つけにくい場面を聞きます。', cite: { p: 0 } },
    criteria: { groups: [{ label: 'いつ' }, { label: 'どの場所で' }] },
    lines: [{ text: '例：夜間のトイレや逆光になる玄関など、同じ人でも光や周囲の条件で難しさが変わります。', cite: { p: 1 } }],
    notes: [
      { label: '同じ記録に置くこと', items: ['眼鏡の有無', '明るさ', '動線'], cite: { p: 1 } },
      { label: '続けたい外出や作業があるとき', text: 'どの部分に見え方の支援が必要かを確かめます。', cite: { p: 2 } },
    ],
  },
  'articles/sensory-communication-materials': {
    kind: 'steps', id: 'accessible-materials', basis: 'a1ba919d0ae90cc3', title: '説明資料を渡して確かめるまで',
    steps: [
      {
        heading: '受け取れる形式を聞く',
        lead: { text: '必要な形式は本人によって異なります。', cite: { p: 1 } },
        criteria: { groups: [{ label: '大きめの文字' }, { label: '見やすい配色' }, { label: '短い文面' }, { label: '読み上げ' }] },
      },
      { heading: '読みやすいかを確かめる', lines: [{ text: '診療場面で実際に読みやすいか、理解の助けになったかを確かめます。', cite: { p: 1 } }] },
      {
        heading: '伝わったかを尋ねる',
        lead: { text: '次のことを尋ねます。', cite: { p: 2 } },
        criteria: { groups: [{ label: '次に何をすることになったと思っているか' }, { label: '何がまだ分からないか' }] },
        lines: [{ text: '資料を渡したことと、内容が伝わったことを確認する工程です。', cite: { p: 2 } }],
      },
    ],
  },
  'articles/acp-revisiting': {
    kind: 'steps', id: 'acp-review', basis: '93a5d70ff83e7443', title: 'ACPを見直す流れ',
    steps: [
      { heading: '前回の話し合いを確かめる', lines: [{ text: '前回、誰とどのような状況で話したかをまず確かめます。', cite: { p: 0 } }] },
      { heading: '変えたい点と大切にしたいことを聞き分ける', lines: [{ text: '本人が変えたい点と、続けて大切にしたいことを聞き分けます。', cite: { p: 1 } }] },
      {
        heading: '変わりやすい点も確かめる',
        lead: { text: '具体的な希望に変化がなくても、次が変わる場合があります。', cite: { p: 1 } },
        criteria: { groups: [{ label: '同席してほしい人' }, { label: '本人が理解している選択肢' }] },
      },
      {
        heading: '記録に残す',
        lead: { text: '次を残します。', cite: { p: 2 } },
        criteria: { groups: [{ label: '確認した日' }, { label: '本人の言葉' }, { label: '共有先' }] },
        lines: [{ text: '以前の記録との差を示すと、引き継ぐ職種が現在の希望をたどれます。', cite: { p: 2 } }],
      },
    ],
  },
  'articles/acp-recording': {
    kind: 'criteria', id: 'acp-record-items', basis: '26e2272ddaf88e12', title: '話し合いの記録で区別すること',
    lead: { text: '記録を取るなら、次を区別します。', cite: { p: 1 } },
    criteria: { groups: [{ label: '本人の意思が確認できたか' }, { label: '説明した選択肢' }, { label: 'その場にいた人' }, { label: '次に確認する事項' }] },
    lines: [{ text: '本人がまだ決めていない点は、決まった事項と分けます。', cite: { p: 1 } }],
    notes: [{ label: 'ケアの場が変わるとき', items: ['本人の希望', '文書の確認先', '更新された時期'], cite: { p: 2 } }],
  },
  'articles/shared-decision-making': {
    kind: 'steps', id: 'sdm-steps', basis: '4ea46bc1419a1096', title: '選択肢を比べる流れ',
    steps: [
      { heading: '大切にすることを確かめる', lines: [{ text: '本人が大切にすることを確認します。', cite: { p: 0 } }] },
      {
        heading: '選べる方法を比べる',
        lead: { text: '選べる方法ごとに、次を比較します。', cite: { p: 0 } },
        criteria: { groups: [{ label: '利益' }, { label: '負担' }, { label: '不確かさ' }] },
        lines: [{ text: '現状を維持する選択も、該当する場面では選択肢として扱われます。', cite: { p: 0 } }],
      },
      {
        heading: '暮らしへの関わりを言葉にする',
        lines: [
          { text: '例：通院回数が増える支援を検討するときは、期待する変化と移動の負担が本人の暮らしにどう関わるかを言葉にします。', cite: { p: 1 } },
          { text: '家族や支援者の意見は、本人の希望と区別して聞きます。', cite: { p: 1 } },
        ],
      },
      {
        heading: '話し合いの後に確かめる',
        lead: { text: '次を確かめます。', cite: { p: 2 } },
        criteria: { groups: [{ label: '本人が気になる点' }, { label: 'いつ再度相談できるか' }] },
        lines: [{ text: '決まったことと保留したことを残すと、次の面談の準備になります。', cite: { p: 2 } }],
      },
    ],
  },
  'articles/home-transition-first-contact': {
    kind: 'criteria', id: 'discharge-contacts', basis: '18f0f03a34341f6d', title: '退院時にそろえる情報',
    lead: { text: '退院日と受診予定に加えて、次を共有します。', cite: { p: 0 } },
    criteria: { groups: [{ label: '自宅や施設での支援を誰が行うか' }, { label: '問題が起きたときに誰に相談するか' }] },
    lines: [{ text: '連絡先と一緒に、食事、移動、清潔、更衣などで必要な助けと、すでに手配した支援を伝えます。', cite: { p: 1 } }],
    notes: [
      { label: '家族に依頼する事項があるとき', items: ['実際に可能な時間帯', '内容'], cite: { p: 1 } },
      { label: '目指すこと', text: '本人が「困ったら誰に聞くか」を説明できると、次の支援につながりやすくなります。', cite: { p: 2 } },
    ],
  },
  'articles/community-support-map': {
    kind: 'steps', id: 'community-support', basis: '38342bb74db34aab', title: '在宅の支援先の整理',
    steps: [
      {
        heading: '困っている場面を把握する',
        lead: { text: '必要な支援は場面によって異なります。', cite: { p: 0 } },
        criteria: { groups: [{ label: '移動の手配' }, { label: '食事の準備' }, { label: '通院の付き添い' }] },
      },
      {
        heading: '相談先を書き出す',
        lead: { text: '使えるサービスの名称に加えて、次を書きます。', cite: { p: 1 } },
        criteria: { groups: [{ label: '連絡の窓口' }, { label: '利用できる時間' }, { label: '本人の希望' }] },
        lines: [{ text: '既に続けられている工夫も、本人と地域の支援者に聞きます。', cite: { p: 1 } }],
      },
      {
        heading: '定期的に必要性を確かめる',
        lines: [
          { text: '本人の生活が変わるたびに支援が増えるとは限りません。', cite: { p: 2 } },
          { text: '使えていない理由があれば、仕組みや伝え方を本人に合う形へ調整します。', cite: { p: 2 } },
        ],
      },
    ],
  },
  'articles/unpaid-carer-capacity': {
    kind: 'criteria', id: 'carer-capacity', basis: '191f135c4448e5d8', title: '家族などの支援で確かめること',
    lead: { text: '家族などについて、次をそれぞれ確認します。', cite: { p: 0 } },
    criteria: { groups: [{ label: 'できること' }, { label: '担いたいこと' }, { label: '既に負担になっていること' }] },
    lines: [
      { text: '同居していても、仕事や健康状態によって支援できる時間は違います。', cite: { p: 0 } },
      { text: '介護者自身の相談先も共有します。', cite: { p: 1 } },
    ],
    notes: [
      { label: '支援を組み合わせるために聞くこと', items: ['交代できる人の有無', '短時間だけ必要な支援', '夜間に困る状況'], cite: { p: 1 } },
      { label: '支援計画に残すこと', items: ['本人と家族が納得した内容', '次に見直す日'], cite: { p: 2 } },
    ],
  },
  'articles/social-participation-goals': {
    kind: 'steps', id: 'participation-goals', basis: '7970cff834cc4163', title: '社会参加の目標の扱い方',
    steps: [
      { heading: '意味を感じる活動から選ぶ', lines: [{ text: '本人が意味を感じる活動から選びます。', cite: { p: 0 } }] },
      {
        heading: '出づらくなった理由を聞く',
        lead: { text: '以前の集まりに出づらくなったときは、次を聞きます。', cite: { p: 1 } },
        criteria: { groups: [{ label: '体調' }, { label: '移動手段' }, { label: '会場への出入り' }, { label: '本人が参加を望むか' }] },
        lines: [{ text: '支援の方向は、その中で変えられそうな点から考えます。', cite: { p: 1 } }],
      },
      {
        heading: '参加の様子を確かめる',
        lead: { text: '参加した回数に加えて、次を確かめます。', cite: { p: 2 } },
        criteria: { groups: [{ label: '楽に参加できたか' }, { label: '次も続けたいか' }] },
      },
    ],
  },
  'articles/frailty-and-disability': {
    kind: 'table', id: 'frailty-disability', basis: '95a27d2ed33b9f08', title: 'フレイルと障害の見方の違い',
    lead: { text: '記録を二つに分けると、評価とケアの話を接続できます。', cite: { p: 2 } },
    columns: ['フレイル', '障害'],
    groups: [
      { label: '着目すること', rows: [{ cells: [{ text: '病気などの負担が加わった際に生活機能が低下しやすい状態', cite: { p: 0 } }, { text: 'いま実際にどの活動が難しいか', cite: { p: 0 } }] }] },
      { label: '記録の分け方', rows: [{ cells: [{ text: '負担に対する脆弱性が気になる点', cite: { p: 2 } }, { text: '現在支援が必要な活動', cite: { p: 2 } }] }] },
    ],
    notes: [{ label: '研究を読むとき', text: '障害をフレイルの指標に含めたか、後のアウトカムとして追ったかを読むと、結果の意味を整理できます。', cite: { p: 1 } }],
  },
  'articles/sarcopenia-midlife': {
    kind: 'steps', id: 'midlife-age-bands', basis: '03e62dd8558d94d4', title: '50〜64歳を含む調査を読むとき',
    steps: [
      { heading: '年齢区分を記録する', lines: [{ text: '年齢層を広げたため、対象集団を読むときには年齢区分の記録が要ります。', cite: { p: 1 } }] },
      {
        heading: '比べる前に確かめる',
        lead: { text: '50〜64歳を含む調査と65歳以上の調査を比べるときは、次から確認します。', cite: { p: 1 } },
        criteria: { groups: [{ label: '年齢構成' }, { label: '採用基準' }] },
      },
      {
        heading: '研究計画で測り方を揃える',
        lead: { text: '年齢区分を決めてから、次をどの方法で測るかを揃えます。', cite: { p: 2 } },
        criteria: { groups: [{ label: '筋力' }, { label: '筋量' }] },
        lines: [{ text: '結果を版別・集団別に整理しやすくなります。', cite: { p: 2 } }],
      },
    ],
  },
  'articles/sarcopenic-obesity': {
    kind: 'criteria', id: 'sarcopenic-obesity-concept', basis: 'fdb3744251e647fd', title: 'サルコペニア肥満の捉え方',
    lead: { text: '合意文書は、次の両方が共存する状態をサルコペニア肥満として扱います。', cite: { p: 0 } },
    criteria: { groups: [{ label: '過剰な脂肪' }, { label: '筋量・筋機能の低下' }] },
    lines: [{ text: '可能性のある人を拾い上げた後、骨格筋の機能と身体組成を調べる流れも示しています。', cite: { p: 1 } }],
    notes: [
      { label: '結果を比べるときに確かめること', items: ['脂肪の指標', '筋機能の指標', '筋量の補正法'], cite: { p: 2 } },
      { label: '補正法による違い', text: '同じ四肢筋量でも、体格に対する筋量の読み方は用いた補正法で変わります。', cite: { p: 2 } },
    ],
  },
  'articles/alive-at-home-outcome': {
    kind: 'criteria', id: 'alive-at-home', basis: 'b3a8c58edd9c2c73', title: '「自宅で生存」の数え方',
    lead: { text: '追跡時点で、次を確かめます。', cite: { p: 0 } },
    criteria: {
      groups: [{ label: '生存している' }, { label: '自宅で暮らしている' }],
      decision: { condition: '両方を満たす場合に', result: '「自宅で生存」として数える', cite: { p: 0 } },
    },
    notes: [
      { label: '割合だけでは分からないこと', text: '生存の差と施設入所の差のどちらが結果に関わったかは、すぐには分かりません。死亡や施設入所が別々に報告されていれば、それぞれも確かめます。', cite: { p: 1 } },
      { label: '研究を比べるときに確かめること', items: ['追跡の時点', '入院時の住まい', '退院後の支援'], cite: { p: 2 } },
    ],
  },
  'articles/fall-risk-and-fracture-risk': {
    kind: 'table', id: 'fall-fracture-risk', basis: '98e78ba0bc62a340', title: '転倒リスクと骨折リスクの違い',
    lead: { text: '記録を分けておくと、必要な担当と次の確認が明瞭になります。', cite: { p: 2 } },
    columns: ['転倒リスク', '骨折リスク'],
    groups: [
      { label: '注目すること', rows: [{ cells: [{ text: '転びやすさ', cite: { p: 0 } }, { text: '骨の弱さや転倒などを背景とする骨折の起きやすさ', cite: { p: 0 } }] }] },
      { label: '記録の分け方', rows: [{ cells: [{ text: '転倒の背景', cite: { p: 2 } }, { text: '骨折後または骨について確認する事項', cite: { p: 2 } }] }] },
    ],
    notes: [
      { label: '脆弱性骨折を経験した人', text: '再び転倒する背景と再骨折への支援を並べて検討します。', cite: { p: 1 } },
      { label: '運動場面だけでは見えないこと', items: ['骨の評価', 'その後のフォローの課題'], cite: { p: 1 } },
    ],
  },
  'articles/low-bmi-and-malnutrition': {
    kind: 'criteria', id: 'glim-phenotype', basis: '862b7b7e5086bd2a', title: 'BMIと並べて見る情報',
    lead: { text: 'GLIM 2019では、次のそれぞれが低栄養診断に使う表現型の一つです。', cite: { p: 0 } },
    criteria: { groups: [{ label: '低BMI' }, { label: '体重が減った経過' }, { label: '筋肉量減少' }] },
    lines: [{ text: '記録ではBMI、以前との体重の差、現在の食事量を並べます。同じ方向に動いていないときこそ、背景を聞き取る意味があります。', cite: { p: 2 } }],
    notes: [{ label: '基準を使うときに確かめること', items: ['年齢や地域の区分', '身長・体重をどう把握したか'], cite: { p: 1 } }],
  },
  'articles/albumin-and-nutrition': {
    kind: 'steps', id: 'albumin-reading', basis: '91e27d5cec67c23e', title: '低値をみたときに確かめること',
    steps: [
      {
        heading: '栄養評価の情報を集める',
        lead: { text: '低値をみたときは、次の情報も集めます。', cite: { p: 0 } },
        criteria: { groups: [{ label: '体重' }, { label: '摂取量' }, { label: '筋肉量' }] },
      },
      {
        heading: '炎症や疾患の影響を考える',
        lines: [{ text: '低値の変化が栄養状態だけに由来すると考えると、疾患の変化や炎症が見えなくなります。', cite: { p: 1 } }],
      },
      {
        heading: '採血時の状況を併記する',
        lead: { text: '検査を共有するときは、次を併記します。', cite: { p: 2 } },
        criteria: { groups: [{ label: '採血時の病状' }, { label: '最近の食事・体重の経過' }] },
        lines: [{ text: '検査値が、どの説明までを支えるかが見えやすくなります。', cite: { p: 2 } }],
      },
    ],
    notes: [{ label: 'GLIMを参照するとき', text: '炎症の情報は病因基準に関わり、体に表れた変化は別に確かめます。', cite: { p: 1 } }],
  },
  'articles/nutrition-and-hydration': {
    kind: 'criteria', id: 'hydration-check', basis: '2da155b49709d00b', title: '水分について確かめること',
    lead: { text: '摂取量と、水分を取りにくくしている環境の両方を見ます。', cite: { p: 1 } },
    criteria: { groups: [{ label: '飲み物を手に取れるか' }, { label: '本人が好む飲み物が用意できるか' }, { label: '飲み込みに困りがないか' }] },
    notes: [{ label: '水分量の調整や嚥下の課題があるとき', text: '具体的な計画を担当チームで確認します。食事摂取の評価だけで、水分の取扱いまで決めないようにします。', cite: { p: 2 } }],
  },
  'articles/silent-aspiration': {
    kind: 'criteria', id: 'beyond-coughing', basis: 'b4b94d956698e237', title: 'むせのほかに記録すること',
    lead: { text: '食事場面の観察では、むせに加えて次を記録します。', cite: { p: 1 } },
    criteria: { groups: [{ label: '飲み込みに時間を要する' }, { label: '口に残る' }, { label: '途中で疲れる' }] },
    notes: [
      { label: '誤嚥を確認する必要があるとき', text: '検査で分かる内容と照合します。', cite: { p: 1 } },
      { label: '「むせなし」と書くとき', text: '続けて、何をどの程度観察したかを書きます。一回の観察で得た情報と、その後に確認が要る事項を区別できます。', cite: { p: 2 } },
    ],
  },
  'articles/medication-cascade': {
    kind: 'steps', id: 'prescribing-cascade', basis: '39248addb2a7296f', title: '処方カスケードの連鎖',
    lead: { text: '薬が追加されたことだけでは、カスケードかどうかは判断できません。', cite: { p: 2 } },
    steps: [
      { heading: '薬物有害事象による症状が出る' },
      { heading: '症状が新しい病気などと解釈される' },
      { heading: '別の薬が追加される', lines: [{ text: 'この連鎖を処方カスケードと呼びます。', cite: { p: 0 } }] },
    ],
    notes: [
      { label: '整理すること', items: ['開始日', '用量変更', '症状の経過'], cite: { p: 2 } },
      { label: '前の処方者への確認', text: '診療録の変更履歴と本人が覚えている変化を合わせると、何を確認するかが見えてきます。', cite: { p: 1 } },
    ],
  },
  'articles/hypoactive-delirium': {
    kind: 'criteria', id: 'hypoactive-signs', basis: 'f059dde864bffdaf', title: '静かな変化の捉え方',
    lead: { text: '次のような静かな変化が表れることがあります。', cite: { p: 0 } },
    criteria: { groups: [{ label: '反応がゆっくりになる' }, { label: '動きが減る' }, { label: '会話から引いていく' }] },
    lines: [{ text: '活動性の低さに加えて、変化の時間経過を見ます。', cite: { p: 1 } }],
    notes: [
      { label: '時間経過の例', text: '前日まで自分から話していた人が、急に話さなくなった場合など。', cite: { p: 1 } },
      { label: '一緒に記録すること', items: ['眠気', '食事量', '注意の向き方'], cite: { p: 1 } },
      { label: '「静かだった」と申し送るとき', text: 'その印象を、呼びかけへの反応や動作の変化に置き換えます。', cite: { p: 2 } },
    ],
  },
  'articles/sleep-restfulness': {
    kind: 'steps', id: 'sleep-time-restfulness', basis: '81a3fd0974760601', title: '時間と休養感から睡眠を聞き取る',
    steps: [
      {
        heading: '長さと休めた感覚を分けて聞く',
        lead: { text: '聞き取りでは、次を分けます。', cite: { p: 0 } },
        criteria: { groups: [{ label: '何時間眠ったか' }, { label: '起きたときに休めたと感じるか' }] },
      },
      {
        heading: '時間だけでは分からない変化を確かめる',
        lead: { text: '同じ睡眠時間でも、次が異なることがあります。', cite: { p: 1 } },
        criteria: { groups: [{ label: '夜間の中途覚醒' }, { label: '日中の眠気' }, { label: '生活への影響' }] },
        lines: [{ text: '本人が最も困っている時間帯と活動を確かめます。', cite: { p: 1 } }],
      },
      {
        heading: '経過を共有する',
        lines: [
          { text: '睡眠の記録と、日中にできていることを並べます。', cite: { p: 2 } },
          { text: '生活上のどの変化を一緒に見たいかを本人に聞いておくと、次の評価に役立ちます。', cite: { p: 2 } },
        ],
      },
    ],
  },
  'articles/intrinsic-capacity': {
    kind: 'table', id: 'capacity-environment', basis: '76c272db140ce7f5', title: '能力と環境を分けて記録する',
    lead: { text: '本人の能力と、日常の活動を支える環境を別々に記録します。', cite: { p: 1 } },
    columns: ['本人の能力', '活動を支える環境'],
    groups: [
      { label: '把握すること', rows: [{ cells: [{ text: '移動、認知、感覚などの変化', cite: { p: 0 } }, { text: '本人が暮らす環境や得られる支援', cite: { p: 0 } }] }] },
      { label: '例', rows: [{ cells: [{ text: '歩く力に変化がある', cite: { p: 1 } }, { text: '近くに休める場所や移動の支援がある', cite: { p: 1 } }] }] },
    ],
    notes: [{ label: 'ケア計画を作るとき', text: '評価中に見つかった機能の変化を、本人が維持したい活動と結びつけます。支援後に追う変化も見えてきます。', cite: { p: 2 } }],
  },
};

/**
 * 本文の途中に置く図表。after は図表の直前の段落の番号で、見出しのまとまりの最後の段落にする（まとまりを図表で分けない）。
 * 見出しは本文の見出し（h2）の下の h3 になるため、手順の図（手順ごとに h3 を置く）は使わない。
 */
export type InlineFigure = (CriteriaFigure | TableFigure) & { after: number };

const INLINE_FIGURES: Record<string, InlineFigure[]> = {
  // 「概念と基準の変遷」の年表（段落12〜16）を評価法ごとに並べ直す。CFS の2007年の版は段落6から補う
  'frailty': [{
    kind: 'table', id: 'frailty-history', after: 16, basis: 'f7a0cb1bb560dbfd', title: '評価法ごとの報告と改訂', headerWidth: 'narrow',
    lead: { text: '評価法ごとに並べ、それぞれの改訂を別に追跡します。', cite: { p: 16 } },
    columns: ['年', '出来事'],
    groups: [
      { label: 'Friedの表現型', rows: [{ header: '2001年', cells: [{ text: '表現型モデルの報告', cite: { p: 12, sources: ['FRIED'] } }] }] },
      { label: 'J-CHS', rows: [{ header: '2020年', cells: [{ text: '基準の改訂', cite: { p: 16, sources: ['JCHSEN'] } }] }] },
      { label: 'Frailty Index', rows: [
        { header: '2001年', cells: [{ text: '欠損蓄積によるFIの報告', cite: { p: 12, sources: ['FIFIRST'] } }] },
        { header: '2008年', cells: [{ text: '作成の標準的な手順を整理', cite: { p: 14 } }] },
      ] },
      { label: 'CFS', rows: [
        { header: '2005年', cells: [{ text: '原著', cite: { p: 13 } }] },
        { header: '2007年', cells: [{ text: '拡張された版', cite: { p: 6 } }] },
        { header: '2020年', cells: [{ text: 'Version 2.0', cite: { p: 16, sources: ['CFS'] } }] },
      ] },
    ],
    notes: [
      { label: '用語', text: '2014年に日本老年医学会が「フレイル」の使用を提唱しました。', cite: { p: 15 } },
      { label: 'CFSの版', text: '現行の9段階版と、当初の7段階版を区別します。', cite: { p: 13 } },
      { label: 'J-CHSとFried原著', text: '日本で用いるJ-CHSの測定条件を、Fried原著の条件と混ぜないようにします。', cite: { p: 4 } },
    ],
  }],
};

/** 本文（段落の文と引用）の指紋。図表の basis と比べる。 */
export const articleBasis = (article: EditorialArticle) => sha256(article.paragraphs).slice(0, 16);

/** 図表を引く鍵。Reference は reference_id、記事は「articles/スラッグ」。 */
export const figureKey = (article: EditorialArticle): string => article.reference_id || `articles/${article.slug}`;

/** 定義された図表。本文の指紋は確かめない（試験用）。 */
export const figureDefinition = (key: string): EditorialFigure | undefined =>
  Object.hasOwn(FIGURES, key) ? FIGURES[key] : undefined;

/** 公開する図表。本文が図表を作ったときの版から変わっていれば出さない。 */
export function figureFor(article: EditorialArticle): EditorialFigure | undefined {
  const figure = figureDefinition(figureKey(article));
  return figure && figure.basis === articleBasis(article) ? figure : undefined;
}

export const figuredKeys = () => Object.keys(FIGURES);

/** 本文の途中に置くと定義された図表。本文の指紋は確かめない（試験用）。 */
export const inlineFigureDefinitions = (key: string): InlineFigure[] =>
  Object.hasOwn(INLINE_FIGURES, key) ? INLINE_FIGURES[key]! : [];

/** 本文の途中に置く図表。冒頭の図表と同じく、本文が作ったときの版から変わっていれば出さない。 */
export function inlineFiguresFor(article: EditorialArticle): InlineFigure[] {
  return inlineFigureDefinitions(figureKey(article)).filter((figure) => figure.basis === articleBasis(article));
}

export const inlineFiguredKeys = () => Object.keys(INLINE_FIGURES);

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

// 日本語の語の切れ目。引用番号とまとめる文末を、語の単位で切り出すために使う
const wordSegmenter = new Intl.Segmenter('ja', { granularity: 'word' });
// 文字数に数えない閉じ括弧・句読点（全角・半角）と空白。行頭に置けない文字の判定にも使う
const PUNCTUATION = '）」』〕】〉》］｝。、・：；！？…‥)\\].,:;!?';
const notCounted = new RegExp(`[${PUNCTUATION}\\s]`, 'gu');
const visibleLength = (text: string) => Array.from(text.replace(notCounted, '')).length;
// 割らない続き：漢字どうし、漢字と送り仮名・助詞（「聞きます」「筋肉の量」）、カタカナどうし（「低筋量」「チェックリスト」）
const compound = /\p{Script=Han}[\p{Script=Han}\p{Script=Hiragana}]|[\p{Script=Katakana}ー][\p{Script=Katakana}ー]/u;
// 行頭に置けない文字（小さい仮名・長音・踊り字と、上の閉じ括弧・句読点）
const noLineStart = new RegExp(`^[ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶーゝゞヽヾ々${PUNCTUATION}]`, 'u');

/** 文末に、閉じ括弧・句読点以外の文字があるか（ないなら inline-block にまとめず、禁則の効く折り返しに任せる）。 */
export function figureTailHasText(tail: string): boolean {
  return visibleLength(tail) > 0;
}

/**
 * 引用番号とひとまとまりにする文末を切り出す。後ろから語を足して、閉じ括弧・句読点を除いて min 文字以上にする
 * （文は3、表の狭いセルは2）。5文字までの漢字・送り仮名・カタカナの続きは割らず、助詞の字で始まるなら7文字まで前の語も含める。
 * 8文字を超えるなら、語にこだわらず後ろの min 文字にする。どの場合も、行頭に置けない文字では始めない。
 */
export function splitFigureTail(text: string, min: number): { head: string; tail: string } {
  const segments = Array.from(wordSegmenter.segment(text), (s) => s.segment);
  let tail = '';
  while (segments.length > 0) {
    const before = segments.at(-1)!;
    const pair = (Array.from(before).at(-1) ?? '') + (Array.from(tail.trimStart())[0] ?? '');
    const joined = compound.test(pair) && visibleLength(before + tail) <= 5;
    if (visibleLength(tail) >= min && !joined) break;
    tail = segments.pop() + tail;
  }
  // 助詞の字（を・が・に・で・と・へ・の・は・も）で始まるなら、前の語も含めて送る（「入口／にします。」→「入口にします。」）。7文字まで。
  // 先頭の1字だけで見るので「できます」などの動詞も当たるが、前の語とまとめて送るだけなので害はない
  const previous = segments.at(-1);
  if (previous !== undefined && /^[をがにでとへのはも]/u.test(tail.trimStart()) && visibleLength(previous) > 0 && visibleLength(previous + tail) <= 7) {
    tail = segments.pop() + tail;
  }
  // 先頭の空白は折り返せる位置なので、まとまりの外に出す
  tail = tail.trimStart();
  if (Array.from(tail).length > 8) {
    const chars = Array.from(tail);
    tail = '';
    while (chars.length > 0 && visibleLength(tail) < min) tail = chars.pop() + tail;
  }
  const headChars = Array.from(text.slice(0, text.length - tail.length));
  while (figureTailHasText(tail) && noLineStart.test(tail) && headChars.length > 0 && !/\s/u.test(headChars.at(-1)!)) {
    tail = headChars.pop() + tail;
  }
  return { head: text.slice(0, text.length - tail.length), tail };
}

/** **〜** を強調として分ける。 */
export function emphasisParts(text: string): { text: string; strong: boolean }[] {
  return text.split('**').map((part, i) => ({ text: part, strong: i % 2 === 1 })).filter((part) => part.text.length > 0);
}
