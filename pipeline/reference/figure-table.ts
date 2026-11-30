/**
 * 診断基準表・比較表の共通モデル（ADR-0013）。
 *
 * 同じ基準行（concept 資産の版の criteria。public は人の照合・承認を経たものだけ）から
 *   - HTML の表（src/components/FigureTableView.astro）
 *   - SVG の図（pipeline/reference/svg.ts）
 * の両方を作る。どちらもこのモデルだけを描くため、不等号・値・単位・脚注が食い違わない。
 *
 * 値を推測で補わない。欠けた不等号・値・単位は「未確認」と書く（criterionText）。
 * 比較表は、基準ページごとの行を「構成要素・性別・測定法・補正」で揃えるだけで、値の換算や同等性の判断はしない。
 */
import type { ReferenceCriterion, ReferenceRole } from './types.ts';
import { ROLE_LABEL, SEX_LABEL, criterionText } from '../concept/content.ts';
import type { CriteriaSet } from './catalog.ts';

export type CellState = 'same' | 'changed' | 'added' | 'removed' | 'unavailable' | 'none';

export interface TableCell {
  lines: string[];
  /** 境界（不等号・値・単位）のように強調する最初の行 */
  emphasis?: boolean;
  /** 出典（concept_sources の source_key）と原典中の位置 */
  sourceKey?: string;
  locator?: string;
  /** 比較表で、この列（新しい版）が右の列（同じ系列の一つ前の版）からどう変わったか。系列が違う列どうしでは付けない */
  state?: CellState;
}
export interface TableRow { id: string; header: TableCell; cells: TableCell[] }
export interface TableGroup { id: string; label: string; rows: TableRow[] }
export interface FigureMeta {
  /** 基準・版（例：AWGS 2025） */
  edition: string;
  /** 基準年（例：2025） */
  year: string;
  /** 適用対象（基準行の対象集団・年齢の要約。原典の記載をそのまま並べる） */
  population: string;
  /** 測定条件（測定法・補正の要約） */
  conditions: string;
  /** 図表の版（ページの版番号）と更新日 */
  version: string;
  updated: string;
  /** 作成主体と再構成の明示 */
  credit: string;
  /** 恒久URL（ページ） */
  url: string;
}
export interface FigureTable {
  id: string;
  kind: 'criteria' | 'comparison';
  title: string;
  caption: string;
  rowHeader: string;
  columns: string[];
  groups: TableGroup[];
  /** 表の下に置く注（出典・基準年・適用対象・測定条件を含む） */
  notes: string[];
  sources: { key: string; label: string }[];
  meta: FigureMeta;
}

const ROLE_ORDER: ReferenceRole[] = ['definition', 'case_finding', 'diagnostic_component', 'severity', 'assessment', 'outcome'];
const uniq = <T,>(xs: T[]) => [...new Set(xs)];
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

function groupByRole<T extends { role: ReferenceRole }>(rows: T[]): { role: ReferenceRole; rows: T[] }[] {
  return ROLE_ORDER.map((role) => ({ role, rows: rows.filter((r) => r.role === role) })).filter((g) => g.rows.length > 0);
}

function summary(values: string[], max = 4): string {
  const u = uniq(values.map(squash).filter(Boolean));
  if (u.length === 0) return '原典の記載による';
  return u.length <= max ? u.join('／') : `${u.slice(0, max).join('／')} ほか`;
}

export interface CriteriaTableInput {
  pageId: string;
  title: string;
  set: Pick<CriteriaSet, 'label' | 'year'> | null;
  rows: ReferenceCriterion[];
  sourceLabel: (key: string) => string;
  version: string;
  updated: string;
  url: string;
}

/** 1つの基準セット（版）の基準表 */
export function criteriaFigure(input: CriteriaTableInput): FigureTable {
  // 1ページに複数の版の行がある場合（概要ページ・目録にない概念など）は、版ごとに分けて見出しに版名を出す。
  // 版名のない行を並べると、どの閾値がどの版のものか分からなくなるため
  const editions = uniq(input.rows.map((r) => r.edition));
  const mixed = editions.length > 1;
  const byEdition = mixed ? editions.map((ed) => ({ ed, rows: input.rows.filter((r) => r.edition === ed) })) : [{ ed: '', rows: input.rows }];
  const groups: TableGroup[] = byEdition.flatMap(({ ed, rows }) => groupByRole(rows).map((g) => ({
    id: mixed ? `${ed}|${g.role}` : g.role,
    label: mixed ? `${ed}・${ROLE_LABEL[g.role]}` : ROLE_LABEL[g.role],
    rows: g.rows.map((k) => ({
      id: k.id,
      header: { lines: [k.component] },
      cells: [
        { lines: [SEX_LABEL[k.sex], k.age, k.population].map(squash).filter(Boolean) },
        { lines: [criterionText(k)], emphasis: true },
        { lines: [k.method, k.normalization].map(squash).filter(Boolean) },
        { lines: [k.locator], sourceKey: k.source_id, locator: k.locator },
      ],
    })),
  })));
  const sourceKeys = uniq(input.rows.map((r) => r.source_id));
  const edition = input.set?.label ?? summary(input.rows.map((r) => r.edition), 2);
  const meta: FigureMeta = {
    edition,
    year: input.set ? String(input.set.year) : '原典の記載による',
    population: summary(input.rows.map((r) => `${r.population}（${r.age}）`), 3),
    conditions: summary(input.rows.map((r) => `${r.method}・${r.normalization}`), 4),
    version: input.version,
    updated: input.updated,
    credit: '老年医学マガジン編集部が原典の記載をもとに独自に再構成（原典の図表の転載ではありません）',
    url: input.url,
  };
  return {
    id: `${input.pageId}-criteria`,
    kind: 'criteria',
    title: `${edition}の基準`,
    caption: `${input.title}：構成要素・対象・境界値・測定条件`,
    rowHeader: '構成要素',
    columns: ['対象（性別・年齢・集団）', '境界', '測定法・補正', '原典の位置'],
    groups,
    notes: [
      `出典：${sourceKeys.map(input.sourceLabel).join('／') || '原典の記載による'}`,
      `基準年：${meta.year}`,
      `適用対象：${meta.population}`,
      `測定条件：${meta.conditions}`,
      '境界値は版・対象集団・性別・測定法・補正ごとに異なる。値だけを取り出して使わず、原典の該当箇所を確かめる。個人の診断・治療の判断に使うものではない。',
    ],
    sources: sourceKeys.map((key) => ({ key, label: input.sourceLabel(key) })),
    meta,
  };
}

// ------------------------------------------------------------------
// 比較表
// ------------------------------------------------------------------
export interface ComparisonColumnInput {
  set: Pick<CriteriaSet, 'key' | 'label' | 'year' | 'family'>;
  /** null：この版の基準ページは（このチャネルで）公開されていない */
  rows: ReferenceCriterion[] | null;
  /** 基準ページが、その版の構成要素をすべて掲載していると確かめられているか（criteria_coverage='complete'） */
  complete?: boolean;
}
export interface ComparisonInput {
  pageId: string;
  title: string;
  columns: ComparisonColumnInput[];
  sourceLabel: (key: string) => string;
  version: string;
  updated: string;
  url: string;
}

/** 揃えるための鍵。align_key があればそれを使う。なければ構成要素・性別・測定法・補正の表記がすべて同じ行だけを揃える */
export function alignKey(k: ReferenceCriterion): string {
  if (k.align_key) return `${k.role}|${k.align_key}|${k.sex}`;
  return [k.role, squash(k.component), k.sex, squash(k.method), squash(k.normalization)].join('|');
}

/** 比較表のセルの1項目。対象集団・年齢を必ず添える（集団ごとに異なる閾値を区別し、集団の変更も「変更」として検出する） */
const entryText = (k: ReferenceCriterion, withMethod = false) =>
  withMethod
    ? `${criterionText(k)}（${squash(k.population)}・${squash(k.age)}・${squash(k.method)}・${squash(k.normalization)}）`
    : `${criterionText(k)}（${squash(k.population)}・${squash(k.age)}）`;

/**
 * 比較表。列は catalog の compares の順（新しい版から古い版へ）。
 * 同じ系列の隣り合う列だけ、左（新しい版）のセルに、右（一つ前の版）からの違い（追加・変更・削除・変更なし）を付ける。
 */
export function comparisonFigure(input: ComparisonInput): FigureTable {
  const keyed = new Map<string, { role: ReferenceRole; header: ReferenceCriterion; mapped: boolean; byCol: (ReferenceCriterion[] | null)[] }>();
  input.columns.forEach((col, ci) => {
    for (const k of col.rows ?? []) {
      const key = alignKey(k);
      let e = keyed.get(key);
      if (!e) {
        e = { role: k.role, header: k, mapped: !!k.align_key, byCol: input.columns.map((c) => (c.rows === null ? null : [])) };
        keyed.set(key, e);
      }
      e.byCol[ci]!.push(k);
    }
  });
  const rows = [...keyed.entries()].map(([key, e]) => ({ key, ...e }));
  const groups: TableGroup[] = groupByRole(rows).map((g) => ({
    id: g.role,
    label: ROLE_LABEL[g.role],
    rows: g.rows.map((r) => {
      // 対応付けた行（align_key）で測定法・補正が版ごとに違うときは、見出しではなく各セルに書く
      const all = r.byCol.flatMap((ks) => ks ?? []);
      const varied = r.mapped && new Set(all.map((k) => `${squash(k.method)}|${squash(k.normalization)}`)).size > 1;
      const text = (k: ReferenceCriterion) => entryText(k, varied);
      const texts = r.byCol.map((ks) => (ks === null ? null : ks.map(text).sort().join('\n')));
      const cells: TableCell[] = r.byCol.map((ks, ci) => {
        if (ks === null) return { lines: ['この版は監修中のため表示していません'], state: 'unavailable' as const };
        const older = texts[ci + 1];
        const cur = texts[ci]!;
        const sameFamily = input.columns[ci + 1]?.set.family === input.columns[ci]!.set.family;
        const thisComplete = !!input.columns[ci]!.complete;
        const olderComplete = !!input.columns[ci + 1]?.complete;
        let state: CellState = 'none';
        if (sameFamily && older !== null && older !== undefined) {
          // 追加・削除は、人が版をまたいで対応付けた行（align_key）で、ないほうの版のページが全構成要素を掲載していると確かめられているときだけ。
          // 表記が一致しないだけの行や、ページに未掲載なだけの行を「削除」と言わない
          if (cur === '' && older !== '') state = r.mapped && thisComplete ? 'removed' : 'none';
          else if (cur !== '' && older === '') state = r.mapped && olderComplete ? 'added' : 'none';
          else if (cur !== '' && cur === older) state = 'same';
          else if (cur !== '') state = 'changed';
        }
        if (ks.length === 0) {
          const empty = !r.mapped ? 'この版に同じ表記の項目なし' : input.columns[ci]!.complete ? 'この版に該当する項目なし' : 'この版のページには未掲載';
          return { lines: [empty], state };
        }
        const first = ks[0]!;
        return { lines: ks.map(text), emphasis: true, sourceKey: first.source_id, locator: ks.map((k) => k.locator).join('／'), state };
      });
      const h = r.header;
      return {
        id: r.key,
        header: { lines: varied ? [h.component, SEX_LABEL[h.sex], '測定法・補正は版ごとに異なる'] : [h.component, `${SEX_LABEL[h.sex]}・${squash(h.method)}`, squash(h.normalization)].filter(Boolean) },
        cells,
      };
    }),
  }));
  const all = input.columns.flatMap((c) => c.rows ?? []);
  const sourceKeys = uniq(all.map((r) => r.source_id));
  const labels = input.columns.map((c) => c.set.label);
  const meta: FigureMeta = {
    edition: labels.join('・'),
    year: input.columns.map((c) => `${c.set.label}：${c.set.year}`).join('／'),
    population: summary(all.map((r) => r.population), 3),
    conditions: summary(all.map((r) => `${r.method}・${r.normalization}`), 4),
    version: input.version,
    updated: input.updated,
    credit: '老年医学マガジン編集部が各版の基準ページ（人が原典と照合した値）から自動で並べた比較表。値の換算・同等性の判断はしていません',
    url: input.url,
  };
  const unavailable = input.columns.filter((c) => c.rows === null).map((c) => c.set.label);
  const unmatched = rows.filter((r) => !r.mapped && r.byCol.filter((ks) => ks !== null && ks.length > 0).length < r.byCol.filter((ks) => ks !== null).length).length;
  return {
    id: `${input.pageId}-comparison`,
    kind: 'comparison',
    title: `${labels.join('・')}の比較`,
    caption: `${input.title}：版ごとの構成要素と境界値`,
    rowHeader: '構成要素（性別・測定法・補正）',
    columns: input.columns.map((c) => c.set.label),
    groups,
    notes: [
      `出典：${sourceKeys.map(input.sourceLabel).join('／') || '各版の基準ページの原典'}`,
      `基準年：${meta.year}`,
      `適用対象：${meta.population}`,
      `測定条件：${meta.conditions}`,
      '構成要素・性別・測定法・補正の表記が同じ行だけを横に並べている。表記が異なる行は別の行になる（同じものとみなして換算しない）。',
      '「追加」「変更」「削除」は、同じ系列の一つ前の版（右の列）からの表記の違いを、新しい版の列に示す。系列が異なる基準の間には付けない。臨床的な意味の違いは本文と原典で確かめる。',
      ...(input.columns.some((c) => c.rows !== null && !c.complete) ? [`${input.columns.filter((c) => c.rows !== null && !c.complete).map((c) => c.set.label).join('・')}の基準ページは、その版の構成要素をすべて掲載しているとは確かめられていない。「未掲載」は、その版にその項目がないという意味ではない。`] : []),
      ...(unmatched ? [`表記が版ごとに異なるため横に並ばない行が${unmatched}行ある。「同じ表記の項目なし」は、その版にその項目がないという意味ではない（各版の基準ページで確かめる）。`] : []),
      ...(unavailable.length ? [`${unavailable.join('・')}は監修中のため、この表には値を表示していない。`] : []),
    ],
    sources: sourceKeys.map((key) => ({ key, label: input.sourceLabel(key) })),
    meta,
  };
}

export const STATE_LABEL: Record<CellState, string> = {
  same: '変更なし', changed: '変更', added: '追加', removed: '削除', unavailable: '監修中', none: '',
};

/** 表の全セルの文字列（HTML と SVG の一致を試験するため） */
export function figureTexts(t: FigureTable): string[] {
  return [
    t.title, t.rowHeader, ...t.columns,
    ...t.groups.flatMap((g) => [g.label, ...g.rows.flatMap((r) => [...r.header.lines, ...r.cells.flatMap((c) => c.lines)])]),
    ...t.notes,
  ];
}
