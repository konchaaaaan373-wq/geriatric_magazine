import { describe, expect, it } from 'vitest';
import { editorialForVerify } from '../../scripts/verify-public-build';
import { HELD_PAGES } from '../../src/lib/held-pages';
import { HUB_NEXT, NEXT, THEMES, TOOL_NEXT, TOPIC_THEMES, articleOnward, scalePart, startItems, themeExits, toolsOnward, topicExits } from '../../src/lib/reader-paths';
import { SCALES } from '../../src/lib/scale-index';
import { TOOL_DEFS } from '../../pipeline/tools/publication';
import { REFERENCE_CLUSTERS } from '../../pipeline/reference/catalog';

const pages = [...editorialForVerify(), ...HELD_PAGES];
const slugs = new Set(pages.map((p) => p.article.slug));
const tools = new Set(TOOL_DEFS.map((t) => t.id));
const exists = (to: string) => (to.startsWith('#') ? scalePart(to.slice(1)) !== undefined : to.startsWith('tool:') ? tools.has(to.slice(5)) : slugs.has(to));

describe('次に進む道', () => {
  it('確認用のビルドでなければ、何も出ない', () => {
    expect([articleOnward('frailty'), startItems(), toolsOnward(), topicExits('frailty'), themeExits('frailty', 'articles')]).toEqual([[], [], [], [], []]);
  });
  it('すべての解説と基準に3つ以上の問いがあり、行き先が実在し、自分や同じ所へ重ねて送らない', () => {
    expect(new Set(Object.keys(NEXT))).toEqual(slugs);
    for (const [slug, steps] of [...Object.entries(NEXT), ...Object.entries(HUB_NEXT), ...Object.entries(TOOL_NEXT).map(([k, v]) => [k, v.steps] as const)]) {
      for (const [ask, to] of steps) { expect(exists(to), `${slug} → ${to}`).toBe(true); expect(to).not.toBe(slug); expect(ask.length, ask).toBeLessThanOrEqual(20); }
      expect(new Set(steps.map((s) => s[1])).size, slug).toBe(steps.length);
    }
    for (const [slug, steps] of Object.entries(NEXT)) expect(steps.length, slug).toBeGreaterThanOrEqual(3);
  });
  it('どの解説にも、ほかの2つ以上の解説から届く', () => {
    for (const slug of slugs) expect(Object.entries(NEXT).filter(([, steps]) => steps.some((s) => s[1] === slug)).length, slug).toBeGreaterThanOrEqual(2);
  });
  it('計算ツールへ直接つなぐのは、そのツールの基準を扱う解説だけ', () => {
    const linked = (id: string) => Object.entries(NEXT).filter(([, steps]) => steps.some((s) => s[1] === `tool:${id}`)).map(([slug]) => slug);
    const theme = (slug: string) => pages.find((p) => p.article.slug === slug)!.article.theme;
    expect(linked('j-chs-2020').map(theme)).toEqual(['frailty', 'frailty', 'frailty']);
    expect([...new Set(linked('awgs-2025').map(theme))]).toEqual(['sarcopenia']);
    // 値や版が違う基準からは、AWGS 2025 のツールへ直接送らない
    for (const slug of ['sarcopenia-ewgsop2', 'sarcopenia-possible']) expect(linked('awgs-2025')).not.toContain(slug);
    expect(linked('j-chs-2020')).not.toContain('fried-phenotype');
  });
  it('9つの尺度に、一覧のほかからも届く。領域の対応も実在する', () => {
    for (const s of SCALES) expect(Object.values(NEXT).some((steps) => steps.some((x) => x[1] === s.slug)), s.id).toBe(true);
    expect(new Set(Object.keys(THEMES))).toEqual(new Set(pages.map((p) => p.article.theme)));
    for (const t of Object.values(THEMES)) for (const c of t.clusters) expect(c === 'h-other-reference' || REFERENCE_CLUSTERS.some((x) => x.id === c), c).toBe(true);
    for (const themes of Object.values(TOPIC_THEMES)) for (const t of themes) expect(THEMES[t]).toBeDefined();
  });
});
