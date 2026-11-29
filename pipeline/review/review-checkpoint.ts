import { digest, objectDigest, type QualityReview } from './work-review.ts';
import type { ClinicalEvidence } from '../import/work-types.ts';

export interface ReviewCheckpoint {
  schema_version: 'work-review-checkpoint/1';
  source_ref: string;
  not_human_medical_approval: true;
  studies: Record<string, string>;
  articles: Record<string, { sha256: string; version: number }>;
}

/** 一致は「前回と同じ内容」の意味だけで、監修済みを意味しない。 */
export function reviewDelta(q: QualityReview, evidence: ClinicalEvidence[], texts: Map<string, string>, prior: ReviewCheckpoint) {
  if (prior.schema_version !== 'work-review-checkpoint/1' || prior.not_human_medical_approval !== true) {
    throw new Error('Unsupported review checkpoint; never import approvals');
  }
  return {
    source_ref: prior.source_ref,
    studies: evidence.map((e) => ({
      id: e.evidence_id,
      changed: prior.studies[e.evidence_id] !== objectDigest(e),
      focused: q.evidence.find((r) => r.evidence_id === e.evidence_id)?.priority === 'focused',
      sha256: objectDigest(e),
    })),
    articles: q.articles.map((a) => ({
      id: a.asset_id,
      changed: prior.articles[a.asset_id]?.sha256 !== digest(texts.get(a.path) ?? '') || prior.articles[a.asset_id]?.version !== a.version,
      version: a.version,
      sha256: digest(texts.get(a.path) ?? ''),
    })),
    can_publish: false as const,
  };
}

export function makeReviewCheckpoint(q: QualityReview, evidence: ClinicalEvidence[], texts: Map<string, string>, sourceRef: string): ReviewCheckpoint {
  return {
    schema_version: 'work-review-checkpoint/1', source_ref: sourceRef, not_human_medical_approval: true,
    studies: Object.fromEntries(evidence.map((e) => [e.evidence_id, objectDigest(e)])),
    articles: Object.fromEntries(q.articles.map((a) => [a.asset_id, { sha256: digest(texts.get(a.path) ?? ''), version: a.version }])),
  };
}
