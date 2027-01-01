import type { ConceptCitation } from '../../../pipeline/concept/content';
import type { GuideInput, ReferenceGuide } from '../reference-guide';

// MNA-SF は公式の用紙で評価する。質問の文、項目ごとの点、用紙の図は載せず、採点の仕組みも作らない。
// ここに書くのは、公式の合計点をどう読み、何を一緒に残すかだけ。
const m = (locator: string): ConceptCitation => ({ source_id: 'MNA', locator });
const BANDS = m('Results・Figure 3の説明（3区分）');
const OFFICIAL = 'https://www.mna-elderly.com/';

export function mnaGuide(_: GuideInput): ReferenceGuide {
  return {
    title: 'MNA-SF（簡易栄養状態評価表）の読み方と記録の早見表',
    description: 'MNA-SF（簡易栄養状態評価表の短縮版）の合計点の3区分（12〜14、8〜11、0〜7）の読み方と、一緒に残す記録を早見表にまとめました。GLIMの診断との違い、版の違い、公式の用紙と利用窓口も案内します。',
    conclusion: { text: 'MNA-SFは高齢者の低栄養のスクリーニングです。結果だけでGLIMの低栄養とは診断できません。', citations: [m('Conclusion'), { source_id: 'GLIM', locator: 'Table 3・Figure 1' }] },
    jumps: [{ href: '#quick-read', label: '点の読み方' }, { href: '#quick-record', label: '記録例' }, { href: OFFICIAL, label: '公式サイト' }],
    tables: [
      {
        id: 'quick-read', caption: '合計点の読み方（2009年版）', columns: ['合計点', '区分'], rows: [
          { label: '12〜14', cells: [[{ text: '栄養状態は良好', citations: [BANDS] }]] },
          { label: '8〜11', cells: [[{ text: '**低栄養のおそれ**', citations: [BANDS] }]] },
          { label: '0〜7', cells: [[{ text: '**低栄養**（スクリーニングの区分）', citations: [BANDS] }]] },
        ],
      },
      {
        id: 'quick-record', caption: '点数に添える記録', columns: ['項目', '記録例（架空）'], rows: [
          { label: '評価日・評価者', cells: [[{ text: '入所3日目、管理栄養士' }]] },
          { label: '使った版', cells: [[{ text: '2009年改訂版の日本語の用紙' }]] },
          { label: '体の測定', cells: [[{ text: 'BMI（身長は1年前の値）' }]] },
          { label: '答えた人', cells: [[{ text: '本人。食事量は施設の職員' }]] },
          { label: '合計点と区分', cells: [[{ text: '9点、低栄養のおそれ' }]] },
          { label: '分からないこと', cells: [[{ text: '入所前の体重' }]] },
          { label: '次にすること', cells: [[{ text: '体重の経過と食事量を確かめ、GLIMで評価する' }]] },
        ],
      },
    ],
    notes: [
      { text: '区分の「低栄養」と、GLIMの診断は別のものです。' },
      { text: 'BMIが分からないときは、下腿周囲長を使う版があります。どちらを使ったかを書きます。', citations: [m('Conclusion')] },
      { text: '質問と項目ごとの点は、ここには載せていません。公式の用紙で評価します。' },
    ],
    caution: '公式の用紙で出した合計点を読み、記録するための表です。この表だけで点数、診断、治療を決めるものではありません。',
    links: [{ href: OFFICIAL, label: '公式サイトで用紙を確かめる（MNA、英語）' }, { href: 'https://www.mna-elderly.com/mna-feedback', label: '利用許諾の問い合わせ（MNA、英語）' }],
    cases: {
      title: '読み方で迷うところ',
      intro: '説明用の架空の例です。個人の診断には使えません。',
      examples: [
        {
          topic: '合計点が11点', input: '2009年の改訂版で11点',
          rows: [{ label: '2009年の改訂版', value: '8〜11点に入る', state: '低栄養のおそれ' }, { label: '2001年の開発論文', value: '11点以上を正常として精度を示した', state: '正常' }],
          result: '改訂版では「低栄養のおそれ」です', note: '古い論文と比べるときは、どの区切りを使ったかを確かめます。', citations: [BANDS, { source_id: 'MNA2001', locator: '抄録 Results' }],
        },
        {
          topic: '7点なら、GLIMでも低栄養か', input: 'MNA-SFが7点',
          rows: [{ label: '分かったこと', value: 'スクリーニングで低栄養の区分', state: '' }, { label: 'まだ必要なこと', value: 'GLIMの表現型と病因を1つ以上ずつ', state: '' }],
          result: 'GLIMの診断には、追加の評価が必要です', note: '重症度も、MNA-SFの点ではなくGLIMの表現型で決めます。', citations: [{ source_id: 'GLIM', locator: 'Table 3・Table 4' }],
        },
        {
          topic: '寝たきりで身長と体重を測れない', input: 'BMIを計算できない',
          rows: [{ label: '選べる方法', value: '下腿周囲長を使う版', state: '' }, { label: '元のMNAとの一致', value: 'BMIの版 79.9%、下腿周囲長の版 72.9%', state: '' }],
          result: '下腿周囲長の版を使ったと書きます', note: '次の評価も、できるだけ同じ版で比べます。', citations: [m('Results・3区分のクロス集計（BMI版・下腿周囲長版）')],
        },
        {
          topic: '本人が質問に答えられない', input: '認知症があり、最近の食事量を思い出せない',
          rows: [{ label: '情報源', value: '普段の食事を知る家族や職員', state: '' }],
          result: '周りの人の助けを借りて評価します', note: '誰から聞いたかを、点数と一緒に残します。', citations: [m('Discussion・介護者や代理人の助け')],
        },
      ],
    },
    aboutTitle: 'MNA-SFとは',
    sections: [{
      id: 'glim', title: 'GLIMとの違い',
      blocks: [
        { label: '役割', lines: [{ text: 'MNA-SFは、詳しい評価が必要な人を見つけるための道具です。GLIMは、スクリーニングの後に、表現型と病因を組み合わせて低栄養を診断し、重症度を決めます。', citations: [m('Conclusion'), { source_id: 'GLIM', locator: 'Figure 1・Table 3・Table 4' }] }] },
        { label: '引き継ぐ情報', lines: [{ text: '体重の変化は、量と期間を書き直します。点数だけでは、GLIMの条件に当たるかを確かめられません。', citations: [{ source_id: 'GLIM', locator: 'Table 3' }] }] },
      ],
    }, {
      id: 'limits', title: '使うときの限界',
      blocks: [
        { label: '対象', lines: [{ text: '改訂版の研究は、65歳以上の人のデータで行われました。若い人には、この結果をそのまま当てはめません。', citations: [m('Results・対象')] }] },
        { label: '区分のずれ', lines: [{ text: '改訂版の3区分は、元のMNAの区分と約8割で一致しました。残りは1段階ずれています。区切りに近い点では、体重や食事量の変化も合わせてみます。', citations: [m('Results・3区分のクロス集計（BMI版）')] }] },
        { label: '利用条件', lines: [{ text: '用紙の転載や電子化を考えるときは、公式の窓口で条件を確かめてください。', citations: [{ source_id: 'MNAPERM', locator: '利用許諾の窓口' }] }] },
      ],
    }],
    headingIds: {},
    toc: [{ href: '#edge-cases', label: '読み方で迷うところ' }, { href: '#mna-sf-flow', label: '評価から診断まで' }, { href: '#glim', label: 'GLIMとの違い' }, { href: '#limits', label: '限界と利用条件' }, { href: '#sources', label: '出典' }],
    next: ['glim-diagnosis', 'nutrition-screening-vs-diagnosis', 'involuntary-weight-loss', 'low-bmi-and-malnutrition', 'kihon-checklist'],
    sources: [{
      // 初版と同じ論文。この補足では本文まで確かめたので、確認範囲とリンク先だけを改める（初版の一覧は変えない）
      source_id: 'MNA', citation: 'Kaiser MJ, Bauer JM, Ramsch C, Uter W, Guigoz Y, Cederholm T, et al. Validation of the Mini Nutritional Assessment short-form (MNA-SF): a practical tool for identification of nutritional status. J Nutr Health Aging. 2009;13(9):782–788.',
      url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC12878690/', checked_scope: '本文（質問と項目ごとの点は引用しない）', doi: '10.1007/s12603-009-0214-7', pmid: '19812868', fulltext_locator_url: null,
    }, {
      source_id: 'MNA2001', citation: 'Rubenstein LZ, Harker JO, Salvà A, Guigoz Y, Vellas B. Screening for undernutrition in geriatric practice: developing the short-form mini-nutritional assessment (MNA-SF). J Gerontol A Biol Sci Med Sci. 2001;56(6):M366–M372.',
      url: 'https://pubmed.ncbi.nlm.nih.gov/11382797/', checked_scope: '抄録', doi: '10.1093/gerona/56.6.m366', pmid: '11382797', fulltext_locator_url: null,
    }, {
      source_id: 'MNAPERM', citation: 'Mini Nutritional Assessment（MNA）公式サイト. 問い合わせ窓口.',
      url: 'https://www.mna-elderly.com/mna-feedback', checked_scope: '運営者が確認した要旨（利用許諾の窓口）', doi: null, pmid: null, fulltext_locator_url: null,
    }],
  };
}
