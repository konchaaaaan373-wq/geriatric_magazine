import { describe, expect, it } from 'vitest';
import { contentFromReferencePage } from '../../pipeline/concept/content';
import type { ReferenceCriterion } from '../../pipeline/reference/types';
import { jchsFlow } from '../../src/lib/jchs-flow';
import { referenceFixture } from './reference-fixture';

const edition = '模式版';

function flowFixture() {
  const page = referenceFixture().pages[0]!;
  const specimen = page.criteria[0]!;
  const makeRow = (id: string, changes: Partial<ReferenceCriterion> = {}): ReferenceCriterion => ({
    ...specimen, id, edition, role: 'diagnostic_component', ...changes,
  });
  page.criteria = [
    makeRow('jchs-weight'),
    makeRow('jchs-grip-male', { sex: 'male' }),
    makeRow('jchs-grip-female', { sex: 'female' }),
    makeRow('jchs-gait'),
    makeRow('jchs-activity'),
    makeRow('jchs-robust-count', { comparator: '=', value: 0 }),
    makeRow('jchs-prefrail-count', { comparator: '>=', value: 1 }),
    makeRow('jchs-prefrail-max-count', { comparator: '<=', value: 3 }),
    makeRow('jchs-frail-count', { comparator: '>=', value: 4 }),
  ];
  page.sections[0]!.paragraphs.push({
    id: 'jchs-exhaustion',
    text: '質問で確認する項目の表示例',
    citations: [{ source_id: 'specimen-source', locator: '模式表の質問欄' }],
  });
  return contentFromReferencePage(page);
}

describe('J-CHS display from one reviewed edition', () => {
  it('groups sex-specific measurements and uses the documented count boundaries', () => {
    const flow = jchsFlow(flowFixture(), [edition]);
    expect(flow?.items).toHaveLength(5);
    expect(flow?.items[1]?.lines.map((line) => line.text)).toEqual(['男性 12.5 模式単位以下', '女性 12.5 模式単位以下']);
    expect(flow?.items[2]?.lines[0]?.text).toBe('質問で確認する項目の表示例');
    expect(flow?.results.map((result) => result.line.text)).toEqual(['0項目', '1〜3項目', '4項目以上']);
    expect(flow?.results[1]?.line.citations).toHaveLength(2);
  });

  it('omits the chart when rows are missing or belong to another edition', () => {
    const content = flowFixture();
    expect(jchsFlow(content, ['別の版'])).toBeNull();
    content.criteria = content.criteria.filter((row) => row.id !== 'jchs-grip-female');
    expect(jchsFlow(content, [edition])).toBeNull();
  });

  it('omits the chart when the count boundaries overlap', () => {
    const content = flowFixture();
    content.criteria.find((row) => row.id === 'jchs-prefrail-max-count')!.value = 4;
    expect(jchsFlow(content, [edition])).toBeNull();
  });
});
