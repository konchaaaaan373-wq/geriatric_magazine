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
    columns: ['評価の目的', '評価法'], wideHeader: true,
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
