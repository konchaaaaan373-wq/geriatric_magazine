import type { PerspectiveBundle } from '../../pipeline/import/perspective.ts';
import type { PerspectiveContent } from '../../pipeline/perspective/content.ts';

/** 表示・規則の試験専用の模式の論説。実在の医学的主張・専門家の意見ではない */
export function perspectiveContent(over: Partial<PerspectiveContent> = {}): PerspectiveContent {
  return {
    format: 'critical_review',
    byline: { kind: 'editorial_board', authors: [] },
    subject: { reference_pages: ['specimen-page'], criteria_sets: [], evidence_ids: [] },
    questions: ['模式の論点：この表示は何を確かめるか'],
    sections: [
      { id: 'pv-facts', heading: '模式：基準の記載', statements: [
        { id: 'pv-s1', kind: 'guideline_statement', text: '模式文：基準の記載を要約した文です。', citations: [{ kind: 'reference_source', ref: 'specimen-source', locator: '模式位置' }] },
        { id: 'pv-s2', kind: 'editorial_interpretation', text: '模式文：編集部の解釈を表す文です。', citations: [] },
      ] },
      { id: 'pv-counter', heading: '模式：異なる立場', statements: [
        { id: 'pv-s3', kind: 'hypothesis', text: '模式文：検証が必要な仮説を表す文です。', citations: [] },
      ] },
    ],
    counterpoint_sections: ['pv-counter'],
    coi_statement: '模式：申告すべき利益相反はありません（表示試験用）。',
    ...over,
  };
}

export function perspectiveFixture(content: PerspectiveContent = perspectiveContent()): PerspectiveBundle {
  return {
    schema_version: 'perspective-draft/1', visibility: 'private_review', not_human_medical_approval: true,
    created_by: { kind: 'ai', provider: 'test', model: 'synthetic' },
    perspectives: [{ id: 'specimen-review', title: '模式の論説：表示と規則の確認', dek: '表示確認用の模式データです。実在の論説ではありません。', content }],
  };
}
