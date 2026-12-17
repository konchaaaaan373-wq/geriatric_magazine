// 計算ツールの判定（ブラウザでも動く純粋な関数。基準の値は持たない：区分は公開済みの基準ページのデータから受け取る）。
// 未評価は非該当として数えない。未評価が残っていて区分が一つに決まらないときは、判定を保留して候補を返す。

export type Answer = 'met' | 'not-met' | 'unassessed';
/** 該当数の区分（min〜max 項目）。 */
export interface Band { label: string; min: number; max: number }
export interface Assessment {
  met: number; notMet: number; unassessed: number;
  /** 未評価がすべて非該当・すべて該当だったときの該当数。 */
  min: number; max: number;
  /** 区分が一つに決まるときだけ（未評価が残っていても、どちらに転んでも同じ区分なら決まる）。 */
  band: Band | null;
  /** あり得る区分（決まるときは1つ）。 */
  candidates: Band[];
}

/**
 * 区分の文（「0項目」「1〜2項目」）を数に直す。読めない書き方や、0〜項目数をちょうど覆わない区分は誤りにする
 * （推測で補わない。基準ページの書き方が変わったら、ここで止めて人が確かめる）。
 */
export function parseBands(results: { label: string; text: string }[], itemCount: number): Band[] {
  const bands = results.map(({ label, text }) => {
    const m = /^(\d+)(?:〜(\d+))?項目$/.exec(text);
    if (!m) throw new Error(`区分の書き方を読めません：${label}「${text}」`);
    return { label, min: Number(m[1]), max: Number(m[2] ?? m[1]) };
  });
  const sorted = [...bands].sort((a, b) => a.min - b.min);
  let next = 0;
  for (const b of sorted) {
    if (b.min !== next || b.max < b.min) throw new Error(`区分が該当数 ${next} から続いていません：${b.label}`);
    next = b.max + 1;
  }
  if (next !== itemCount + 1) throw new Error(`区分が 0〜${itemCount} 項目をちょうど覆っていません`);
  return bands;
}

export function assess(bands: readonly Band[], answers: readonly Answer[]): Assessment {
  const met = answers.filter((a) => a === 'met').length;
  const notMet = answers.filter((a) => a === 'not-met').length;
  const unassessed = answers.length - met - notMet;
  const min = met;
  const max = met + unassessed;
  const candidates = bands.filter((b) => b.max >= min && b.min <= max);
  return { met, notMet, unassessed, min, max, band: candidates.length === 1 ? candidates[0]! : null, candidates };
}

/** 結果の一文（画面の読み上げと、転記用テキストの2行目）。 */
export function summaryLine(a: Assessment, total: number): string {
  if (a.unassessed === total) return 'まだ選ばれていません';
  const count = `該当 ${a.met} / ${total} 項目`;
  if (a.unassessed === 0) return `${count}：${a.band!.label}`;
  const pending = `未評価 ${a.unassessed} 項目`;
  return a.band
    ? `${count}（${pending}）：${a.band.label}`
    : `${count}（${pending}）：判定保留（${a.candidates.map((b) => b.label).join('または')}）`;
}

/** カルテなどへ写すための文。入力した内容だけを並べる（保存・送信はしない）。 */
export function transcript(input: { title: string; labels: readonly string[]; answers: readonly Answer[]; bands: readonly Band[]; footer: readonly string[] }): string {
  const a = assess(input.bands, input.answers);
  const names = (kind: Answer) => input.labels.filter((_, i) => input.answers[i] === kind).join('、') || 'なし';
  return [
    input.title,
    summaryLine(a, input.labels.length),
    `該当：${names('met')}`,
    `非該当：${names('not-met')}`,
    `未評価：${names('unassessed')}`,
    ...input.footer,
  ].join('\n');
}
