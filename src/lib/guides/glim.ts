import type { ConceptCitation } from '../../../pipeline/concept/content';
import type { GuideInput, ReferenceGuide } from '../reference-guide';

// GLIM 2019（原著）と、2025年の5年更新（本文）を読んで確かめた値だけを書く。値はこの V に1回だけ書き、表・例・説明で共有する。
const c19 = (locator: string): ConceptCitation => ({ source_id: 'GLIM', locator });
const c25 = (locator: string): ConceptCitation => ({ source_id: 'GLIM25', locator });
const V = {
  months: 6, loss: 5, lossLong: 10, severe: 10, severeLong: 20, age: 70,
  bmiAsia: ['18.5', '20'], bmi: ['20', '22'], bmiSevere: ['18.5', '20'],
  intake: 50, intakeWeeks: 1, reducedWeeks: 2, calf: ['33', '32'],
} as const;
const within = `${V.months}か月以内に`;
const beyond = `${V.months}か月を超える期間で`;
const under = ([young, old]: readonly [string, string]) => `${V.age}歳未満 **${young}未満**、${V.age}歳以上 **${old}未満**`;

/** 体重減少の割合（%）。例の計算に使う。 */
export const lossPercent = (before: number, now: number) => ((before - now) / before) * 100;

export function glimGuide(_: GuideInput): ReferenceGuide {
  const edge = lossPercent(60, 57);
  const mild = lossPercent(57, 53);
  if (edge > V.loss || !(mild > V.loss && mild <= V.severe)) throw new Error('GLIM の例が説明と違います');
  const T3 = [c19('Table 3'), c25('Table 5')];
  const T4 = [c19('Table 4'), c25('Table 4')];
  return {
    title: 'GLIM基準の早見表 低栄養の診断と重症度（2019年版・2025年更新）',
    description: 'GLIM基準の表現型（体重減少・低BMI・筋肉量減少）と病因（摂取・吸収の低下、炎症）の条件、アジアのBMI、重症度の区分を早見表で引けます。2025年の更新で変わった点も示します。',
    conclusion: { text: 'スクリーニングで栄養リスクがある人のうち、表現型と病因を1つ以上ずつ満たす場合に低栄養と診断します。重症度は表現型で決めます。', citations: [c19('Table 3・Severity grading of malnutrition'), c25('Figure 1')] },
    jumps: [{ href: '#quick-phenotype', label: '表現型' }, { href: '#quick-etiology', label: '病因' }, { href: '#quick-severity', label: '重症度' }],
    tables: [
      {
        id: 'quick-phenotype', caption: '表現型（1つ以上）', columns: ['項目', '該当する条件'], rows: [
          { label: '体重減少', cells: [[{ text: `${within}**${V.loss}%超**、または${beyond}**${V.lossLong}%超**（意図しない減少）`, citations: [c19('Table 3'), c25('Nonvolitional weight loss・Table 5')] }]] },
          { label: '低BMI（アジア）', cells: [[{ text: under(V.bmiAsia), citations: T3 }]] },
          { label: '低BMI（アジア以外）', cells: [[{ text: under(V.bmi), citations: T3 }]] },
          { label: '筋肉量減少', cells: [[{ text: 'DXA、BIAなど妥当性のある方法で測る。使えないときは身体診察や、下腿・上腕の周囲長', citations: [c19('Table 3 注a'), c25('Table 5 注b')] }]] },
        ],
      },
      {
        id: 'quick-etiology', caption: '病因（1つ以上）', columns: ['項目', '該当する条件'], rows: [
          { label: '摂取・吸収の低下', cells: [[
            { text: `必要エネルギー量の**${V.intake}%以下**が**${V.intakeWeeks}週間を超えて**続く`, citations: T3 },
            { text: `または、程度によらず食事量の低下が**${V.reducedWeeks}週間を超えて**続く` },
            { text: 'または、消化・吸収を妨げる慢性の消化管の病気がある' },
          ]] },
          { label: '炎症・疾患負荷', cells: [[{ text: '炎症を伴うことの多い急性の病気・けが、または慢性の病気がある', citations: [c19('Table 3 注d〜f'), c25('Table 3 Statement 1・Table 5')] }]] },
        ],
      },
      {
        id: 'quick-severity', caption: '重症度', columns: ['表現型', '中等度（ステージ1）', '重度（ステージ2）'], rows: [
          { label: `体重減少（${V.months}か月以内）`, cells: [[{ text: `**${V.loss}〜${V.severe}%**`, citations: T4 }], [{ text: `**${V.severe}%超**` }]] },
          { label: `体重減少（${V.months}か月を超える期間）`, cells: [[{ text: `**${V.lossLong}〜${V.severeLong}%**` }], [{ text: `**${V.severeLong}%超**` }]] },
          { label: 'BMI（原著の値）', cells: [[{ text: under(V.bmi), citations: T4 }], [{ text: under(V.bmiSevere) }]] },
          { label: 'BMI（アジア）', cells: [[{ text: '合意された値なし', citations: [c19('Table 4 注b'), c25('Table 4 注b')] }], [{ text: '合意された値なし' }]] },
          { label: '筋肉量', cells: [[{ text: '2025年の更新では、段階を分けるデータなし', citations: [c25('Severity grading・Table 4')] }], [{ text: '同左' }]] },
        ],
      },
    ],
    notes: [
      { text: '「超」「未満」は同じ値を含まず、「以上」「以下」は含みます。BMIの単位は kg/m² です。' },
      { text: `重症度は、診断が成立した後に判定します。${V.months}か月以内の体重減少がちょうど${V.loss}%なら、体重減少による診断条件は満たしません。`, citations: [c19('Table 3・Table 4')] },
      { text: '重度の条件を1つでも満たせば重度です。', citations: [c19('Table 4')] },
      { text: '測れない項目があっても、表現型と病因を1つずつ満たせば診断できます。低栄養ではないと判断するには、5項目すべての評価が必要です。', citations: [c25('Introduction・Conclusions and perspectives 2')] },
    ],
    caution: '成人の低栄養を診断する基準の表です。この表だけで個別の診断や治療を決めるものではありません。',
    cases: {
      intro: '説明用の架空の例で、個人の診断には使えません。どの例も、スクリーニングで栄養リスクありとされた人です。',
      examples: [
        {
          topic: '体重減少が基準とちょうど同じ', input: '6か月で60 kgから57 kgに減った（意図しない減少）',
          rows: [{ label: '体重減少', value: `${edge.toFixed(1)}%（${V.loss}%超）`, state: '非該当' }],
          result: '体重減少には当たりません', note: '「超」なので同じ値は含みません。BMIと筋肉量も確かめます。', citations: T3,
        },
        {
          topic: 'BMIは低いが、病因が見当たらない', input: '72歳、アジアの基準、BMI 19.2。体重は変わらず、食事量の低下も炎症を伴う病気もない',
          rows: [{ label: '低BMI', value: `19.2（${V.bmiAsia[1]}未満）`, state: '該当' }, { label: '病因の2項目', value: 'どちらもなし', state: '非該当' }],
          result: 'GLIMの診断条件を満たしません', note: '表現型だけでは診断しません。', citations: T3,
        },
        {
          topic: '測れない項目があるが、診断できる', input: '6か月で57 kgから53 kgに減った。食事量の低下が3週間続く。筋肉量は測っていない',
          rows: [{ label: '体重減少', value: `${mild.toFixed(1)}%（${V.loss}%超）`, state: '該当' }, { label: '摂取の低下', value: '3週間（2週間超）', state: '該当' }, { label: '筋肉量', value: '測定なし', state: '未評価' }],
          result: '低栄養と診断できます', note: '体重減少でみた重症度は中等度です。ほかの表現型が重度に当たれば、重度になります。', citations: [c25('Introduction'), c19('Table 4')],
        },
        {
          topic: '測れない項目があり、除外できない', input: '78歳、アジアの基準、BMI 21.5。食事量の低下が3週間続く。以前の体重が分からず、筋肉量も測っていない',
          rows: [{ label: '低BMI', value: `21.5（${V.bmiAsia[1]}未満）`, state: '非該当' }, { label: '摂取の低下', value: '3週間（2週間超）', state: '該当' }, { label: '体重減少・筋肉量', value: '情報なし', state: '未評価' }],
          result: '低栄養ではないとは言えません', note: '以前の体重を記録や家族から確かめ、筋肉量も評価します。', citations: [c25('Introduction・Nonvolitional weight loss・Low BMI')],
        },
      ],
    },
    aboutTitle: 'GLIM基準とは',
    sections: [
      {
        id: 'update-2025', title: '2019年版と2025年更新の違い',
        blocks: [
          { label: '変わらないこと', lines: [{ text: 'スクリーニングの後に診断する2段階の手順と、体重減少、低BMI、摂取・吸収の低下の条件は変わっていません。', citations: [c25('Figure 1・Table 5・Conclusions and perspectives 4')] }] },
          { label: '筋肉量', lines: [
            { text: '2019年版は、筋肉量を評価しにくいときの補助として握力を挙げていました。2025年の更新では、筋力は診断の項目に含まれず、筋肉量の代わりに使わないとしています。', citations: [c19('Reduced muscle mass'), c25('Low muscle mass')] },
            { text: `機器がないときは下腿周囲長も使えます。例として男性${V.calf[0]} cm未満、女性${V.calf[1]} cm未満が示されていますが、見直しの途中です。`, citations: [c25('Table 2・注e')] },
          ] },
          { label: '炎症', lines: [{ text: '診断名や症状などから臨床的に判断し、検査での確認は必須ではありません。はっきりしないときはCRPを使います。軽く一過性の炎症は、この項目に当たりません。', citations: [c25('Table 3 Statement 1・5・7、Table 5 注f')] }] },
          { label: '重症度', lines: [{ text: '2019年版は筋肉量の減少も「軽度〜中等度」と「高度」に分けていました。2025年の更新は、段階を分けるデータがまだないとしています。', citations: [c19('Table 4'), c25('Severity grading・Table 4')] }] },
        ],
      },
      {
        id: 'severity-japan', title: '日本で重症度をみるとき',
        blocks: [
          { label: 'BMIの値', lines: [
            { text: `診断に使うアジアのBMIは示されていますが、重症度を分けるアジアの値は決まっていません。原著の重度の値（${under(V.bmiSevere).replaceAll('**', '')}）は、アジアの診断の値と同じ数字なので、取り違えに注意します。`, citations: T4 },
            { text: '日本栄養治療学会のQ&Aでも、アジア人の重度の値が示されているのは体重減少だけです。低BMIの17.0と17.8は一つの施設の例で、共通の基準ではありません。', citations: [{ source_id: 'JSPENQA', locator: '重症度判定に関するQ&A' }] },
            { text: '施設で決めた値を使うときは、その値と根拠を記録に残します。' },
          ] },
        ],
      },
      {
        id: 'limits', title: '使うときの限界',
        blocks: [
          { label: '体液がたまっているとき', lines: [{ text: '心不全、腎不全、肝不全などで体液がたまっていると、BMIと体重減少を当てはめにくくなります。以前の体重は、本人や家族、診療記録から確かめます。', citations: [c25('Low BMI')] }] },
          { label: '血清アルブミン', lines: [{ text: 'GLIMは、低アルブミン血症を低栄養の指標に使わないよう勧めています。', citations: [c25('Introduction')] }], link: { href: '/articles/albumin-and-nutrition/', label: '血清アルブミン値を栄養評価でどう読むか' } },
          { label: 'スクリーニングの方法', lines: [{ text: '選んだスクリーニングの方法によって、低栄養と診断される人の割合が変わります。記録には方法の名前も残します。', citations: [c25('Conclusions and perspectives 3')] }] },
        ],
      },
    ],
    headingIds: {},
    toc: [{ href: '#edge-cases', label: '判定で迷うところ' }, { href: '#glim-flow', label: '診断の流れ' }, { href: '#update-2025', label: '2025年の更新' }, { href: '#severity-japan', label: '日本での重症度' }, { href: '#limits', label: '限界' }, { href: '#sources', label: '出典' }],
    next: ['nutrition-screening-vs-diagnosis', 'low-bmi-and-malnutrition', 'involuntary-weight-loss', 'low-intake-or-assimilation', 'mna-sf-scope'],
    sources: [{
      source_id: 'GLIM25', citation: 'Jensen GL, Cederholm T, et al. GLIM consensus approach to diagnosis of malnutrition: A 5-year update. JPEN J Parenter Enteral Nutr. 2025;49(4):414–427.',
      url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC12053077/', checked_scope: '本文と表1〜5', doi: '10.1002/jpen.2756', pmid: '40223699', fulltext_locator_url: null,
    }, {
      source_id: 'JSPENQA', citation: '日本栄養治療学会. GLIM基準 重症度判定に関するQ&A.',
      url: 'https://www.jspen.or.jp/glim/glim_severityqa', checked_scope: '運営者が確認した要旨', doi: null, pmid: null, fulltext_locator_url: null,
    }],
  };
}
