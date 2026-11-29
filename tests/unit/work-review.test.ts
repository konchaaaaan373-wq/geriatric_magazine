import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateReview, validateArticleManifest, reviewDecision, type QualityReview, type ArticleManifestEntry } from '../../pipeline/review/work-review.ts';
import { reviewDelta, makeReviewCheckpoint, type ReviewCheckpoint } from '../../pipeline/review/review-checkpoint.ts';
import type { ClinicalEvidence } from '../../pipeline/import/work-types.ts';
import { formatMetric } from '../../pipeline/review/review-format.ts';

const root = new URL('../../data/work-import/', import.meta.url);
const read = (f: string) => readFileSync(new URL(f, root), 'utf8');
const q = JSON.parse(read('quality-review.json')) as QualityReview;
const evidence = JSON.parse(read('clinical-evidence.json')) as ClinicalEvidence[];
const manifest = JSON.parse(read('article-manifest.json')) as ArticleManifestEntry[];
const texts = new Map(q.articles.map((a) => [a.path, read(a.path)]));
const baseline = JSON.parse(read('integrated-review-baseline.json')) as ReviewCheckpoint;

describe('review packet is provenance, never medical approval', () => {
  it('keeps all 20 studies, 32 metrics and 47 paragraphs across 6 version-2 drafts consistent', () => {
    expect(validateReview(q, evidence, texts)).toEqual([]);
    expect(validateArticleManifest(q, manifest)).toEqual([]);
    expect(q.evidence.reduce((n, r) => n + r.metric_reviews.length, 0)).toBe(32);
    expect(q.articles.reduce((n, a) => n + a.paragraphs.length, 0)).toBe(47);
    expect(q.articles.every((a) => a.version === 2)).toBe(true);
    expect(reviewDecision(q, evidence, texts).can_publish).toBe(false);
  });
  it('rejects a changed estimate or changed article even with an old review packet', () => {
    const changed = structuredClone(evidence); changed[0]!.metrics[0]!.estimate = 42;
    expect(validateReview(q, changed, texts).join()).toMatch(/Stale study|Stale or unknown metric/);
    const changedTexts = new Map(texts); changedTexts.set(q.articles[0]!.path, 'changed');
    expect(validateReview(q, evidence, changedTexts).join()).toMatch(/Stale article/);
  });
  it('detects the actual PR #2 frontmatter/manifest version mismatch', () => {
    const old = structuredClone(manifest); old[0]!.version = 1;
    expect(validateArticleManifest(q, old).join()).toMatch(/manifest\/review mismatch/);
    const oldReview = structuredClone(q); oldReview.articles[0]!.version = 1;
    expect(validateReview(oldReview, evidence, texts).join()).toMatch(/frontmatter identity\/version/);
  });
  it('rejects forged human approval, formal grading and unsafe source links', () => {
    const forged = structuredClone(q);
    (forged.evidence[0]!.human_review as { reviewer_id: string | null }).reviewer_id = 'invented';
    (forged.evidence[0] as unknown as { grade: string }).grade = 'high';
    forged.evidence[0]!.source_urls[0] = 'javascript:alert(1)';
    const errors = validateReview(forged, evidence, texts).join();
    expect(errors).toMatch(/invent human/); expect(errors).toMatch(/RoB\/GRADE/); expect(errors).toMatch(/HTTPS/);
  });
  it('retains the unresolved OPTiMISE CI discrepancy and the one-sided 97.5% interval', () => {
    const optimise = evidence.find((e) => e.identifiers.pmid === '32453368')!;
    expect(formatMetric(optimise.metrics[0]!)).toContain('97.5%片側CI 0.92〜∞');
    const changed = structuredClone(q); changed.known_unresolved_source_conflicts = [];
    expect(validateReview(changed, evidence, texts).join()).toMatch(/discrepancy must stay explicit/);
  });
  it('prioritizes 9 changed studies and 6 articles without treating unchanged work as reviewed', () => {
    const d = reviewDelta(q, evidence, texts, baseline);
    expect(d.studies.filter((x) => x.changed)).toHaveLength(9);
    expect(d.articles.filter((x) => x.changed)).toHaveLength(6);
    const next = makeReviewCheckpoint(q, evidence, texts, 'local-test');
    expect(reviewDelta(q, evidence, texts, next).studies.some((x) => x.changed)).toBe(false);
    expect(reviewDelta(q, evidence, texts, next).can_publish).toBe(false);
  });
});
