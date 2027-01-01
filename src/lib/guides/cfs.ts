import type { ConceptCitation } from '../../../pipeline/concept/content';
import type { GuideInput, ReferenceGuide } from '../reference-guide';

// CFS は開発元に著作権がある。図、尺度の表、段階の名前と定義は載せず、段階を選ばせる仕組みも作らない（公式ページへ案内する）。
// ここに書くのは、開発者の案内（Rockwood & Theou 2020）で確かめた、平時の情報の集め方・限界と、記録の形だけ。
const g = (locator: string): ConceptCitation => ({ source_id: 'CFSGUIDE', locator });
const WHAT = 'What is the Clinical Frailty Scale?';
const OFFICIAL = 'https://www.dal.ca/sites/gmr/our-tools/clinical-frailty-scale.html';

export function cfsGuide(_: GuideInput): ReferenceGuide {
  return {
    title: 'Clinical Frailty Scale（CFS）平時の情報収集と記録の早見表',
    description: 'Clinical Frailty Scale（CFS）で評価する前に集める平時の情報と、点数に添えて残す記録の項目を早見表にまとめました。急性期の扱い、使えない対象、公式の尺度と利用条件も案内します。',
    conclusion: { text: 'CFSは、急な病気になる前の平時の状態を、聞き取りと観察から臨床判断でまとめる尺度です。', citations: [g(WHAT)] },
    jumps: [{ href: '#quick-gather', label: '集める情報' }, { href: '#quick-record', label: '記録例' }, { href: OFFICIAL, label: '公式の尺度' }],
    tables: [
      {
        id: 'quick-gather', caption: '平時について集める情報', columns: ['確かめること', '内容'], rows: [
          { label: '時点', cells: [[{ text: '今回の病気で変わる前の状態。急性期では**2週間前**の様子をみる', citations: [{ source_id: 'CFSTIPS', locator: '急性期の評価' }, g(WHAT)] }]] },
          { label: '動き', cells: [[{ text: '移動、バランス、歩行補助具', citations: [g(WHAT)] }]] },
          { label: '生活機能', cells: [[{ text: '食事、更衣、買い物、調理、お金の管理' }]] },
          { label: '認知', cells: [[{ text: '考える力や記憶の普段の様子' }]] },
          { label: '健康の感じ方', cells: [[{ text: '本人が自分の健康をどう感じていたか' }]] },
          { label: '活動と薬', cells: [[{ text: '普段の活動量、使っている薬' }]] },
          { label: '情報源', cells: [[{ text: '本人と、普段の様子を知る家族など', citations: [g(`${WHAT}・Final Hints About Scoring and Next Steps`)] }]] },
        ],
      },
      {
        id: 'quick-record', caption: '点数に添える記録', columns: ['項目', '記録例（架空）'], rows: [
          { label: '評価日・評価者', cells: [[{ text: '入院当日、病棟看護師' }]] },
          { label: '使った版', cells: [[{ text: 'Version 2.0' }]] },
          { label: '平時とした時点', cells: [[{ text: '発熱する前、入院の2週間前' }]] },
          { label: '情報源', cells: [[{ text: '本人と、同居の家族' }]] },
          { label: '平時の様子', cells: [[{ text: '屋内は杖で歩く。買い物は家族と一緒に行く' }]] },
          { label: '急な変化', cells: [[{ text: '入院後は、立ち上がりに介助が必要' }]] },
          { label: '分からないこと', cells: [[{ text: '薬の管理を誰がしていたか' }]] },
          { label: '点数と根拠', cells: [[{ text: '公式の尺度と照らした点数と、その判断の理由' }]] },
        ],
      },
    ],
    notes: [
      { text: '質問票ではないため、集めた情報を公式の尺度の説明と照らして判断します。添えられた絵だけでは決めません。', citations: [g(WHAT)] },
      { text: '終末期には平時の状態によらない扱いがあります。公式の説明で確かめてください。', citations: [g('Using the Clinical Frailty Scale in People Towards the End of Life')] },
      { text: '尺度の図、表、段階の定義は開発元に著作権があるため、ここには載せていません。' },
    ],
    caution: '情報収集と記録のための表です。尺度そのものではなく、この表だけで点数や治療の方針を決めるものではありません。',
    links: [{ href: OFFICIAL, label: '公式の尺度を開く（Dalhousie大学、英語）' }, { href: 'https://www.dal.ca/sites/gmr/our-tools/permission-for-use.html', label: '利用条件と申請（Dalhousie大学、英語）' }],
    cases: {
      title: '評価で迷うところ',
      intro: '説明用の架空の例です。点数は示さず、情報の扱い方だけを示します。',
      examples: [
        {
          topic: '急な病気で動けなくなっている', input: '普段は一人で外出していた。肺炎で入院し、いまは起き上がれない',
          rows: [{ label: '評価に使う', value: '入院前の外出や家事の様子', state: '' }, { label: '別に書く', value: '入院後に起き上がれないこと', state: '' }],
          result: '平時の状態で評価します', note: '見通しを考えるには、平時の状態と急な病気の重さの両方が必要です。', citations: [g(WHAT)],
        },
        {
          topic: 'もともとしていない家事がある', input: 'お金の管理は、以前から配偶者がしてきた',
          rows: [{ label: '確かめる', value: '以前できていたことが、できなくなったか', state: '' }],
          result: 'していないことだけで、できないとは数えません', note: '生活機能は、以前からの変化をみます。', citations: [g('Using the Clinical Frailty Scale to Grade Clinically Meaningfully Increased Risk')],
        },
        {
          topic: '本人から聞き取れない', input: 'せん妄があり、一人暮らし',
          rows: [{ label: '情報源', value: '離れて住む家族、訪問介護の担当者', state: '' }, { label: '記録', value: '誰から聞いたかと、分からないこと', state: '' }],
          result: '普段の様子を知る人に確かめます', note: '後から情報が得られたら、評価を見直せるように残します。',
        },
        {
          topic: '若い人や、一つの障害だけがある人', input: '40代、脊髄損傷で車いすを使い、状態は安定している',
          rows: [{ label: '対象', value: '高齢者のフレイルをみるために作られた尺度', state: '' }],
          result: 'CFSは使いません', note: '若い人や、安定した単一の障害がある人では、広く検証されていません。', citations: [g(`抄録・${WHAT}・Summary`)],
        },
      ],
    },
    aboutTitle: 'CFSとは',
    sections: [{
      id: 'limits', title: '使うときの限界',
      blocks: [
        { label: '判断のばらつき', lines: [{ text: '臨床判断による尺度なので、評価者によって差が出ることがあります。迷うときは、経験のある同僚に相談します。', citations: [g('Final Hints About Scoring and Next Steps・Summary')] }] },
        { label: '方針を決めるとき', lines: [{ text: '点数は、本人に合わせたケア計画の代わりにはなりません。ほかの臨床情報と合わせて使います。', citations: [g('Summary')] }] },
        { label: '利用条件', lines: [
          { text: '使う前に、大学の窓口で利用許諾を申請します。通常無償とされているのは、申請した非商用の利用です。研究や教育が目的でも、無条件に使えるわけではありません。', citations: [{ source_id: 'CFSRIGHTS', locator: 'Permission for Use（非商用利用の申請と費用）' }] },
          { text: '条件は変わることがあるため、公式の案内で最新の内容を確かめてください。開発者は、尺度を改変しないよう求めています。', citations: [g('Conflict of interest disclosures')] },
        ] },
      ],
    }],
    headingIds: {},
    toc: [{ href: '#edge-cases', label: '評価で迷うところ' }, { href: '#cfs-record', label: '評価から記録まで' }, { href: '#limits', label: '限界と利用条件' }, { href: '#sources', label: '出典' }],
    next: ['frailty-assessment-choice', 'frailty-and-disability', 'frailty-index', 'kihon-checklist', 'frailty-j-chs-2020'],
    sources: [{
      source_id: 'CFSGUIDE', citation: 'Rockwood K, Theou O. Using the Clinical Frailty Scale in Allocating Scarce Health Care Resources. Can Geriatr J. 2020;23(3):210–215.',
      url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC7458601/', checked_scope: '本文（段階ごとの説明は引用しない）', doi: '10.5770/cgj.23.463', pmid: '32904824', fulltext_locator_url: null,
    }, {
      source_id: 'CFSTIPS', citation: 'Dalhousie University, Geriatric Medicine Research. Top Tips to help you use the Clinical Frailty Scale. 2020.',
      url: 'https://cdn.dal.ca/content/dam/dalhousie/pdf/sites/gmr/CFS-Top-Tips_2020Jun05_EN_A4.pdf', checked_scope: '運営者が確認した要旨（急性期の評価の時点）', doi: null, pmid: null, fulltext_locator_url: null,
    }],
  };
}
