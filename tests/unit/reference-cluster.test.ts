import { describe, expect, it } from 'vitest';
import {
  PAGE_TYPE_LABEL, REFERENCE_CLUSTERS, CONCEPT_SHORTCUTS, SPECIMEN_CLUSTER, pageTypeLabel, topicReferenceLinks, breadcrumbs, catalogProblems, clusterById, comparisonsFor, editionNeighbours, findPage, pagePath, pageForSet, setForEdition,
  type ReferenceCluster,
} from '../../pipeline/reference/catalog.ts';
import { alignKey, comparisonFigure, criteriaFigure, figureTexts } from '../../pipeline/reference/figure-table.ts';
import { figureSvg, wrap, textWidth, escapeXml } from '../../pipeline/reference/svg.ts';
import type { ReferenceCriterion } from '../../pipeline/reference/types.ts';

/** 表示試験用の模式の基準行。値・単位は医学的な意味を持たない */
const row = (id: string, edition: string, over: Partial<ReferenceCriterion> = {}): ReferenceCriterion => ({
  id, edition, role: 'diagnostic_component', component: '模式の測定項目A', population: '模式集団', age: '模式年齢帯', sex: 'all',
  method: '模式測定法', normalization: '補正なし', comparator: '<', value: 10, unit: '模式単位', source_id: 'specimen-source',
  locator: '模式表1', ai_check: 'primary_checked', note: '表示試験用', ...over,
});

describe('reference catalog', () => {
  it('has a consistent catalog (unique ids and paths, editions chained, one root per cluster)', () => {
    expect(catalogProblems()).toEqual([]);
    expect(catalogProblems([SPECIMEN_CLUSTER, ...REFERENCE_CLUSTERS])).toEqual([]);
    expect(REFERENCE_CLUSTERS.some((c) => c.id === 'specimen')).toBe(false); // 模式クラスタは試作の表示試験だけ
  });

  it('detects broken catalogs', () => {
    const bad: ReferenceCluster = {
      id: 'x', name: 'x', name_en: 'x', scope: '', topic_ids: [], stage: 'active',
      criteria_sets: [{ key: 'a-2', family: 'a', label: 'A2', year: 2010, issuer: '', issuer_en: '', region: 'asia', predecessor: 'a-1', edition_labels: ['A2'] }],
      pages: [
        { id: 'x', type: 'overview', segment: null, title: 'x', intent: 'x', priority: 1 },
        { id: 'x-cmp', type: 'comparison', segment: 'cmp', title: 'c', intent: 'c', compares: ['a-2'], priority: 1 },
      ],
    };
    const p = catalogProblems([bad]);
    expect(p.some((m) => m.includes('predecessor a-1 missing'))).toBe(true);
    expect(p.some((m) => m.includes('comparison needs two'))).toBe(true);
    expect(p.some((m) => m.includes('has no page'))).toBe(true);
  });

  it('builds permanent URLs and breadcrumbs for the sarcopenia cluster', () => {
    const ref = findPage('sarcopenia-awgs-2025')!;
    expect(pagePath(ref)).toBe('/reference/sarcopenia/awgs-2025/');
    expect(pagePath(findPage('sarcopenia')!)).toBe('/reference/sarcopenia/');
    expect(breadcrumbs(ref).map((c) => c.href)).toEqual(['/', '/reference/', '/reference/sarcopenia/', '/reference/sarcopenia/awgs-2025/']);
    expect(breadcrumbs(findPage('sarcopenia')!).map((c) => c.href)).toEqual(['/', '/reference/', '/reference/sarcopenia/']);
  });

  it('links new and old editions both ways and keeps old editions', () => {
    const c = clusterById('sarcopenia')!;
    const latest = editionNeighbours(c, 'awgs-2025');
    expect(latest.isLatest).toBe(true);
    expect(latest.newer).toBeNull();
    expect(latest.older?.key).toBe('awgs-2019');
    const mid = editionNeighbours(c, 'awgs-2019');
    expect(mid.newer?.key).toBe('awgs-2025');
    expect(mid.older?.key).toBe('awgs-2014');
    expect(mid.isLatest).toBe(false);
    expect(editionNeighbours(c, 'awgs-2014').latest?.key).toBe('awgs-2025');
    expect(pageForSet(c, 'awgs-2014')?.id).toBe('sarcopenia-awgs-2014');
    expect(comparisonsFor(c, 'awgs-2019').map((p) => p.id)).toContain('sarcopenia-awgs-comparison');
    expect(setForEdition(c, 'EWGSOP2 訂正版')?.key).toBe('ewgsop2');
  });

  it('keeps medical values out of the public catalog (titles and bibliographic facts only)', () => {
    const json = JSON.stringify(REFERENCE_CLUSTERS);
    // 閾値の表現（数値＋単位）が目録に入っていないこと
    expect(json).not.toMatch(/\d+(\.\d+)?\s?(kg|m\/s|秒|cm|点)/);
    expect(json).not.toMatch(/[<>≤≥]\s?\d/);
  });
});

describe('criteria table and figure from the same rows', () => {
  const label = (k: string) => `模式出典 ${k}`;

  it('groups criteria rows by role and keeps comparator, value and unit together', () => {
    const t = criteriaFigure({
      pageId: 'p', title: '模式ページ', set: { label: '模式基準 2', year: 2002 }, sourceLabel: label, version: '第1版', updated: '2026-11-30', url: 'https://example.org/p/',
      rows: [row('a', 'X'), row('b', 'X', { role: 'case_finding', comparator: null, component: '模式の測定項目B' })],
    });
    expect(t.groups.map((g) => g.id)).toEqual(['case_finding', 'diagnostic_component']);
    expect(t.groups[1]!.rows[0]!.cells[1]!.lines[0]).toBe('< 10 模式単位');
    expect(t.groups[0]!.rows[0]!.cells[1]!.lines[0]).toContain('不等号未確認');
    expect(t.notes.join('\n')).toMatch(/出典：.*基準年：2002/s);
    expect(t.notes.some((n) => n.startsWith('適用対象：'))).toBe(true);
    expect(t.notes.some((n) => n.startsWith('測定条件：'))).toBe(true);
  });

  it('labels each edition when one page carries rows from several editions', () => {
    const t = criteriaFigure({
      pageId: 'p', title: '模式ページ', set: null, sourceLabel: label, version: '第1版', updated: '2026-11-30', url: 'https://example.org/p/',
      rows: [row('a', '模式版X'), row('b', '模式版Y', { value: 12 })],
    });
    expect(t.groups.map((g) => g.label)).toEqual(['模式版X・診断の構成要素', '模式版Y・診断の構成要素']);
    expect(t.groups.map((g) => g.rows[0]!.cells[1]!.lines[0])).toEqual(['< 10 模式単位', '< 12 模式単位']);
    const single = criteriaFigure({ pageId: 'p', title: '模式ページ', set: null, sourceLabel: label, version: '第1版', updated: '2026-11-30', url: 'https://example.org/p/', rows: [row('a', '模式版X')] });
    expect(single.groups.map((g) => g.label)).toEqual(['診断の構成要素']);
  });

  it('renders every table text into the SVG (no value exists only in one of them)', () => {
    const t = criteriaFigure({
      pageId: 'p', title: '模式ページ', set: { label: '模式基準 & <2>', year: 2002 }, sourceLabel: label, version: '第3版', updated: '2026-11-30', url: 'https://example.org/p/',
      rows: [row('a', 'X', { component: 'とても長い模式の測定項目名で折り返しが必要になることを確かめるための文字列 with English words' }), row('b', 'X', { comparator: '>=', value: 1.25 })],
    });
    const svg = figureSvg(t, { sourceNumber: () => 1 });
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('&amp; &lt;2&gt;');
    const texts = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]!.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&apos;/g, "'").replace(/&quot;/g, '"'));
    const joined = texts.join('').replace(/\s/g, '');
    for (const s of figureTexts(t)) expect(joined).toContain(s.replace(/\s/g, ''));
    expect(svg).toMatch(/<title id="fig-title">/);
    expect(svg).not.toMatch(/<script|href=|xlink/);
  });
});

describe('comparison table', () => {
  const label = (k: string) => k;
  const cols = (a: ReferenceCriterion[] | null, b: ReferenceCriterion[] | null, c: ReferenceCriterion[] | null, complete = true) => comparisonFigure({
    pageId: 'cmp', title: '模式比較', sourceLabel: label, version: '第1版', updated: '2026-11-30', url: 'https://example.org/c/',
    columns: [
      { set: { key: 's3', label: '模式 3', year: 2003, family: 's' }, rows: a, complete },
      { set: { key: 's2', label: '模式 2', year: 2002, family: 's' }, rows: b, complete },
      { set: { key: 's1', label: '模式 1', year: 2001, family: 'other' }, rows: c, complete },
    ],
  });

  it('aligns rows only when component, sex, method and normalization are written the same', () => {
    const t = cols([row('a3', 'S3', { value: 11 })], [row('a2', 'S2')], [row('a1', 'S1', { method: '別の模式測定法' })]);
    const rows = t.groups.flatMap((g) => g.rows);
    expect(rows).toHaveLength(2);
    const aligned = rows.find((r) => r.cells[0]!.lines[0] !== 'この版に該当する項目なし')!;
    // 新しい版の列に、一つ前の版からの違いを付ける。系列が違う列（模式 1）との間には付けない
    expect(aligned.cells.map((c) => c.state)).toEqual(['changed', 'none', 'none']);
    const onlyOld = rows.find((r) => r !== aligned)!;
    expect(onlyOld.cells.map((c) => c.state)).toEqual(['none', 'none', 'none']);
    // 表記が一致しないだけの行は「該当なし」「削除」と言わない
    expect(onlyOld.cells[0]!.lines[0]).toBe('この版に同じ表記の項目なし');
    expect(t.notes.join('')).toMatch(/横に並ばない行が2行/);
  });

  it('uses align_key when people mapped differently worded rows', () => {
    const a = row('a3', 'S3', { component: '表記A', align_key: 'item-a' });
    const b = row('a2', 'S2', { component: '表記B', align_key: 'item-a' });
    expect(alignKey(a)).toBe(alignKey(b));
    const t = cols([a], [b], []);
    expect(t.groups.flatMap((g) => g.rows)).toHaveLength(1);
    expect(t.groups[0]!.rows[0]!.cells[0]!.state).toBe('same');
  });

  it('marks additions and removals on the newer edition', () => {
    const t = cols([row('n', 'S3', { component: '新しい項目', align_key: 'new-item' })], [row('o', 'S2', { component: '古い項目', align_key: 'old-item' })], []);
    const byName = Object.fromEntries(t.groups.flatMap((g) => g.rows).map((r) => [r.header.lines[0], r.cells[0]!.state]));
    expect(byName).toEqual({ '新しい項目': 'added', '古い項目': 'removed' });
    // ページが全構成要素を掲載していると確かめられていなければ、未掲載を削除と言わない
    const partial = cols([row('n', 'S3', { component: '新しい項目', align_key: 'new-item' })], [row('o', 'S2', { component: '古い項目', align_key: 'old-item' })], [], false);
    const p = partial.groups.flatMap((g) => g.rows);
    expect(p.map((r) => r.cells[0]!.state)).toEqual(['none', 'none']);
    expect(p.find((r) => r.header.lines[0] === '古い項目')!.cells[0]!.lines[0]).toBe('この版のページには未掲載');
    expect(partial.notes.join('')).toContain('すべて掲載しているとは確かめられていない');
    // 対応付けのない行は、片方にしかなくても追加・削除と言わない
    const u = cols([row('n', 'S3', { component: '新しい項目' })], [row('o', 'S2', { component: '古い項目' })], []);
    expect(u.groups.flatMap((g) => g.rows).map((r) => r.cells[0]!.state)).toEqual(['none', 'none']);
  });

  it('shows unpublished editions as under review instead of values', () => {
    const t = cols([row('a3', 'S3')], null, [row('a1', 'S1')]);
    const r = t.groups[0]!.rows[0]!;
    expect(r.cells[1]!.state).toBe('unavailable');
    expect(r.cells[1]!.lines.join('')).not.toMatch(/\d/);
    expect(t.notes.join('')).toContain('模式 2は監修中');
  });

  it('keeps the population with each threshold and detects a population change', () => {
    const t = cols([row('x', 'S3', { population: '模式集団A' }), row('y', 'S3', { population: '模式集団B', value: 12 })], [row('z', 'S2', { population: '模式集団C' })], []);
    const r = t.groups[0]!.rows[0]!;
    expect(r.cells[0]!.lines.join('|')).toContain('模式集団A');
    expect(r.cells[0]!.lines.join('|')).toContain('模式集団B');
    // 値が同じでも対象集団が変われば「変更」
    const u = cols([row('x', 'S3', { population: '模式集団A' })], [row('z', 'S2', { population: '模式集団C' })], []);
    expect(u.groups[0]!.rows[0]!.cells[0]!.state).toBe('changed');
  });

  it('keeps multiple age strata of one edition in the same cell', () => {
    const t = cols([row('x', 'S3', { age: '模式年齢帯1' }), row('y', 'S3', { age: '模式年齢帯2', value: 12 })], [], []);
    expect(t.groups[0]!.rows[0]!.cells[0]!.lines).toHaveLength(2);
  });
});

describe('svg text wrapping', () => {
  it('wraps Japanese text within the width and keeps latin words together where possible', () => {
    const lines = wrap('日本語の長い文章を折り返して幅に収める。Handgrip strength is measured', 200, 15);
    for (const l of lines) expect(textWidth(l, 15)).toBeLessThanOrEqual(200 + 15);
    expect(lines.join('')).toContain('Handgrip');
    expect(escapeXml('<a & "b">')).toBe('&lt;a &amp; &quot;b&quot;&gt;');
  });
});

// UI-07（2026-12-02）：食形態分類・処方適正化基準・リスク層別化まで一律「診断基準」と表示していた
describe('the use of each criteria page is shown, not a blanket "diagnostic criteria" label', () => {
  const all = REFERENCE_CLUSTERS.flatMap((c) => c.pages);
  const label = (id: string) => pageTypeLabel(all.find((p) => p.id === id)!);
  it('every criteria page declares its use', () => {
    const missing = all.filter((p) => p.type === 'criteria' && !p.criteria_kind).map((p) => p.id);
    expect(missing).toEqual([]);
    expect(all.filter((p) => p.type !== 'criteria' && p.criteria_kind)).toEqual([]);
  });
  it('diet texture classifications, prescribing criteria, risk stratification, guidelines and assessment methods are not called diagnostic criteria', () => {
    expect(label('dysphagia-diet-2021')).toBe('食形態分類');
    expect(label('dysphagia-iddsi')).toBe('食形態分類');
    expect(label('medication-beers-2023')).toBe('処方適正化基準');
    expect(label('medication-stopp-start-v3')).toBe('処方適正化基準');
    expect(label('falls-risk-stratification')).toBe('リスク層別化');
    expect(label('falls-ags-bgs-2010')).toBe('診療ガイドライン');
    expect(label('delirium-cam')).toBe('評価ツール');
    expect(label('sarcopenia-awgs-2025')).toBe('診断基準');
    expect(label('malnutrition-glim')).toBe('診断基準');
    expect(label('sarcopenia')).toBe(PAGE_TYPE_LABEL.overview);
    expect(PAGE_TYPE_LABEL.criteria).toBe('基準・分類');
  });
});

// UI-08：ある領域のページが公開されても、ほかの未公開の領域への案内（公開の目録）は消さない
describe('topic links to Reference', () => {
  const byId = (id: string) => REFERENCE_CLUSTERS.find((c) => c.id === id)!;
  it('links published pages directly and still points unpublished domains to the public catalog', () => {
    const clusters = [byId('sarcopenia'), byId('frailty'), byId('physical-function')];
    const none = topicReferenceLinks(clusters, () => []);
    expect(none.pages).toEqual([]);
    expect(none.catalog.map((c) => c.href)).toEqual(['/reference/#sarcopenia', '/reference/#frailty', '/reference/#physical-function']);
    // 挿絵リンクの図像（ThemeGlyph）を選ぶための領域ID
    expect(none.catalog.map((c) => c.id)).toEqual(['sarcopenia', 'frailty', 'physical-function']);
    const one = topicReferenceLinks(clusters, (c) => (c.id === 'sarcopenia' ? [{ path: '/reference/sarcopenia/awgs-2025/', title: 'AWGS 2025診断基準' }] : []));
    expect(one.pages.map((p) => p.path)).toEqual(['/reference/sarcopenia/awgs-2025/']);
    expect(one.catalog.map((c) => c.href)).toEqual(['/reference/#frailty', '/reference/#physical-function']);
  });
  it('labels each domain only with criteria and tools named in its own catalog (no invented names)', () => {
    for (const c of REFERENCE_CLUSTERS) {
      const text = [...c.pages.flatMap((p) => [p.title, p.intent]), ...c.criteria_sets.map((x) => x.label)].join(' ');
      expect(c.index_labels?.length ?? 0).toBeLessThanOrEqual(3);
      for (const l of c.index_labels ?? []) expect(text, `${c.id}: ${l}`).toContain(l);
      // 「・」で並べるため、名前の中に「・」を含めない
      for (const l of c.index_labels ?? []) expect(l).not.toContain('・');
      // 準備中の領域には付けない（公開版は名前と状態だけ。制作の予定・構成を書かない）
      if (c.stage === 'planned') expect(c.index_labels, c.id).toBeUndefined();
    }
    // 2026-12-11：トップから引く重要領域（準備中を含む）と、摂食嚥下の表記の統一
    const names = REFERENCE_CLUSTERS.map((c) => c.name);
    for (const n of ['診療の枠組み（5Ms・ICOPE）', 'アドバンス・ケア・プランニング', '排泄障害（尿失禁・便秘）', '感覚器（難聴・視力低下）', '摂食嚥下']) expect(names).toContain(n);
    // 「嚥下障害」単独の表記は使わない（「摂食嚥下障害」は可）
    for (const t of REFERENCE_CLUSTERS.flatMap((c) => [c.name, ...c.pages.map((p) => p.title)])) expect(t).not.toMatch(/(^|[^食])嚥下障害/);
  });
  it('points concept shortcuts at an existing page of an active domain (no duplicate page)', () => {
    for (const s of CONCEPT_SHORTCUTS) {
      const cluster = REFERENCE_CLUSTERS.find((c) => c.id === s.cluster);
      expect(cluster?.stage, s.id).toBe('active');
      expect(cluster!.pages.some((p) => p.id === s.page), s.id).toBe(true);
      expect(REFERENCE_CLUSTERS.some((c) => c.id === s.id), s.id).toBe(false);
    }
    expect(CONCEPT_SHORTCUTS.map((s) => s.name)).toContain('社会的フレイル');
  });
  it('never sends readers to the catalog of a domain that is only planned (no anchor on /reference/)', () => {
    const planned = REFERENCE_CLUSTERS.find((c) => c.stage === 'planned')!;
    expect(topicReferenceLinks([planned], () => []).catalog).toEqual([]);
  });
});
