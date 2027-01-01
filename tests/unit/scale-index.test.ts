import { describe, expect, it } from 'vitest';
import { editorialForVerify } from '../../scripts/verify-public-build';
import { EWGSOP2 } from '../../src/lib/guides/ewgsop2';
import { HELD_PAGES } from '../../src/lib/held-pages';
import { scaleIndexPath } from '../../src/lib/editorial';
import { CASE_GRIP, SCALES, SCALE_CASE, SCALE_GROUPS, SCALE_INDEX_DESCRIPTION, SCALE_INDEX_PATH, SCALE_PAIRS, scaleIndexJsonLd } from '../../src/lib/scale-index';

const published = editorialForVerify();
const find = (slug: string) => [...published, ...HELD_PAGES].find((p) => p.article.slug === slug);

describe('評価尺度・診断基準一覧', () => {
  it('確認用のビルドを指定しなければ、URL がない', () => {
    expect(scaleIndexPath).toBeUndefined();
    expect(published.some((p) => p.path === SCALE_INDEX_PATH)).toBe(false);
  });
  it('フレイル4・栄養2・サルコペニア2・ADL1で、どれも記事がある', () => {
    expect(SCALE_GROUPS.map((g) => [g.name, g.scales.length])).toEqual([['フレイル', 4], ['栄養', 2], ['サルコペニア', 2], ['ADL', 1]]);
    for (const s of SCALES) { expect(find(s.slug), s.slug).toBeDefined(); expect(s.question && s.needs && s.limit).toBeTruthy(); }
    expect(new Set(SCALES.map((s) => s.id)).size).toBe(9);
    const ids = new Set(SCALES.map((s) => s.id));
    for (const id of [...SCALE_CASE.steps.flatMap((s) => [...s.scales]), ...SCALE_PAIRS.flatMap((p) => [p.a, ...(p.b ? [p.b] : [])])]) expect(ids.has(id), id).toBe(true);
    // 9つのうち5つは一人の例に、どれも例か組合せのどちらかに出る
    for (const id of ids) expect(JSON.stringify([SCALE_CASE.steps.map((s) => s.scales), SCALE_PAIRS.map((p) => [p.a, p.b])])).toContain(`"${id}"`);
  });
  it('例の値は、各記事の基準値どおりに読める', () => {
    const revision = find('sarcopenia-awgs-2025')!.revision!;
    const grip = 'thresholds' in revision ? revision.thresholds.groups.flatMap((g) => g.rows.map((r) => ({ g: g.id, ...r }))).find((r) => r.g.includes('grip') && r.age === '65歳以上')! : undefined;
    expect(grip).toBeDefined();
    const [male, female] = [grip!.male, grip!.female].map((v) => parseFloat(String(v)));
    // 82歳の女性：AWGS だけ低筋力。70歳の男性 27 kg：AWGS だけ低筋力（EWGSOP2 は未満）
    expect(CASE_GRIP < female! && CASE_GRIP >= EWGSOP2.grip.female).toBe(true);
    expect(27 < male! && 27 >= EWGSOP2.grip.male).toBe(true);
  });
  it('構造化データは一覧と同じ並びで、説明は検索向けの長さ', () => {
    const ld = scaleIndexJsonLd((slug) => find(slug)!.path) as { mainEntity: { numberOfItems: number; itemListElement: { position: number; name: string; url: string }[] } };
    expect(ld.mainEntity.numberOfItems).toBe(9);
    expect(ld.mainEntity.itemListElement.map((x) => x.url)).toEqual(SCALES.map((s) => expect.stringMatching(new RegExp(`${find(s.slug)!.path}$`))));
    expect(SCALE_INDEX_DESCRIPTION.length).toBeLessThanOrEqual(160);
  });
});
