import type { ConceptCitation } from '../../../pipeline/concept/content';
import type { GuideInput, ReferenceGuide } from '../reference-guide';

// Fried らの原法。体重減少の条件と、握力（女性、BMI 23以下）の値は、運営者が原著の付録（p. M156）で照合した。
// ほかの測り方と値は、原法を表で引用した論文（FRIEDCHS）で確かめた。原著の本文は、ここからは抄録だけを読んだ。
// 質問票（CES-D、Minnesota）の文は載せない。J-CHS 2020 の値は、公開済みの判定の流れから取る。
const ABS = (locator: string): ConceptCitation => ({ source_id: 'FRIED', locator });
const APPENDIX = ABS('付録（Appendix）p. M156');
const T1: ConceptCitation = { source_id: 'FRIEDCHS', locator: 'Table 1・CHSの原法の列' };

/** 4.57 m（15フィート）を歩く時間から速度を出す（例の説明用）。 */
export const walkSpeed = (seconds: number) => 4.57 / seconds;

export function friedGuide({ find }: GuideInput): ReferenceGuide {
  const flow = find('frailty-j-chs-2020')?.article.flow;
  const jchs = (label: string, must: string) => {
    const l = flow?.items.find((i) => i.label === label)?.lines[0];
    if (!l?.text.includes(must)) throw new Error(`J-CHS 2020 の判定の流れと合いません：${label}`);
    return l;
  };
  const J = {
    weight: jchs('体重減少', '2 kg以上'), grip: jchs('筋力', '女性18 kg未満'), tired: jchs('疲労感', '2週間'),
    gait: jchs('歩行速度', '1.0 m/s未満'), activity: jchs('身体活動', 'どちらも週に1回未満'),
  };
  if (!(walkSpeed(5) < 1 && walkSpeed(5) > 0.9)) throw new Error('歩行の例が説明と違います');
  const both = (label: string, text: string, j: (typeof J)[keyof typeof J], citations = [T1]) => ({ label, cells: [[{ text, citations }], [{ text: j.text, citations: j.citations }]] });
  return {
    title: 'Friedのフレイル基準（表現型）5項目とJ-CHS 2020の違いの早見表',
    description: 'Friedらのフレイル表現型（CHS基準）の5項目と区分を早見表で引けます。体重減少・疲労感・握力・歩行・身体活動の原法の測り方を、日本版のJ-CHS 2020と並べ、修正版の読み方と記録のしかたも示します。',
    conclusion: { text: 'Friedらの原法では、5項目のうち3項目以上をフレイル、1〜2項目を中間の状態とします。', citations: [ABS('抄録 Results')] },
    jumps: [{ href: '#quick-bands', label: '区分' }, { href: '#quick-items', label: 'J-CHSとの違い' }],
    tables: [
      {
        id: 'quick-bands', caption: '該当数と区分（原法）', columns: ['該当数', '区分'], rows: [
          { label: '3〜5項目', cells: [[{ text: '**フレイル**', citations: [ABS('抄録 Results')] }]] },
          { label: '1〜2項目', cells: [[{ text: '中間の状態（プレフレイル）', citations: [ABS('抄録 Results')] }]] },
          { label: '0項目', cells: [[{ text: 'どの項目にも当たらない', citations: [ABS('抄録 Results')] }]] },
        ],
      },
      {
        id: 'quick-items', caption: '原法と日本版（J-CHS 2020）', columns: ['項目', 'Friedらの原法', 'J-CHS 2020'], rows: [
          both('体重減少', '初回は、過去1年の意図しない減少が10ポンド（約4.5 kg）超。追跡時は、前年の実測体重から意図せず5%以上減少', J.weight, [APPENDIX]),
          both('握力', '男性29〜32 kg以下、女性17〜21 kg以下（BMIの区分で値が変わる）', J.grip, [APPENDIX, T1]),
          both('疲労感', 'この1週間の疲れや、やる気の出にくさを、うつの質問票（CES-D）の2問でみる', J.tired),
          both('歩行', '15フィート（4.57 m）に6秒または7秒以上（性別と身長で変わる）', J.gait),
          both('身体活動', '1週間の消費量が、男性383 kcal未満、女性270 kcal未満（余暇活動の質問票）', J.activity),
        ],
      },
    ],
    notes: [
      { text: '原法の握力、歩行、身体活動は、もとの研究の集団で下から約20%に当たる値です。', citations: [T1] },
      { text: '原法は米国の集団の値です。日本の高齢者には、J-CHS 2020があります。', citations: [{ source_id: 'FRIEDCHS', locator: 'Introduction' }, { source_id: 'KCL', locator: '日本版CHS基準' }] },
    ],
    caution: '論文を読み比べるための表です。この表だけで個別の診断や治療を決めるものではありません。',
    links: [{ href: 'https://pubmed.ncbi.nlm.nih.gov/11253156/', label: '原著の書誌と抄録を開く（PubMed、英語）' }],
    cases: {
      title: '原法とJ-CHSで結果が変わる例',
      intro: '説明用の架空の例です。どちらの基準を使ったかで、同じ測定でも該当が変わります。',
      examples: [
        {
          topic: '握力', input: '女性、BMI 22 kg/m²、握力 17.5 kg',
          rows: [{ label: 'Friedらの原法', value: 'このBMIの区分では17 kg以下', state: '非該当' }, { label: 'J-CHS 2020', value: '18 kg未満', state: '該当' }],
          result: 'J-CHS 2020だけに当たります', note: '原法は、BMIが高いほど握力の区切りも高くなります。', citations: [APPENDIX, ...J.grip.citations],
        },
        {
          topic: '歩行', input: '男性、身長170 cm、4.57 mを5秒で歩く',
          rows: [{ label: 'Friedらの原法', value: '身長173 cm以下では7秒以上', state: '非該当' }, { label: 'J-CHS 2020', value: `約${walkSpeed(5).toFixed(2)} m/s（1.0 m/s未満）`, state: '該当' }],
          result: 'J-CHS 2020だけに当たります', note: '原法は時間、J-CHSは速度で書かれています。距離も一緒に残します。', citations: [T1, ...J.gait.citations],
        },
        {
          topic: '体重減少', input: '6か月で3 kg減った。それより前の体重は分からない',
          rows: [{ label: 'Friedらの原法', value: '初回は、1年間で約4.5 kgを超える減少', state: '確かめられない' }, { label: 'J-CHS 2020', value: '6か月で2 kg以上', state: '該当' }],
          result: '原法では、1年前の体重が必要です', note: '期間が違うので、量だけを置き換えません。どちらも、意図しない減少かを確かめます。', citations: [APPENDIX, ...J.weight.citations],
        },
      ],
    },
    aboutTitle: 'Friedの表現型とは',
    sections: [{
      id: 'limits', title: '論文を読むときの落とし穴',
      blocks: [
        { label: '修正版', lines: [{ text: '「Fried基準」と書かれていても、測り方や値を変えた研究があります。握力と歩行を本人の申告に置き換えた研究では、原法でフレイルとされた女性の39.2%、男性の57.1%がプレフレイルに分類されました。', citations: [{ source_id: 'FRIEDSELF', locator: 'Results・Table 4' }] }] },
        { label: '握力の細かい値', lines: [{ text: '原法の握力の値は、引用する論文で少し違うことがあります。研究に使うときは、原著の付録で確かめてください。', citations: [APPENDIX, T1, { source_id: 'FRIEDSELF', locator: 'Table 1' }] }] },
        { label: '障害や病気との区別', lines: [{ text: '原著は、フレイルを、併存する病気や障害と同じものとはしていません。ADLの低下だけで、フレイルに当たるとは決めません。', citations: [ABS('抄録 Conclusions')] }] },
        { label: '記録に残すこと', lines: [{ text: '使った版、項目ごとの測定値と方法、該当した項目、測れなかった項目を残します。' }] },
      ],
    }],
    headingIds: {},
    toc: [{ href: '#edge-cases', label: '結果が変わる例' }, { href: '#fried-flow', label: '判定の流れ' }, { href: '#limits', label: '読むときの落とし穴' }, { href: '#sources', label: '出典' }],
    next: ['frailty-j-chs-2020', 'kihon-checklist', 'clinical-frailty-scale', 'frailty-and-disability', 'frailty-assessment-choice'],
    sources: [{
      // 初版と同じ論文。付録の照合を加えたので、確認範囲だけを改める（初版の一覧は変えない）
      source_id: 'FRIED', citation: 'Fried LP, Tangen CM, Walston J, Newman AB, Hirsch C, Gottdiener J, et al. Frailty in older adults: evidence for a phenotype. J Gerontol A Biol Sci Med Sci. 2001;56(3):M146–M156.',
      url: 'https://pubmed.ncbi.nlm.nih.gov/11253156/', checked_scope: '抄録。付録 p. M156 は運営者が原著で照合（体重減少の条件、女性・BMI 23以下の握力）', doi: '10.1093/gerona/56.3.m146', pmid: '11253156', fulltext_locator_url: null,
    }, {
      source_id: 'FRIEDCHS', citation: 'Madela EIY, Gregson CL, Paruk F, Burton AJ, Patel R, Wilson H, et al. Defining frailty using a modified Fried’s Frailty Phenotype in a Southern African context. PLoS One. 2026;21(2):e0340723.',
      url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC12872031/', checked_scope: '本文 Table 1（原法の測り方と値を引用した表）', doi: '10.1371/journal.pone.0340723', pmid: '41637395', fulltext_locator_url: null,
    }, {
      source_id: 'FRIEDSELF', citation: 'Bandeen-Roche K, Tian J, Buta B, Walston J, Xue QL. Substitution of self-reported measures for objectively assessed grip strength and slow walk in the Physical Frailty Phenotype: ramifications for validity. BMC Geriatr. 2023;23(1):451.',
      url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10362666/', checked_scope: '本文', doi: '10.1186/s12877-023-04105-8', pmid: '37481528', fulltext_locator_url: null,
    }],
  };
}
