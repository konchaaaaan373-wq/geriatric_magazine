import { describe, expect, it } from 'vitest';
import { editorialForVerify } from '../../scripts/verify-public-build';
import { HELD_PAGES } from '../../src/lib/held-pages';
import { FEATURED, HUB_NEXT, NEXT, THEMES, TOOL_NEXT, TOPIC_THEMES, articleOnward, measuresOnward, scalePart, startItems, themeExits, toolsOnward, topicExits } from '../../src/lib/reader-paths';
import { MEASURE_IDS, measureTools } from '../../src/lib/measure-tools';
import { SCALES } from '../../src/lib/scale-index';
import { TOOL_DEFS } from '../../pipeline/tools/publication';
import { REFERENCE_CLUSTERS } from '../../pipeline/reference/catalog';

const pages = [...editorialForVerify(), ...HELD_PAGES];
const slugs = new Set(pages.map((p) => p.article.slug));
const tools = new Set<string>([...TOOL_DEFS.map((t) => t.id), ...MEASURE_IDS]);
const exists = (to: string) => (to.startsWith('#') ? scalePart(to.slice(1)) !== undefined : to.startsWith('tool:') ? tools.has(to.slice(5)) : slugs.has(to));

describe('次に進む道', () => {
  it('確認用のビルドでなければ、何も出ない', () => {
    expect([articleOnward('frailty'), startItems(), toolsOnward(), topicExits('frailty'), themeExits('frailty', 'articles'), measureTools(), measuresOnward()]).toEqual([[], [], [], [], [], [], []]);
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
  it('解説は、合う個別の基準がない5本を除いて、領域の見出しではなく個別の基準へ直接つなぐ', () => {
    const page = (slug: string) => pages.find((p) => p.article.slug === slug);
    const without = pages.filter((p) => p.article.reference_id === null && !NEXT[p.article.slug]!.some((s) => page(s[1])?.article.reference_id)).map((p) => p.article.slug);
    expect(without.sort()).toEqual(['hearing-loss-consultation', 'napping-and-night-sleep', 'sensory-communication-materials', 'sleep-restfulness', 'sleep-time-in-bed']);
  });
  it('一つの情報だけで判定できるように読める案内を置かない', () => {
    const ask = (slug: string, to: string) => NEXT[slug]!.find((s) => s[1] === to)?.[0];
    const articles = pages.filter((p) => p.article.reference_id === null && NEXT[p.article.slug]!.some((s) => TOOL_DEFS.some((t) => s[1] === `tool:${t.id}`))).map((p) => p.article.slug);
    expect(articles.sort()).toEqual(['prefrailty-over-time', 'sarcopenia-bia', 'sarcopenia-dxa', 'sarcopenia-midlife']);
    for (const slug of ['sarcopenia-bia', 'sarcopenia-dxa', 'sarcopenia-midlife']) expect(ask(slug, 'tool:awgs-2025'), slug).toMatch(/握力.*筋量.*そろったら/);
    expect(ask('prefrailty-over-time', 'tool:j-chs-2020')).toContain('5項目を確認したあとで');
    // 住環境だけではリスクを分けない。歩行速度は AWGS 2025 のツールの入力にない
    expect(ask('home-fall-hazards', 'falls-risk-stratification')).toMatch(/転倒歴.*歩行.*合わせて/);
    expect(ask('sarcopenia-body-performance', 'sarcopenia-awgs-2025')).toBeDefined();
    expect(ask('dementia-carer-support', 'mci-overview')).toBeUndefined();
  });
  it('代表の解説は、一覧のどの領域にも1件ずつあり、解説のページに当たる', () => {
    for (const id of [...Object.values(THEMES).flatMap((t) => [...t.clusters, ...(t.group ? [t.group] : [])])]) expect(pages.find((p) => p.article.slug === FEATURED[id])?.path, id).toMatch(/^\/articles\//);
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
  it('測定値から計算するツールへは、本文や表がその値を使う解説からだけつなぐ（腎機能の計算へは、2つの指標の違いを説明した読み物からだけ）', () => {
    const linked = (id: string) => Object.entries(NEXT).filter(([, steps]) => steps.some((s) => s[1] === `tool:${id}`)).map(([slug]) => slug).sort();
    expect(MEASURE_IDS.map(linked)).toEqual([['glim-diagnosis', 'involuntary-weight-loss', 'low-bmi-and-malnutrition'], ['frailty-j-chs-2020', 'gait-speed-vs-tug', 'sarcopenia-body-performance', 'sarcopenia-ewgsop2'],
      ['creatinine-falls-belt-loosens', 'egfr-and-ccr-two-numbers'], ['egfr-and-ccr-two-numbers'], ['gnri-low-after-eating-again', 'gnri-two-answers']]);
  });
  it('歩行速度のツールへの言葉は、TUG と取り違えないように書く', () => {
    expect(NEXT['gait-speed-vs-tug']!.find((s) => s[1] === 'tool:gait-speed')![0]).toMatch(/歩行速度だけ.*TUGは別/);
    for (const [slug, steps] of Object.entries(NEXT)) for (const [ask, to] of steps) if (to === 'tool:gait-speed') expect(ask, slug).toMatch(/距離と秒数|歩行速度だけ/);
  });
  it('9つの尺度に、一覧のほかからも届く。領域の対応も実在する', () => {
    for (const s of SCALES) expect(Object.values(NEXT).some((steps) => steps.some((x) => x[1] === s.slug)), s.id).toBe(true);
    expect(new Set(Object.keys(THEMES))).toEqual(new Set(pages.map((p) => p.article.theme)));
    for (const t of Object.values(THEMES)) for (const c of t.clusters) expect(c === 'h-other-reference' || REFERENCE_CLUSTERS.some((x) => x.id === c), c).toBe(true);
    for (const themes of Object.values(TOPIC_THEMES)) for (const t of themes) expect(THEMES[t]).toBeDefined();
  });
});
