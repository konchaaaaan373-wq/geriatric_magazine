import type { ConceptCitation } from '../../../pipeline/concept/content';
import type { EditorialPage } from '../../../pipeline/editorial-publication';
import type { GuideInput, ReferenceGuide } from '../reference-guide';

// Barthel Index。動作ごとの点、段階の説明、用紙は載せず、採点の仕組みも作らない。版の見分け方と、点に添える記録だけを書く。
const c = (source_id: string, locator: string): ConceptCitation => ({ source_id, locator });
const REVIEW = (locator = 'Barthel Index の節') => c('BIREVIEW', locator);
const COLLIN = c('BICOLLIN', '抄録');
const SHAH = c('BISHAH', '抄録');
const GUIDE = 'https://www.sralab.org/rehabilitation-measures/barthel-index';

export const BARTHEL_ARTICLE: EditorialPage['article'] = {
  slug: 'barthel-index', title: 'Barthel Indexの版の違いと記録', theme: 'function', theme_ja: '生活機能・CGA', kind: '測定', reference_id: 'cga-barthel-index',
  paragraphs: [
    { heading: null, text: 'Barthel Indexは、身の回りの動作と移動の自立度を10の動作でみる尺度です。1965年にMahoneyとBarthelが発表しました。', citations: [REVIEW(), c('BI1965', '書誌')] },
    { heading: '合計点と動作ごとの結果', text: '合計点は経過や集団を比べるときに使われますが、日々のケアでは動作ごとの結果のほうが多くを伝えます。同じ合計点でも、手助けが要る動作は人によって違います。', citations: [REVIEW()] },
    { heading: '版をそろえる理由', text: '「Barthel Index」の名前で、項目を減らした版や段階を増やした版も使われています。小さな変更でも尺度の性質が変わるため、同じ版で続けて評価することが勧められています。', citations: [REVIEW()] },
  ],
  related_slugs: ['basic-adl', 'instrumental-adl', 'capacity-vs-performance', 'cga-overview'], flow: null,
};

export function barthelGuide(_: GuideInput): ReferenceGuide {
  return {
    title: 'Barthel Index（バーセルインデックス）版の違いと記録の早見表',
    description: 'Barthel Index（BI）の版の違い（100点満点と20点満点、段階を増やした改変版）の見分け方と、点数に添える記録を早見表にまとめました。天井効果、IADLとの違い、公式の利用案内も示します。',
    conclusion: { text: 'Barthel Indexの点は、使った版と満点が分からなければ比べられません。', citations: [REVIEW(), COLLIN] },
    jumps: [{ href: '#quick-versions', label: '版の違い' }, { href: '#quick-record', label: '記録例' }, { href: GUIDE, label: '利用案内' }],
    tables: [
      {
        id: 'quick-versions', caption: '版の見分け方', columns: ['点の書き方', '見分け方'], rows: [
          { label: '100点満点', cells: [[{ text: '合計が**0〜100**。点が高いほど自立している', citations: [REVIEW()] }]] },
          { label: '20点満点', cells: [[{ text: '合計が**0〜20**。Collinらの1988年の研究などで使われた', citations: [COLLIN] }]] },
          { label: '改変版（MBI）', cells: [[{ text: 'Shahらが**段階を増やした**版。点の付け方が原法と違う', citations: [SHAH] }]] },
          { label: '記載なし', cells: [[{ text: '満点と版を確かめるまで、比べない' }]] },
        ],
      },
      {
        id: 'quick-record', caption: '点数に添える記録', columns: ['項目', '記録例（架空）'], rows: [
          { label: '評価日・評価者', cells: [[{ text: '入院7日目、作業療法士' }]] },
          { label: '版と満点', cells: [[{ text: '100点満点の版（手引きの名前も書く）' }]] },
          { label: '調べ方', cells: [[{ text: '病棟での様子を看護師に聞いた' }]] },
          { label: '場所と道具', cells: [[{ text: '病棟、歩行器' }]] },
          { label: '合計点', cells: [[{ text: '65/100' }]] },
          { label: '手助けの内容', cells: [[{ text: '階段と入浴に手助けが要る' }]] },
          { label: '測れない動作', cells: [[{ text: '階段は病棟で試していない' }]] },
        ],
      },
    ],
    notes: [
      { text: '点は必ず「65/100」のように満点を付けて書きます。' },
      { text: '認知機能や意思疎通の困難は、この尺度の点には表れません。', citations: [REVIEW('Barthel Index の節・限界')] },
      { text: '動作ごとの点と段階の説明は、ここには載せていません。使う版の手引きで評価します。' },
    ],
    caution: '版の確認と記録のための表です。この表だけで点数、退院先、介護の量を決めるものではありません。',
    links: [{ href: GUIDE, label: '版と利用条件の案内を開く（Shirley Ryan AbilityLab、英語）' }],
    cases: {
      title: '読み方で迷うところ',
      intro: '説明用の架空の例です。個人の評価には使えません。',
      examples: [
        {
          topic: '紹介状に「BI 20点」とだけある', input: '満点と版の記載がない',
          rows: [{ label: '20点満点なら', value: '満点で、みた動作はすべて自立', state: '' }, { label: '100点満点なら', value: '多くの動作に手助けが要る', state: '' }],
          result: '版が分かるまで、解釈しません', note: '紹介元に、満点と版、動作ごとの結果を確かめます。', citations: [REVIEW(), COLLIN],
        },
        {
          topic: '満点なのに、暮らしに困っている', input: 'BI 100/100。買い物と薬の管理ができなくなった',
          rows: [{ label: 'BIでみたもの', value: '基本的な身の回りの動作と移動', state: '' }, { label: '別にみるもの', value: '買い物、服薬、お金の管理（IADL）', state: '' }],
          result: '満点でも、困りごとがないとは言えません', note: '満点に達すると、それより上の変化は点に出ません（天井効果）。', citations: [REVIEW('Barthel Index の節・天井効果')],
        },
        {
          topic: '合計点は同じだが、動作が入れ替わった', input: '前回も今回も 70/100',
          rows: [{ label: '前回', value: '入浴と階段に手助け', state: '' }, { label: '今回', value: '排泄に手助け。階段は自立', state: '' }],
          result: '「変化なし」とは書きません', note: '動作ごとの結果を並べて、支援を見直します。', citations: [REVIEW()],
        },
        {
          topic: '20点満点で1点下がった', input: '16/20 から 15/20。評価者が違う',
          rows: [{ label: '研究での目安', value: '4点の差は、実際の差とみられた', state: '' }],
          result: '点の差だけで、悪化とは決めません', note: '25人の研究の値です。動作の変化と、調べ方の違いを確かめます。', citations: [COLLIN],
        },
      ],
    },
    aboutTitle: 'Barthel Indexとは',
    sections: [{
      id: 'limits', title: '使うときの落とし穴と限界',
      blocks: [
        { label: '区切りの点', lines: [{ text: '「自立」や「予後良好」とする点は、文献によって違います。区切りを使うときは、出典と対象を一緒に書きます。', citations: [REVIEW()] }] },
        { label: '床と天井', lines: [{ text: '重い状態では、よくなっても0点のままのことがあります。軽い状態では、困りごとが残っても満点になります。', citations: [REVIEW('Barthel Index の節・床効果と天井効果')] }] },
        { label: '調べ方', lines: [{ text: 'Collinらの研究では、普段の様子を知る看護師や家族に聞く方法は、実際に動作を試す方法と同じくらい信頼できました。どの方法で調べたかを残します。', citations: [COLLIN] }] },
        { label: '「できる」と「している」', lines: [{ text: '検査でできた動作と、普段している動作は違うことがあります。使う手引きがどちらを求めているかを確かめ、場面を書き添えます。', citations: [c('ICF', 'Activity and Participation の Capacity と Performance')] }], link: { href: '/articles/capacity-vs-performance/', label: '「できるADL」と「しているADL」をどう記録するか' } },
        { label: '利用条件', lines: [{ text: '用紙や電子版を使う前に、版ごとの利用条件を確かめてください。案内のページは、許諾の窓口としてMapi Research Trustを挙げています。', citations: [c('BIUSE', '利用条件の案内')] }] },
      ],
    }],
    headingIds: { '合計点と動作ごとの結果': 'total', '版をそろえる理由': 'versions' },
    toc: [{ href: '#edge-cases', label: '読み方で迷うところ' }, { href: '#versions', label: '版をそろえる理由' }, { href: '#limits', label: '落とし穴と限界' }, { href: '#sources', label: '出典' }],
    next: ['basic-adl', 'instrumental-adl', 'capacity-vs-performance', 'functional-baseline', 'cga-overview'],
    sources: [{
      source_id: 'BIREVIEW', citation: 'Harrison JK, McArthur KS, Quinn TJ. Assessment scales in stroke: clinimetric and clinical considerations. Clin Interv Aging. 2013;8:201–211.',
      url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC3578502/', checked_scope: '本文（動作ごとの点の表は引用しない）', doi: '10.2147/CIA.S32405', pmid: '23440256', fulltext_locator_url: null,
    }, {
      source_id: 'BI1965', citation: 'Mahoney FI, Barthel DW. Functional evaluation: the Barthel Index. Md State Med J. 1965;14:61–65.',
      url: 'https://pubmed.ncbi.nlm.nih.gov/14258950/', checked_scope: '書誌のみ', doi: null, pmid: '14258950', fulltext_locator_url: null,
    }, {
      source_id: 'BICOLLIN', citation: 'Collin C, Wade DT, Davies S, Horne V. The Barthel ADL Index: a reliability study. Int Disabil Stud. 1988;10(2):61–63.',
      url: 'https://pubmed.ncbi.nlm.nih.gov/3403500/', checked_scope: '抄録', doi: '10.3109/09638288809164103', pmid: '3403500', fulltext_locator_url: null,
    }, {
      source_id: 'BISHAH', citation: 'Shah S, Vanclay F, Cooper B. Improving the sensitivity of the Barthel Index for stroke rehabilitation. J Clin Epidemiol. 1989;42(8):703–709.',
      url: 'https://pubmed.ncbi.nlm.nih.gov/2760661/', checked_scope: '抄録', doi: '10.1016/0895-4356(89)90065-6', pmid: '2760661', fulltext_locator_url: null,
    }, {
      source_id: 'BIUSE', citation: 'Shirley Ryan AbilityLab. Rehabilitation Measures: Barthel Index.',
      url: GUIDE, checked_scope: '運営者が確認した要旨（版と許諾の窓口）', doi: null, pmid: null, fulltext_locator_url: null,
    }],
  };
}
