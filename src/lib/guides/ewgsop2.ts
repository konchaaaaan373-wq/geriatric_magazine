import type { ConceptCitation } from '../../../pipeline/concept/content';
import type { EditorialPage } from '../../../pipeline/editorial-publication';
import type { GuideInput, ReferenceGuide } from '../reference-guide';

// EWGSOP2。値は原著 Table 3（女性の ASM/身長² は2019年の訂正後の値）。AWGS 2025 の値は、承認済みの改訂から取る。
const e = (locator: string): ConceptCitation => ({ source_id: 'EWGSOP2', locator });
const FIX: ConceptCitation = { source_id: 'EWGSOP2FIX', locator: '訂正文（Table 3 女性のASM/身長²）' };
const T3 = e('Table 3');
/** 値は原著の表記。5.5 は訂正後、6.0 は訂正前の誤り。 */
export const EWGSOP2 = { grip: { male: 27, female: 16 }, asm: { male: 20, female: 15 }, index: { male: '7.0', female: '5.5', before: '6.0' }, chair: 15, gait: '0.8', sppb: 8, tug: 20, walk400: 6 } as const;
const V = EWGSOP2;

export const EWGSOP2_ARTICLE: EditorialPage['article'] = {
  slug: 'sarcopenia-ewgsop2', title: 'サルコペニアの診断基準（EWGSOP2）', theme: 'sarcopenia', theme_ja: 'サルコペニア', kind: '基準', reference_id: 'sarcopenia-ewgsop2',
  paragraphs: [
    { heading: null, text: 'EWGSOP2は、欧州のワーキンググループが2018年にまとめ、2019年の医学誌に掲載された、サルコペニアの定義と診断の合意です。', citations: [e('抄録')] },
    { heading: '疑いから重症度まで', text: '疑う症状やSARC-Fで対象を見つけ、筋力を測ります。低筋力があれば「サルコペニアの可能性が高い」とし、筋量または筋質の低下で診断を確定します。身体機能の低下が加わると重症とします。', citations: [e('Table 1・Find-Assess-Confirm-Severity')] },
    { heading: '2010年版からの変更', text: '2010年版と比べ、低筋力を中心に置いた点が大きな変更です。2010年版では具体的なカットオフ値が勧告されていませんでしたが、EWGSOP2は検査ごとの値を示しました。', citations: [e('抄録・Defining cut-off points for sarcopenia tests')] },
  ],
  related_slugs: ['sarcopenia-awgs-2025', 'sarcopenia', 'awgs-2019-to-2025'], flow: null,
};

export function ewgsop2Guide({ find }: GuideInput): ReferenceGuide {
  const revision = find('sarcopenia-awgs-2025')?.revision;
  const groups = revision && 'thresholds' in revision ? revision.thresholds.groups : [];
  const awgs = (id: string) => {
    const g = groups.find((x) => x.id === id); const r = g?.rows.find((x) => x.age === '65歳以上');
    if (!g || !r || g.comparator !== 'lt') throw new Error(`AWGS 2025 の基準値がありません：${id}`);
    return { ...r, unit: g.unit!, citations: g.citations.filter((c) => c.source_id === 'AWGS25') };
  };
  const grip = awgs('grip'); const dxa = awgs('asm-dxa-height');
  if (!(27 < Number(grip.male) && Number(V.index.female) < 5.7 && 5.7 < Number(V.index.before))) throw new Error('EWGSOP2 の例が説明と違います');
  const cut = (label: string, male: string, female: string, citations = [T3]) => ({ label, cells: [[{ text: male, citations }], [{ text: female, citations }]] });
  return {
    title: 'EWGSOP2 サルコペニア診断基準 カットオフ値の早見表（訂正版）',
    description: `EWGSOP2の握力、椅子立ち上がり、四肢骨格筋量、歩行速度などのカットオフ値を早見表で引けます。女性のASM/身長²は訂正後の${V.index.female} kg/m²未満です。AWGS 2025との違いと迷う例も示します。`,
    conclusion: { text: 'EWGSOP2では、低筋力があれば可能性が高いとし、低筋量または筋質の低下で診断を確定します。身体機能の低下も加われば重症です。', citations: [e('Table 1')] },
    jumps: [{ href: '#quick-cutoffs', label: '基準値' }, { href: '#quick-awgs', label: 'AWGSとの違い' }],
    tables: [
      {
        id: 'quick-cutoffs', caption: 'カットオフ値', columns: ['検査', '男性', '女性'], rows: [
          cut('筋力：握力', `**${V.grip.male} kg未満**`, `**${V.grip.female} kg未満**`),
          cut('筋力：椅子立ち上がり5回', `**${V.chair}秒を超える**`, `**${V.chair}秒を超える**`),
          cut('筋量：ASM', `**${V.asm.male} kg未満**`, `**${V.asm.female} kg未満**`),
          cut('筋量：ASM/身長²', `**${V.index.male} kg/m²未満**`, `**${V.index.female} kg/m²未満**`, [T3, FIX]),
          cut('機能：歩行速度', `**${V.gait} m/s以下**`, `**${V.gait} m/s以下**`),
          cut('機能：SPPB', `**${V.sppb}点以下**`, `**${V.sppb}点以下**`),
          cut('機能：TUG', `**${V.tug}秒以上**`, `**${V.tug}秒以上**`),
          cut('機能：400 m歩行', `完歩できない、または**${V.walk400}分以上**`, `完歩できない、または**${V.walk400}分以上**`),
        ],
      },
      {
        id: 'quick-awgs', caption: 'AWGS 2025との違い', columns: ['比べること', 'EWGSOP2', 'AWGS 2025'], rows: [
          { label: '診断', cells: [[{ text: '低筋力に、筋量または筋質の低下が加わると確定', citations: [e('Table 1')] }], [{ text: '低筋力と低筋量の両方', citations: [{ source_id: 'AWGS25', locator: '抄録' }] }]] },
          { label: '身体機能', cells: [[{ text: '重症かどうかをみる', citations: [e('Table 1')] }], [{ text: '転帰として別に評価する', citations: [{ source_id: 'AWGS25', locator: '抄録' }] }]] },
          { label: '握力（男性・女性）', cells: [[{ text: `${V.grip.male}・${V.grip.female} kg未満`, citations: [T3] }], [{ text: `${grip.male}・${grip.female} ${grip.unit}未満（65歳以上）`, citations: grip.citations }]] },
          { label: 'ASM/身長²（男性・女性）', cells: [[{ text: `${V.index.male}・${V.index.female} kg/m²未満`, citations: [T3, FIX] }], [{ text: `${dxa.male}・${dxa.female} ${dxa.unit}未満（65歳以上、DXA）`, citations: dxa.citations }]] },
        ],
      },
    ],
    notes: [
      { text: `女性のASM/身長²は、最初の掲載で${V.index.before} kg/m²と誤って示され、${V.index.female} kg/m²に訂正されました。`, citations: [FIX] },
      { text: 'ASMは四肢骨格筋量、SPPBは短い身体機能のテスト、TUGは立って歩いて戻るテストです。' },
      { text: '「未満」は同じ値を含まず、「以下」「以上」は含みます。' },
    ],
    caution: '基準値と比べるための表です。この表だけで個別の診断や治療を決めるものではありません。',
    links: [{ href: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC6322506/', label: '原著を開く（Age and Ageing、英語）' }, { href: 'https://doi.org/10.1093/ageing/afz046', label: '訂正を開く（Age and Ageing、英語）' }],
    cases: {
      intro: '説明用の架空の例で、個人の診断には使えません。',
      examples: [
        {
          topic: '訂正前の表で読んでいる', input: '女性、低筋力あり、ASM/身長² 5.7 kg/m²',
          rows: [{ label: '訂正後', value: `${V.index.female} kg/m²未満`, state: '非該当' }, { label: '訂正前の誤り', value: `${V.index.before} kg/m²未満`, state: '該当' }],
          result: 'この値では、診断は確定しません', note: '訂正前に作られた資料や計算表では、訂正後の値かを確かめます。', citations: [T3, FIX],
        },
        {
          topic: '握力がちょうど27 kg', input: '70歳の男性、握力 27 kg',
          rows: [{ label: 'EWGSOP2', value: `${V.grip.male} kg未満`, state: '非該当' }, { label: 'AWGS 2025', value: `${grip.male} ${grip.unit}未満`, state: '該当' }],
          result: '基準によって、低筋力かどうかが変わります', note: '結果には、使った基準の名前と版を書きます。', citations: [T3, ...grip.citations],
        },
        {
          topic: '筋量をまだ測っていない', input: '女性、握力 14 kg、筋量は未測定',
          rows: [{ label: '筋力', value: `14 kg（${V.grip.female} kg未満）`, state: '該当' }, { label: '筋量・筋質', value: '未測定', state: '未評価' }],
          result: '「サルコペニアの可能性が高い」までです', note: '未測定を「筋量は正常」と書きません。', citations: [e('Table 1・Table 3')],
        },
        {
          topic: '歩行速度だけが低い', input: '男性、握力 30 kg、歩行速度 0.8 m/s',
          rows: [{ label: '筋力', value: `30 kg（${V.grip.male} kg未満）`, state: '非該当' }, { label: '歩行速度', value: `0.8 m/s（${V.gait} m/s以下）`, state: '該当' }],
          result: '歩行速度だけでは、重症サルコペニアとしません', note: '重症は、低筋力、筋量または筋質の低下、身体機能の低下の3つがそろったときです。', citations: [e('Table 1・Table 3')],
        },
      ],
    },
    aboutTitle: 'EWGSOP2とは',
    sections: [{
      id: 'limits', title: '使うときの落とし穴と限界',
      blocks: [
        { label: '対象の集団', lines: [{ text: '欧州の集団を中心にした勧告です。体格の影響を受ける握力や歩行速度では、使えるなら地域の基準を用いるよう勧めています。アジアにはAWGS 2025があります。', citations: [e('Defining cut-off points for sarcopenia tests'), { source_id: 'AWGS25', locator: '抄録' }] }] },
        { label: '筋量の測定', lines: [{ text: 'DXAの結果は、機器のメーカーによって一致しないことがあります。体の水分量の影響も受けます。機器と補正の方法を記録します。', citations: [e('Muscle quantity・DXA')] }] },
        { label: 'SARC-F', lines: [{ text: 'SARC-Fは低筋力を予測する感度が低〜中等度で、主に重い例を見つけます。陰性でも、疑う症状があれば筋力を測ります。', citations: [e('SARC-Fの節・Find-Assess-Confirm-Severity')] }] },
        { label: '急性と慢性', lines: [{ text: '続いた期間が6か月未満なら急性、6か月以上なら慢性と分けます。急な病気の後の測定では、いつの状態かを書きます。', citations: [e('Acute and chronic sarcopenia')] }] },
      ],
    }],
    headingIds: { '疑いから重症度まで': 'steps', '2010年版からの変更': 'changes' },
    toc: [{ href: '#edge-cases', label: '判定で迷うところ' }, { href: '#steps', label: '診断の進め方' }, { href: '#changes', label: '2010年版からの変更' }, { href: '#limits', label: '落とし穴と限界' }, { href: '#sources', label: '出典' }],
    next: ['sarcopenia-awgs-2025', 'sarcopenia', 'sarcopenia-grip', 'sarcopenia-dxa', 'sarcopenia-body-performance'],
    sources: [{
      source_id: 'EWGSOP2', citation: 'Cruz-Jentoft AJ, Bahat G, Bauer J, Boirie Y, Bruyère O, Cederholm T, et al. Sarcopenia: revised European consensus on definition and diagnosis. Age Ageing. 2019;48(1):16–31.',
      url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC6322506/', checked_scope: '本文と表', doi: '10.1093/ageing/afy169', pmid: '30312372', fulltext_locator_url: null,
    }, {
      source_id: 'EWGSOP2FIX', citation: 'Cruz-Jentoft AJ, et al. Sarcopenia: revised European consensus on definition and diagnosis（訂正）. Age Ageing. 2019.',
      url: 'https://doi.org/10.1093/ageing/afz046', checked_scope: '訂正文の全文', doi: '10.1093/ageing/afz046', pmid: null, fulltext_locator_url: null,
    }],
  };
}
