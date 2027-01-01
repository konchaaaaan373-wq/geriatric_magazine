import type { ConceptCitation } from '../../../pipeline/concept/content';
import type { GuideExample, GuideInput, ReferenceGuide } from '../reference-guide';

// 基本チェックリスト（KCL）。質問の文と回答欄は載せず、様式の原本へ案内する。採点の仕組みも作らない。
// 行政の基準（事業対象者に当たるか）と、フレイル研究の総点（25項目の合計）は、別のものとして並べる。
const form = (locator: string): ConceptCitation => ({ source_id: 'KCLFORM', locator });
const RULES = 'p.27 様式1・事業対象者に該当する基準';
const HOW = 'pp.28–29 様式1の別紙';
const VAL: ConceptCitation = { source_id: 'KCLVAL', locator: '抄録 Results' };
const BANDS: ConceptCitation = { source_id: 'KCLMOD', locator: 'Methods・フレイルの区分' };
const FORM = 'https://www.mhlw.go.jp/content/001673837.pdf#page=43';

/** 領域ごとの項目数と、行政の基準に当たる該当数。 */
const DOMAINS = [
  { key: 'daily', label: '日常生活関連', items: 5, need: null },
  { key: 'motor', label: '運動器', items: 5, need: 3 },
  { key: 'nutrition', label: '栄養', items: 2, need: 2 },
  { key: 'oral', label: '口腔', items: 3, need: 2 },
  { key: 'home', label: '閉じこもり', items: 2, need: null },
  { key: 'memory', label: '認知', items: 3, need: 1 },
  { key: 'mood', label: 'うつ', items: 5, need: 2 },
] as const;
type Key = (typeof DOMAINS)[number]['key'];
const BROAD = 10;
export interface KclCount { counts: Partial<Record<Key, number>>; weeklyOuting: boolean }

/** 例の説明が基準と合うかを確かめるためだけに使う（読者が入力する仕組みは作らない）。 */
export function kclRead({ counts, weeklyOuting }: KclCount): { total: number; broad: number; admin: string[]; band: string } {
  const n = (k: Key) => counts[k] ?? 0;
  for (const d of DOMAINS) if (n(d.key) > d.items) throw new Error(`項目数を超えています：${d.label}`);
  if (!weeklyOuting && n('home') < 1) throw new Error('外出の項目が閉じこもりの該当数に入っていません');
  const total = DOMAINS.reduce((s, d) => s + n(d.key), 0);
  const broad = total - n('mood');
  const admin = [
    ...(broad >= BROAD ? ['うつを除く20項目'] : []),
    ...DOMAINS.filter((d) => d.need !== null && n(d.key) >= d.need).map((d) => d.label),
    ...(weeklyOuting ? [] : ['閉じこもり']),
  ];
  return { total, broad, admin, band: total >= 8 ? 'フレイル' : total >= 4 ? 'プレフレイル' : 'ロバスト（健常）' };
}

function example(topic: string, input: KclCount, want: { total: number; admin: boolean; band: string }, note: string): GuideExample {
  const r = kclRead(input);
  if (r.total !== want.total || r.admin.length > 0 !== want.admin || r.band !== want.band) throw new Error(`KCL の例が説明と違います：${topic}`);
  return {
    topic, input: DOMAINS.filter((d) => input.counts[d.key]).map((d) => `${d.label} ${input.counts[d.key]}`).join('、') + (input.weeklyOuting ? '（週1回以上は外出）' : '（外出は週1回未満）'),
    rows: [
      { label: '行政の基準', value: r.admin.length ? `${r.admin.join('、')}の基準に当たる` : 'どの基準にも当たらない', state: '' },
      { label: '総点（研究）', value: `${r.total}項目（${r.band}の範囲）`, state: '' },
    ],
    result: r.admin.length ? '行政の基準だけに当たります' : '総点だけがフレイルの範囲です', note, citations: [form(RULES), BANDS],
  };
}

export function kclGuide(_: GuideInput): ReferenceGuide {
  const row = (label: string, text: string, citations = [form(RULES)]) => ({ label, cells: [[{ text, citations }]] });
  const need = (k: Key) => { const d = DOMAINS.find((x) => x.key === k)!; return d.need === d.items ? `${d.items}項目の**すべて**` : `${d.items}項目のうち**${d.need}項目以上**`; };
  return {
    title: '基本チェックリスト（KCL）事業対象者の基準とフレイルの総点の早見表',
    description: '基本チェックリスト（KCL、25項目）の2つの読み方を早見表で比べます。介護予防の事業対象者に当たる行政の基準と、フレイル研究で使う総点（4〜7、8以上）の違い、迷う例、記録のしかたを示します。',
    conclusion: { text: '基本チェックリストには、介護予防の事業対象者をみる行政の基準と、25項目の総点でフレイルをみる研究の読み方があります。', citations: [form(RULES), VAL] },
    jumps: [{ href: '#quick-admin', label: '行政の基準' }, { href: '#quick-total', label: '総点' }, { href: FORM, label: '様式の原本' }],
    tables: [
      {
        id: 'quick-admin', caption: '事業対象者に当たる基準（行政）', columns: ['領域', '当たる条件（1つ以上）'], rows: [
          row('運動器', need('motor')),
          row('栄養', need('nutrition')),
          row('口腔', need('oral')),
          row('閉じこもり', '外出が**週1回未満**'),
          row('認知', need('memory')),
          row('うつ', need('mood')),
          row('生活全般', `うつを除く20項目のうち**${BROAD}項目以上**`),
        ],
      },
      {
        id: 'quick-total', caption: '25項目の総点（フレイル研究）', columns: ['該当した数', '区分'], rows: [
          row('0〜3', 'ロバスト（健常）', [BANDS]),
          row('4〜7', 'プレフレイル', [VAL, BANDS]),
          row('8以上', '**フレイル**', [VAL, { source_id: 'KCL', locator: '基本チェックリストによるフレイル評価' }]),
        ],
      },
    ],
    notes: [
      { text: '栄養の2項目は、6か月間の体重減少と、BMI 18.5 kg/m²未満です。', citations: [form(RULES)] },
      { text: '行政の基準は領域ごとにみます。総点が低くても、当たることがあります。', citations: [form(RULES)] },
      { text: '質問の文は変えずに使います。文と回答欄は、様式の原本を見てください。', citations: [form(HOW)] },
    ],
    caution: '読み方を比べるための表です。この表だけで、サービスの利用、診断、治療を決めるものではありません。',
    links: [{ href: FORM, label: '様式と基準の原本を開く（厚生労働省、PDF）' }],
    cases: {
      title: '読み分けで迷うところ',
      intro: '数字は領域ごとの該当数で、説明用の架空の例です。個人の判定には使えません。',
      examples: [
        example('総点は低いが、領域の基準に当たる', { counts: { motor: 1, oral: 2 }, weeklyOuting: true }, { total: 3, admin: true, band: 'ロバスト（健常）' }, '総点だけを見ると、口腔の困りごとを見落とします。'),
        example('総点は8だが、行政の基準に当たらない', { counts: { daily: 2, motor: 2, nutrition: 1, oral: 1, home: 1, mood: 1 }, weeklyOuting: true }, { total: 8, admin: false, band: 'フレイル' }, '総点は、事業の対象を決める基準ではありません。'),
        {
          topic: '体重が1年かけて減っている', input: '1年間で3 kg減った。直近6か月では1 kg',
          rows: [{ label: '質問の期間', value: '6か月間の減少をたずねている', state: '' }, { label: '記録', value: '減った量と、かかった期間', state: '' }],
          result: '体重減少の項目には当たりません', note: '項目に当たらなくても、減少が続いていることは別に書きます。', citations: [form(`${HOW}・11`)],
        },
        {
          topic: '手すりを使わずに上れるが、いつも使っている', input: '階段は手すりなしでも上れる。普段は手すりにつかまる',
          rows: [{ label: 'みること', value: 'できるかどうかより、普段しているか', state: '' }],
          result: '普段の様子で答えます', note: '習慣として手すりを使っていれば、使わずに昇っているとは数えません。', citations: [form(`${HOW}・6`)],
        },
      ],
    },
    aboutTitle: '基本チェックリストとは',
    sections: [{
      id: 'limits', title: '使うときの落とし穴と限界',
      blocks: [
        { label: '似た調査票がある', lines: [{ text: '市町村の「介護予防・日常生活圏域ニーズ調査」には、一部の質問に「できるけれどしていない」を加えた版があります。該当とする範囲をどう決めたかを書かないと、数を比べられません。', citations: [{ source_id: 'KCLMOD', locator: 'Introduction・Methods' }] }] },
        { label: '研究の値の範囲', lines: [{ text: '総点の値は、介護や支援を受けずに暮らす高齢の外来患者164人で、CHS基準のフレイルと比べて求められました。8以上でみたときの感度は89.5%、特異度は80.7%です。別の集団で同じ精度とは限りません。', citations: [VAL] }] },
        { label: '答えていない項目', lines: [{ text: '様式と別紙には、答えのない項目の数え方が書かれていません。該当なしとはせず、項目と理由を残して聞き直します。', citations: [form('pp.27–29')] }] },
        { label: '記録に残すこと', lines: [{ text: '使った版、記入日、答えた人、領域ごとの該当数、総点、どちらの読み方をしたかを残します。' }] },
      ],
    }],
    headingIds: {},
    toc: [{ href: '#edge-cases', label: '読み分けで迷うところ' }, { href: '#kcl-use', label: '使い方の流れ' }, { href: '#limits', label: '落とし穴と限界' }, { href: '#sources', label: '出典' }],
    next: ['frailty-j-chs-2020', 'fried-phenotype', 'clinical-frailty-scale', 'frailty-assessment-choice', 'mna-sf-scope'],
    sources: [{
      source_id: 'KCLFORM', citation: '厚生労働省老健局. 介護保険最新情報 Vol.1480（令和8年3月13日）. 様式1 基本チェックリスト様式例及び事業対象者に該当する基準.',
      url: FORM, checked_scope: '様式1と別紙（PDF 43〜45枚目）', doi: null, pmid: null, fulltext_locator_url: null,
    }, {
      source_id: 'KCLVAL', citation: 'Satake S, Senda K, Hong YJ, Miura H, Endo H, Sakurai T, et al. Validity of the Kihon Checklist for assessing frailty status. Geriatr Gerontol Int. 2016;16(6):709–715.',
      url: 'https://pubmed.ncbi.nlm.nih.gov/26171645/', checked_scope: '抄録', doi: '10.1111/ggi.12543', pmid: '26171645', fulltext_locator_url: null,
    }, {
      source_id: 'KCLMOD', citation: 'Watanabe R, Tsuji T, Ide K, Noguchi T, Yasuoka M, Kamiji K, et al. Predictive validity of the modified Kihon Checklist for the incidence of functional disability among older people: A 3-year cohort study from the JAGES. Geriatr Gerontol Int. 2022;22(8):667–674.',
      url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC9540013/', checked_scope: '本文（区分と、3択の版の説明）', doi: '10.1111/ggi.14439', pmid: '35843630', fulltext_locator_url: null,
    }],
  };
}
