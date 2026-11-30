import { beforeAll, describe, expect, it } from 'vitest';
import type { ReferenceBundle } from '../../pipeline/reference/types.ts';

// 模式クラスタ（SPECIMEN_CLUSTER）は DESIGN_SPECIMEN=true のときだけ目録に入る。実在の基準名・値を使わずに分割を試験する
process.env['DESIGN_SPECIMEN'] = 'true';
let split: typeof import('../../pipeline/reference/split.ts').splitReferenceBundle;
let validate: typeof import('../../pipeline/reference/validate.ts').assertReferenceBundle;
beforeAll(async () => {
  split = (await import('../../pipeline/reference/split.ts')).splitReferenceBundle;
  validate = (await import('../../pipeline/reference/validate.ts')).assertReferenceBundle;
});

const cite = [{ source_id: 'specimen-source', locator: '模式位置' }];
const crit = (id: string, edition: string, component: string) => ({
  id, edition, role: 'diagnostic_component' as const, component, population: '模式集団', age: '模式年齢帯', sex: 'all' as const, method: '模式測定法', normalization: '補正なし',
  comparator: '<' as const, value: 1, unit: '模式単位', source_id: 'specimen-source', locator: '模式表', ai_check: 'primary_checked' as const, note: '表示試験用',
});
function bundle(): ReferenceBundle {
  return {
    schema_version: 'work-reference/1', visibility: 'private_review', not_human_medical_approval: true, checked_on: '2026-11-30',
    created_by: { kind: 'ai', provider: 'test', model: 'synthetic' },
    sources: [{ id: 'specimen-source', title: '模式出典', url: 'https://example.org/s', kind: 'original', edition: '模式版', checked_on: '2026-11-30', scope: 'official_document', rights: { status: 'cc_by', basis_url: 'https://example.org/s', note: '模式' } }],
    pages: [{
      id: 'src-page', title: '模式の概念', dek: '模式', taxonomy: 'concept',
      definition: { id: 'src-def', text: '模式の定義。', citations: cite },
      sections: [
        { id: 'sec-a', heading: '模式の節A', paragraphs: [{ id: 'para-a', text: '模式の段落A。', citations: cite }] },
        { id: 'sec-b', heading: '模式の節B（比較へ）', paragraphs: [{ id: 'para-b', text: '模式の段落B。', citations: cite }] },
      ],
      timeline: [{ year: '模式年', text: '模式の年表。', citations: cite }],
      criteria: [crit('c2', '模式基準 第2版', '模式の項目'), crit('c1', '模式基準 第1版', '模式の項目'), crit('cx', '未知の版', '模式の項目')],
      review_questions: ['模式基準 第2版の境界を確かめる', '全体の問い'],
      related: [],
    }],
  };
}

describe('splitReferenceBundle (ADR-0013)', () => {
  it('moves items by id into catalog pages without changing their content', () => {
    const b = bundle();
    const r = split(b, { clusters: { 'src-page': 'specimen' }, sections: { 'sec-b': 'specimen-comparison' }, align: [{ key: 'item-x', component: ['模式の項目'] }] });
    validate(r.bundle);
    const pages = Object.fromEntries(r.bundle.pages.map((p) => [p.id, p]));
    expect(Object.keys(pages).sort()).toEqual(['specimen', 'specimen-comparison', 'specimen-criteria-1', 'specimen-criteria-2']);
    expect(pages['specimen']!.definition).toEqual(b.pages[0]!.definition);
    expect(pages['specimen']!.sections.map((s) => s.id)).toEqual(['sec-a']);
    expect(pages['specimen-comparison']!.sections.map((s) => s.id)).toEqual(['sec-b']);
    expect(pages['specimen-criteria-2']!.criteria.map((c) => c.id)).toEqual(['c2']);
    expect(pages['specimen-criteria-1']!.criteria.map((c) => c.id)).toEqual(['c1']);
    // 版の分からない行は概要に残して警告する（推測で振り分けない）
    expect(pages['specimen']!.criteria.map((c) => c.id)).toEqual(['cx']);
    expect(r.warnings.some((w) => w.includes('未知の版'))).toBe(true);
    // 値は変えず、提案した align_key だけが付く
    const { align_key, ...rest } = pages['specimen-criteria-2']!.criteria[0]!;
    expect(align_key).toBe('item-x');
    expect(rest).toEqual(b.pages[0]!.criteria[0]);
    // 基準ページの冒頭は書誌情報だけの定型文で、元の原典を引用する
    expect(pages['specimen-criteria-2']!.definition.text).toContain('模式基準 第2版（表示見本（実在しない発行主体）、2002年）');
    expect(pages['specimen-criteria-2']!.definition.citations.map((c) => c.source_id)).toEqual(['specimen-source']);
    // 版名を含む監修の問いは該当の基準ページへ
    expect(pages['specimen-criteria-2']!.review_questions).toEqual(['模式基準 第2版の境界を確かめる']);
    expect(pages['specimen']!.review_questions).toEqual(['全体の問い']);
    expect(r.bundle.pages.flatMap((p) => p.criteria)).toHaveLength(3);
  });

  it('rejects targets that are not in the cluster', () => {
    expect(() => split(bundle(), { clusters: { 'src-page': 'specimen' }, sections: { 'sec-a': 'sarcopenia-awgs-2025' } })).toThrow(/not in cluster specimen/);
  });
});
