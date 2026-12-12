import type { ConceptCitation, ConceptContent } from '../../pipeline/concept/content';
import { SEX_LABEL } from '../../pipeline/concept/content';
import type { ReferenceCriterion } from '../../pipeline/reference/types';

interface FlowLine {
  text: string;
  detail?: string;
  citations: ConceptCitation[];
}

export interface JchsFlow {
  items: { label: string; lines: FlowLine[] }[];
  results: { label: string; line: FlowLine }[];
}

type NumberedCriterion = ReferenceCriterion & {
  value: number;
  comparator: NonNullable<ReferenceCriterion['comparator']>;
  unit: string;
};

const boundaryLabel: Record<NumberedCriterion['comparator'], string> = {
  '<': '未満', '<=': '以下', '>': '超', '>=': '以上', '=': 'と一致',
};

const citation = (row: ReferenceCriterion): ConceptCitation => ({
  source_id: row.source_id,
  locator: row.locator,
});

function measurement(row: NumberedCriterion, showMethod = true): FlowLine {
  const sex = row.sex === 'all' ? '' : `${SEX_LABEL[row.sex]} `;
  return {
    text: `${sex}${row.value} ${row.unit}${boundaryLabel[row.comparator]}`,
    ...(showMethod ? { detail: row.method } : {}),
    citations: [citation(row)],
  };
}

/** The flow uses the same versioned and reviewable items as the reference page. */
export function jchsFlow(concept: ConceptContent, editions: readonly string[]): JchsFlow | null {
  const rows = concept.criteria.filter((row): row is NumberedCriterion =>
    editions.includes(row.edition) && row.role === 'diagnostic_component' && row.ai_check !== 'not_accessible' &&
    row.value !== null && row.comparator !== null && row.unit !== null,
  );
  const row = (id: string) => rows.find((item) => item.id === id);
  const weight = row('jchs-weight');
  const maleGrip = row('jchs-grip-male');
  const femaleGrip = row('jchs-grip-female');
  const exhaustion = concept.sections.flatMap((section) => section.paragraphs).find((item) => item.id === 'jchs-exhaustion');
  const gait = row('jchs-gait');
  const activity = row('jchs-activity');
  const robust = row('jchs-robust-count');
  const preMin = row('jchs-prefrail-count');
  const preMax = row('jchs-prefrail-max-count');
  const frail = row('jchs-frail-count');

  if (!weight || !maleGrip || !femaleGrip || !exhaustion || !gait || !activity ||
    !robust || !preMin || !preMax || !frail) return null;

  const items = [
    { label: weight.component, lines: [measurement(weight)] },
    { label: maleGrip.component, lines: [measurement(maleGrip, maleGrip.method !== femaleGrip.method), measurement(femaleGrip)] },
    { label: '疲労感', lines: [{ text: exhaustion.text, citations: exhaustion.citations }] },
    { label: gait.component, lines: [measurement(gait)] },
    { label: activity.component, lines: [measurement(activity)] },
  ];
  // Show a complete flow only when the documented score bands cover every possible count.
  const bounds = [robust.value, preMin.value, preMax.value, frail.value];
  if (bounds.some((value) => !Number.isInteger(value)) ||
    robust.comparator !== '=' || preMin.comparator !== '>=' ||
    preMax.comparator !== '<=' || frail.comparator !== '>=' ||
    robust.value !== 0 || preMin.value !== robust.value + 1 ||
    preMax.value < preMin.value ||
    frail.value !== preMax.value + 1 || frail.value > items.length) return null;

  return {
    items,
    results: [
      { label: 'ロバスト（健常）', line: { text: `${robust.value}項目`, citations: [citation(robust)] } },
      { label: 'プレフレイル', line: { text: `${preMin.value}〜${preMax.value}項目`, citations: [citation(preMin), citation(preMax)] } },
      { label: 'フレイル', line: { text: `${frail.value}項目以上`, citations: [citation(frail)] } },
    ],
  };
}
