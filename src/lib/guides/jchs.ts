import type { GuideInput, ReferenceGuide } from '../reference-guide';
import { assess, summaryLine, type Answer } from '../tool-assess';
import { guideParagraphs } from '../threshold-guide';

const SHEET = [{ source_id: 'JCHS', locator: 'p.1 表・判定基準' }];
/** 条件の文の中の、値と向き（「28 kg未満」「2 kg以上」）を強調する。値は公開済みの判定の流れのまま。 */
const mark = (text: string) => text.replace(/[\d.]+ ?(?:kg|m\/s)(?:未満|以上)/g, '**$&**');

/** J-CHS 2020：5項目と区分は、計算ツールと同じ公開済みの「判定の流れ」から作る。 */
export function jchsGuide({ page, rule, find }: GuideInput): ReferenceGuide {
  const { flow } = page.article;
  if (!flow || rule?.kind !== 'count') throw new Error('J-CHS 2020 の判定の流れ、または計算ツールの決まりがありません');
  const line = (label: string) => flow.items.find((i) => i.label === label)?.lines[0]?.text ?? '';
  for (const [label, text] of [['体重減少', '2 kg以上'], ['筋力', '男性28 kg未満'], ['歩行速度', '1.0 m/s未満'], ['身体活動', 'どちらも週に1回未満']] as const) {
    if (!line(label).includes(text)) throw new Error(`例の説明が、判定の流れと合いません：${label}`);
  }
  const run = (answers: Answer[], label: string | null) => {
    const a = assess(rule.bands, answers);
    if ((a.band?.label ?? null) !== label) throw new Error('判定の例が説明と違います');
    return summaryLine(a, answers.length);
  };
  const STATE = { met: '該当', 'not-met': '非該当', unassessed: '未評価' } as const;
  const rows = (answers: Answer[]) => (['met', 'not-met', 'unassessed'] as const)
    .map((k) => ({ label: STATE[k], value: rule.items.filter((_, i) => answers[i] === k).map((i) => i.label).join('、') || 'なし', state: '' }));
  const open: Answer[] = ['met', 'not-met', 'met', 'unassessed', 'not-met'];
  const settled: Answer[] = ['met', 'met', 'met', 'unassessed', 'not-met'];
  const borrowed = (label: string, slug: string, paragraphs: [number, string][]) => {
    const b = guideParagraphs({ slug, paragraphs }, find);
    return { label, lines: b.paragraphs, link: { href: b.page.path, label: b.page.article.title } };
  };
  return {
    title: 'フレイルの判定基準 J-CHS 2020 5項目と区分の早見表',
    description: '改訂日本版CHS基準（J-CHS 2020）の5項目（体重減少・筋力・疲労感・歩行速度・身体活動）の条件と、該当数による区分を早見表で引けます。測り方と、測れない項目があるときの考え方も示します。',
    conclusion: { text: '5項目のうち3項目以上に該当すればフレイル、1〜2項目ならプレフレイルです。', citations: SHEET },
    anchor: 'assessment-flow',
    jumps: [{ href: '#quick-items', label: `${flow.items.length}項目` }, { href: '#quick-bands', label: '区分' }],
    tables: [
      { id: 'quick-items', caption: `${flow.items.length}項目の条件`, columns: ['項目', '該当する条件'], rows: flow.items.map((i) => ({ label: i.label, cells: [i.lines.map((l) => ({ text: mark(l.text), citations: l.citations }))] })) },
      { id: 'quick-bands', caption: '該当数と区分', columns: ['該当数', '区分'], rows: flow.results.map((r) => ({ label: r.line.text, cells: [[{ text: r.label, citations: r.line.citations }]] })) },
    ],
    notes: [
      { text: '「未満」は同じ値を含まず、「以上」は含みます。' },
      { text: '身体活動は「軽い運動・体操」と「定期的な運動・スポーツ」の2問です。両方に「週に1回もしていない」と答えたときに該当します。', citations: [{ source_id: 'JCHS', locator: 'p.1 表・身体活動' }] },
    ],
    caution: '身体的フレイルを評価するための表です。この表だけで個別の診断や治療を決めるものではありません。',
    cases: {
      intro: '説明用の架空の例で、個人の診断には使えません。測れない項目の扱いは配布資料に書かれていないため、このサイトの計算ツールでの扱いを示します。',
      examples: [
        {
          topic: '条件の値とちょうど同じ', input: '男性、握力 28 kg、通常歩行速度 1.0 m/s、過去6か月の意図しない減少 2 kg',
          rows: [{ label: '筋力', value: '28 kg（28 kg未満）', state: '非該当' }, { label: '歩行速度', value: '1.0 m/s（1.0 m/s未満）', state: '非該当' }, { label: '体重減少', value: '2 kg（2 kg以上）', state: '該当' }],
          result: '該当するのは体重減少だけです', note: '握力と歩行速度は「未満」、体重減少は「以上」です。', citations: SHEET,
        },
        {
          topic: '運動の2問で答えが違う', input: '軽い運動・体操は週2回、定期的な運動・スポーツはしていない',
          rows: [{ label: '身体活動', value: '片方だけ「週に1回もしていない」', state: '非該当' }],
          result: '身体活動には当たりません', note: '2問とも「週に1回もしていない」ときに該当します。', citations: [{ source_id: 'JCHS', locator: 'p.1 表・身体活動' }],
        },
        {
          topic: '測れない項目があり、区分が決まらない', input: '歩行速度を測っていない', rows: rows(open), result: run(open, null),
          note: '歩行速度の結果で区分が変わります。未評価は非該当に数えません。',
        },
        {
          topic: '測れない項目があっても、区分が決まる', input: '歩行速度を測っていない', rows: rows(settled), result: run(settled, 'フレイル'),
          note: 'すでに3項目に該当しています。未評価の項目名も記録に残します。',
        },
      ],
    },
    aboutTitle: 'J-CHS 2020とは',
    sections: [{
      id: 'limits', title: '使うときの限界',
      blocks: [
        borrowed('身体面のほか', 'frailty', [[1, '日本老年医学会の2014年声明は']]),
        borrowed('経過を比べるとき', 'prefrailty-over-time', [[2, 'たとえば前回は身体活動']]),
      ],
    }],
    headingIds: { '測定と聞き取り': 'interview', '握力の測り方': 'grip', '通常歩行速度の測り方': 'gait', '2020年改訂の主な変更点': 'changes', '対象と原典': 'scope' },
    toc: [{ href: '#edge-cases', label: '判定で迷うところ' }, { href: '#grip', label: '握力の測り方' }, { href: '#gait', label: '歩行速度の測り方' }, { href: '#changes', label: '2020年の変更点' }, { href: '#limits', label: '限界' }, { href: '#sources', label: '出典' }],
    next: ['fried-phenotype', 'clinical-frailty-scale', 'kihon-checklist', 'frailty-assessment-choice'],
    sources: [],
  };
}
