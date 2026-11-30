/**
 * 基本概念（定義・診断基準）の本文の形。DB の asset_versions.body.extra.concept に入る（ADR-0012）。
 * サイト・作業台・取込で共通に使う純粋な関数だけを置く（DB に触れない）。
 * 原典照合の強制は DB（concept_items / concept_item_hash / concept_blockers）が行う。ここでの列挙は表示用で、DB と同じ順序・同じ範囲にそろえる。
 */
import type { ReferenceCriterion, ReferenceParagraph, ReferencePage, ReferenceRole, ReferenceSource } from '../reference/types.ts';

export type ConceptCitation = ReferenceParagraph['citations'][number];
export interface ConceptTimelineEntry { id: string; year: string; text: string; citations: ConceptCitation[] }
export interface ConceptContent {
  taxonomy: ReferencePage['taxonomy'];
  definition: ReferenceParagraph;
  sections: { id: string; heading: string; paragraphs: ReferenceParagraph[] }[];
  timeline: ConceptTimelineEntry[];
  criteria: ReferenceCriterion[];
  /** criteria がその版の構成要素をすべて含むか（ADR-0013。既定 partial） */
  criteria_coverage?: 'complete' | 'partial';
  review_questions: string[];
  related: { label: string; url: string }[];
}

/** 公開・試作スナップショットに載せる原典（人の利用判断の有無を含む） */
export interface ConceptSourceView {
  source_key: string;
  title: string;
  url: string;
  doi: string | null;
  pmid: string | null;
  kind: ReferenceSource['kind'];
  edition: string;
  scope: ReferenceSource['scope'];
  rights_decision: 'pending' | 'approved_for_summary' | 'rejected';
}

export type ConceptItemKind = 'definition' | 'paragraph' | 'timeline' | 'criterion';
export interface ConceptItemRef { id: string; kind: ConceptItemKind; heading: string; item: ReferenceParagraph | ConceptTimelineEntry | ReferenceCriterion }

/** 照合が必要な項目（DB の concept_items と同じ範囲） */
export function conceptItems(c: ConceptContent): ConceptItemRef[] {
  return [
    { id: c.definition.id, kind: 'definition', heading: '定義', item: c.definition },
    ...c.sections.flatMap((s) => s.paragraphs.map((p) => ({ id: p.id, kind: 'paragraph' as const, heading: s.heading, item: p }))),
    ...c.timeline.map((t) => ({ id: t.id, kind: 'timeline' as const, heading: '概念の変遷', item: t })),
    ...c.criteria.map((k) => ({ id: k.id, kind: 'criterion' as const, heading: '基準', item: k })),
  ];
}

export function itemSourceKeys(item: ConceptItemRef['item']): string[] {
  const keys = new Set<string>();
  if ('citations' in item) for (const c of item.citations) keys.add(c.source_id);
  if ('source_id' in item) keys.add(item.source_id);
  return [...keys].sort();
}

export function conceptSourceKeys(c: ConceptContent): string[] {
  return [...new Set(conceptItems(c).flatMap((i) => itemSourceKeys(i.item)))].sort();
}

export const ROLE_LABEL: Record<ReferenceRole, string> = {
  definition: '定義', case_finding: '症例発見', diagnostic_component: '診断の構成要素', severity: '重症度', assessment: '評価尺度', outcome: 'アウトカム',
};
export const SEX_LABEL: Record<ReferenceCriterion['sex'], string> = { male: '男性', female: '女性', all: '共通', as_reported: '原典の区分' };
export const SCOPE_LABEL: Record<ReferenceSource['scope'], string> = {
  abstract: '抄録', selected_full_text: '本文の該当箇所', official_document: '公式文書', official_summary: '公式の解説', metadata_only: '書誌のみ',
};
export const SOURCE_KIND_LABEL: Record<ReferenceSource['kind'], string> = { original: '原著', official: '公式', official_summary: '公式の解説', review: '総説' };
export const RIGHTS_LABEL: Record<ConceptSourceView['rights_decision'], string> = {
  pending: '利用条件の判断待ち', approved_for_summary: '要約・リンクでの利用を確認済み', rejected: '利用しない',
};

/** 基準の境界（不等号・値・単位）。欠けた要素は推測で埋めず「未確認」と書く */
export function criterionText(c: Pick<ReferenceCriterion, 'comparator' | 'value' | 'unit'>): string {
  const cmp = c.comparator === '<=' ? '≤' : c.comparator === '>=' ? '≥' : c.comparator;
  return `${cmp === null ? '不等号未確認 ' : `${cmp} `}${c.value ?? '値未確認'}${c.unit ? ` ${c.unit}` : '（単位未確認）'}`;
}

export function itemText(i: ConceptItemRef): string {
  const x = i.item as unknown as Record<string, unknown>;
  if (i.kind === 'criterion') {
    const c = i.item as ReferenceCriterion;
    return `${c.edition}／${c.component}（${ROLE_LABEL[c.role]}）／${SEX_LABEL[c.sex]}・${c.age}／${c.population}／${c.method}・${c.normalization}：${criterionText(c)}`;
  }
  if (i.kind === 'timeline') return `${String(x['year'])}：${String(x['text'])}`;
  return String(x['text']);
}

/** 版の比較：追加・削除・変更された項目 */
export function diffConcept(prev: ConceptContent | null, next: ConceptContent, hash: (v: unknown) => string): { added: string[]; removed: string[]; changed: string[] } {
  const a = new Map((prev ? conceptItems(prev) : []).map((i) => [i.id, hash(i.item)]));
  const b = new Map(conceptItems(next).map((i) => [i.id, hash(i.item)]));
  return {
    added: [...b.keys()].filter((k) => !a.has(k)),
    removed: [...a.keys()].filter((k) => !b.has(k)),
    changed: [...b.keys()].filter((k) => a.has(k) && a.get(k) !== b.get(k)),
  };
}

/** 受け渡し形式（work-reference/1）のページを、DB に入れる本文に変える。年表に恒久的な項目IDを付ける */
export function contentFromReferencePage(p: ReferencePage): ConceptContent {
  return {
    taxonomy: p.taxonomy,
    definition: p.definition,
    sections: p.sections,
    timeline: p.timeline.map((t, n) => ({ id: `${p.id}-timeline-${n + 1}`, year: t.year, text: t.text, citations: t.citations })),
    criteria: p.criteria,
    ...(p.criteria_coverage ? { criteria_coverage: p.criteria_coverage } : {}),
    review_questions: p.review_questions,
    related: p.related,
  };
}
