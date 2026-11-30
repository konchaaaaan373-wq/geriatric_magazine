/**
 * 基本概念の模式の受渡し（work-reference/1）。2つの出典・2つの版・境界の欠けた行を持つ。
 * 値・名称はすべて表示と試験のためのもので、医学的な定義・基準ではない。
 * DB 試験（tests/db/concepts.test.ts）と検証用ビルド（scripts/build-specimen.ts）が使う。
 */
import type { ReferenceBundle } from '../../pipeline/reference/types.ts';
import { referenceFixture } from '../unit/reference-fixture.ts';

export function referenceSpecimen(): ReferenceBundle {
  const b = referenceFixture();
  b.sources.push({
    id: 'specimen-source-b', title: '表示試験用の模式出典B（実在の文献ではありません）', url: 'https://example.org/reference-specimen-b',
    kind: 'official', edition: '模式第2版', checked_on: '2026-11-30', scope: 'official_summary',
    rights: { status: 'link_only', basis_url: 'https://example.org/reference-specimen-b/terms', note: '模式の利用条件。' },
  });
  const p = b.pages[0]!;
  // 任意項目（ADR-0012）：概念名・別名・関連テーマ。表示と検索の試験用
  Object.assign(p, { name_ja: '表示見本', aliases: ['模式概念', 'specimen concept'], topic_id: 'frailty' });
  p.criteria.push(
    { ...p.criteria[0]!, id: 'specimen-criterion-b', edition: '模式第2版', value: 14, source_id: 'specimen-source-b', locator: '模式表2', ai_check: 'official_summary_checked' },
    { ...p.criteria[0]!, id: 'specimen-criterion-gap', edition: '模式第2版', component: '境界未確認の模式値', comparator: null, value: null, unit: null, source_id: 'specimen-source-b', locator: '模式表3', ai_check: 'not_accessible' },
  );
  return b;
}
