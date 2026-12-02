import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateEvidence, validateMetric } from '../../pipeline/import/work-clinical-validate.ts';
import type { ClinicalEvidence } from '../../pipeline/import/work-types.ts';
import type { MetadataRecord } from '../../pipeline/collect/types.ts';
import { metricToOutcome, studyFieldsOf, summaryOf, validateWorkImport } from '../../pipeline/import/work-clinical.ts';
import { metadataToRaw } from '../../pipeline/collect/to-raw.ts';
import { formatEstimate, formatInterval } from '../../src/lib/labels.ts';
import { realIdentifiers } from '../../scripts/verify-repo-boundary.ts';

// 研究の下書きは模式データ（架空の研究。ADR-0016）。書誌の変換は公開の書誌シード（実在の論文の書誌だけ）で確かめる
const dir = new URL('../../data/specimen/work-import/', import.meta.url);
const data = JSON.parse(readFileSync(new URL('clinical-evidence.json', dir), 'utf8')) as ClinicalEvidence[];
const meta = JSON.parse(readFileSync(new URL('curated-metadata.json', dir), 'utf8')) as MetadataRecord[];
const bibliography = (JSON.parse(readFileSync(new URL('../../data/seed/curated-bibliography-20261128.json', import.meta.url), 'utf8')) as { records: { metadata: MetadataRecord }[] }).records.map((r) => r.metadata);
const byPmid = (p: string) => data.find((r) => r.identifiers.pmid === p)!;
const NONINFERIORITY = '99900002';
const PLAIN = '99900001';

describe('work-clinical/1 data', () => {
  it('the specimen drafts are fictitious: specimen identifiers only, marked titles', () => {
    expect(realIdentifiers(JSON.stringify(data) + JSON.stringify(meta))).toEqual([]);
    for (const r of data) expect(r.title_ja.startsWith('【模式')).toBe(true);
  });
  it('all specimen drafts validate, keep numeric provenance, and carry no human approval', () => {
    expect(data).toHaveLength(5);
    for (const r of data) expect(validateEvidence(r), r.evidence_id).toEqual([]);
    expect(validateWorkImport({ clinical: data, metadata: meta })).toEqual([]);
    expect(data.filter((r) => r.verification.human_approved_at || r.verification.human_reviewer_id)).toHaveLength(0);
  });
  it('rejects malformed numbers and inconsistent intervals', () => {
    const m = data[0]!.metrics[0]!;
    expect(validateMetric({ ...m, estimate: Number.NaN }).length).toBeGreaterThan(0);
    expect(validateMetric({ ...m, ci95: [2, 1] }).length).toBeGreaterThan(0);
  });
  it('refuses to import a human approval written into the data file', () => {
    const forged = structuredClone(data);
    (forged[0]!.verification as { human_reviewer_id: string | null }).human_reviewer_id = 'someone';
    expect(validateWorkImport({ clinical: forged, metadata: meta }).join()).toMatch(/human approval cannot be imported/);
  });
});

describe('drafts whose source does not report a participant count or effect numbers', () => {
  it('accept null / [] only with a stated reason, and keep the reason instead of inventing a number', () => {
    const base = structuredClone(data[0]!);
    const noN = { ...base, population: { ...base.population, sample_size: null } } as ClinicalEvidence;
    expect(validateEvidence(noN)).toContain('Sample size is null without sample_size_note');
    const noNWithNote = { ...noN, population: { ...noN.population, sample_size_note: '抄録に参加者数の記載なし（17研究）' } } as ClinicalEvidence;
    expect(validateEvidence(noNWithNote)).toEqual([]);
    expect(studyFieldsOf(noNWithNote).find((f) => f.key === 'sample_size')?.value).toBe('抄録に参加者数の記載なし（17研究）');
    expect(validateEvidence({ ...base, population: { ...base.population, sample_size: 0 } } as ClinicalEvidence)).toContain('Invalid sample size');

    const noMetrics = { ...base, metrics: [] } as ClinicalEvidence;
    expect(validateEvidence(noMetrics)).toContain('Missing outcome metric');
    const withNote = { ...noMetrics, metrics_note: '抄録には効果量の数値がない（有意との記載のみ）' } as ClinicalEvidence;
    expect(validateEvidence(withNote)).toEqual([]);
    const body = summaryOf(withNote, 'GME-000001').body.find((b) => b.heading === '結果の読み方')!;
    expect(JSON.stringify(body)).toContain('有意との記載のみ');
  });
});

describe('confidence intervals', () => {
  it('a 97.5% one-sided (non-inferiority) interval stays one-sided with an unbounded upper limit', () => {
    const m = byPmid(NONINFERIORITY).metrics[0]!;
    expect(m.ci95).toBeNull();
    const o = metricToOutcome(m);
    expect(o).toMatchObject({ ci_level: 0.975, ci_sided: 'lower_one_sided', ci_low: 0.92, ci_high: null, ci_upper_unbounded: true });
    expect(formatInterval(o)).toBe('97.5%片側CI 0.92〜∞');
    expect(formatEstimate(o)).not.toMatch(/95%CI|98%/);
  });
  it('ordinary ci95 becomes a two-sided 95% interval', () => {
    const o = metricToOutcome(byPmid(PLAIN).metrics[0]!);
    expect(o).toMatchObject({ ci_level: 0.95, ci_sided: 'two_sided', ci_low: 1.01, ci_high: 1.1 });
    expect(formatEstimate(o)).toBe('RR 1.06（95%CI 1.01〜1.1）');
  });
  it('levels are not rounded and missing bounds are not invented', () => {
    const base = { ci_low: 1, ci_high: 2, ci_sided: 'two_sided' as const, ci_lower_unbounded: false, ci_upper_unbounded: false };
    expect(formatInterval({ ...base, ci_level: 0.9 })).toBe('90%CI 1〜2');
    expect(formatInterval({ ...base, ci_level: 0.995 })).toBe('99.5%CI 1〜2');
    expect(formatInterval({ ...base, ci_high: null, ci_level: 0.95 })).toBeNull();
    expect(formatInterval({ ci_low: null, ci_high: 3, ci_level: 0.95, ci_sided: 'upper_one_sided', ci_lower_unbounded: true, ci_upper_unbounded: false })).toBe('95%片側CI −∞〜3');
  });
  it('measures outside the common list keep their original label', () => {
    const m = { ...data[0]!.metrics[0]!, measure: 'sHR' as const, label: '死亡' };
    expect(metricToOutcome(m as never)).toMatchObject({ measure: 'other', name: '死亡（部分分布ハザード比 sHR）' });
  });
});

describe('mapping to the common schema', () => {
  it('study fields never fill country from affiliation and keep interpretations marked', () => {
    const f = studyFieldsOf(byPmid(PLAIN));
    expect(f.find((x) => x.key === 'country_of_study')).toBeUndefined();
    expect(f.find((x) => x.key === 'applicability_older_adults')?.kind).toBe('interpretation');
  });
  it('summaries are AI drafts tied to their primary evidence', () => {
    const s = summaryOf(byPmid(PLAIN), 'GME-000001');
    expect(s).toMatchObject({ assetId: 'summary-GME-000001', createdByKind: 'ai', evidence: [{ evidenceId: 'GME-000001', role: 'primary' }] });
  });
  it('merged PubMed+Crossref metadata yields PubMed vocabulary only and omits fields PubMed did not return', () => {
    const r = metadataToRaw(bibliography.find((m) => m.identifiers.pmid === '28898390')!, 'pubmed', ['cga']);
    expect(r.sourceId).toBe('DB-PUBMED');
    expect(r.publicationTypes).not.toContain('journal-article');
    expect(r.languages).toEqual(['en']);
    expect(r.authors).toBeUndefined();
    expect(r.volume).toBeUndefined();
    expect(r.pubDate).toEqual({ iso: '2017-09-12', precision: 'day' });
  });
  it('correction notices map to self-targeted candidates; older-version links keep their target', () => {
    const operam = metadataToRaw(bibliography.find((m) => m.identifiers.pmid === '34257088')!, 'pubmed');
    expect(operam.notices).toEqual([expect.objectContaining({ kind: 'correction', target: 'self', relation: 'ErratumIn' })]);
    const cga = metadataToRaw(bibliography.find((m) => m.identifiers.pmid === '28898390')!, 'pubmed');
    expect(cga.notices?.every((n) => n.kind === 'source_version_change' && n.target !== 'self')).toBe(true);
  });
});
