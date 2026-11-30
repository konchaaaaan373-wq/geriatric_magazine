import { describe, expect, it } from 'vitest';
import { clusterById, SPECIMEN_CLUSTER } from '../../pipeline/reference/catalog.ts';
import { editionTimeline, timelineSvg } from '../../pipeline/reference/timeline.ts';

describe('edition timeline (ADR-0013)', () => {
  it('groups editions by family in year order and marks the latest edition', () => {
    const t = editionTimeline(clusterById('sarcopenia')!, () => null)!;
    const awgs = t.families.find((f) => f.family === 'awgs')!;
    expect(awgs.label).toBe('AWGS');
    expect(awgs.editions.map((e) => [e.label, e.latest])).toEqual([['AWGS 2014', false], ['AWGS 2019', false], ['AWGS 2025', true]]);
    expect(t.families.find((f) => f.family === 'ewgsop')!.editions.map((e) => e.key)).toEqual(['ewgsop-2010', 'ewgsop2']);
    expect(t.minYear).toBe(2010);
    expect(t.maxYear).toBe(2025);
  });

  it('links only editions whose criteria page is available in the channel', () => {
    const t = editionTimeline(SPECIMEN_CLUSTER, (k) => (k === 'specimen-a-2' ? '/reference/specimen/criteria-2/' : null))!;
    expect(t.families[0]!.editions.map((e) => e.href)).toEqual([null, '/reference/specimen/criteria-2/']);
  });

  it('keeps labels that are not just "name + year" intact, and marks "latest" only when a family has several editions', () => {
    const t = editionTimeline(clusterById('frailty')!, () => null)!;
    expect(t.families.map((f) => f.label)).toContain('改訂日本版CHS基準（J-CHS 2020）');
    expect(t.families.flatMap((f) => f.editions).some((e) => e.latest)).toBe(false);
  });

  it('carries catalog notes about what a year means into the SVG footnotes', () => {
    const t = editionTimeline(clusterById('frailty')!, () => null)!;
    const svg = timelineSvg(t, 'https://example.org/reference/frailty/');
    expect(svg).toMatch(/2016年※\d/);
    expect(svg).toContain('妥当性研究の刊行年');
  });

  it('renders a self-contained SVG with the same editions and no links or scripts', () => {
    const t = editionTimeline(clusterById('sarcopenia')!, () => null)!;
    const svg = timelineSvg(t, 'https://example.org/reference/sarcopenia/');
    for (const e of t.families.flatMap((f) => f.editions)) expect(svg).toContain(e.label);
    expect(svg).toContain('2025年・最新');
    expect(svg).not.toMatch(/<script|href=|xlink/);
    // 医学的な値（数値＋単位）を含まない
    expect(svg).not.toMatch(/\d+(\.\d+)?\s?(kg|m\/s|cm|kg\/m)/);
  });
});
