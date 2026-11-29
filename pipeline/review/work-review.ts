import { sha256 } from '../hash.ts';
import type { ClinicalEvidence } from "../import/work-types.ts";
import { doi } from "../collect/util.ts";
export const digest = (text: string) => sha256(text);
// Existing work-quality/1 payload fingerprints use JSON.stringify, not key sorting.
export const objectDigest = (value: unknown) => digest(JSON.stringify(value));
interface HumanDraft {
  reviewer_id: null;
  approved_at: null;
}
export interface MetricReview {
  metric_index: number;
  metric_sha256: string;
  status: "matched_at_recorded_scope" | "source_discrepancy";
  source_url: string;
  locator: string;
  note: string;
}
export interface StudyReview {
  evidence_id: string;
  pmid: string;
  evidence_sha256: string;
  review_kind: "self_verification";
  source_scope: string;
  checked_sections: string[];
  source_urls: string[];
  method_checks: {
    population_and_allocation: string;
    estimand_and_analysis: string;
    limits_and_applicability: string;
  };
  metric_reviews: MetricReview[];
  findings: {
    id: string;
    severity: string;
    observation: string;
    action: string;
    source_urls?: string[];
  }[];
  priority: "focused" | "routine";
  rights: {
    license_label: string;
    license_url: string | null;
    license_source_url: string;
    source_doi: string;
    basis: string;
    content_version: string | null;
    fulltext_access_is_not_reuse_permission: true;
    fulltext_storage: string;
    external_ai_submission: string;
    original_fact_summary: string;
    verbatim_translation_or_figure_reuse: string;
    publication_permission: "needs_review";
    condition: string;
  };
  human_review: HumanDraft;
  formal_risk_of_bias: "not_performed";
  grade: "not_performed";
  publication_state: "needs_human_review";
}
export interface ArticleReview {
  asset_id: string;
  path: string;
  version: number;
  content_sha256: string;
  review_kind: "self_verification";
  audience: string;
  evidence_ids: string[];
  paragraphs: {
    paragraph_index: number;
    sha256: string;
    text: string;
    kind: string;
    evidence_ids: string[];
    source_locators: {
      evidence_id: string;
      url: string;
      sections: string[];
      note: string;
    }[];
    basis: string;
  }[];
  human_review: HumanDraft;
  publication_state: "needs_human_review";
}
export interface QualityReview {
  schema_version: "work-quality/1";
  checked_on: string;
  review_kind: "self_verification";
  not_human_medical_approval: true;
  evidence: StudyReview[];
  articles: ArticleReview[];
  known_unresolved_source_conflicts: string[];
  source_policy_urls: string[];
}
export interface ArticleManifestEntry {
  asset_id: string; path: string; version: number; evidence_ids: string[];
  review_state: string; human_reviewer_id: null; rights: string;
}

export function validateArticleManifest(q: QualityReview, manifest: ArticleManifestEntry[]): string[] {
  const errors: string[] = [];
  if (manifest.length !== q.articles.length || new Set(manifest.map((a) => a.asset_id)).size !== manifest.length) errors.push('Article manifest scope/identity mismatch');
  for (const a of q.articles) {
    const m = manifest.find((x) => x.asset_id === a.asset_id);
    if (!m || m.path !== a.path || m.version !== a.version || JSON.stringify(m.evidence_ids) !== JSON.stringify(a.evidence_ids)) errors.push('Article manifest/review mismatch ' + a.asset_id);
    if (m && (m.human_reviewer_id !== null || m.review_state !== 'needs_human_review' || m.rights !== 'needs_review')) errors.push('Article manifest must remain unapproved');
  }
  return errors;
}

export function safeArticlePath(path: string): boolean {
  return /^articles\/(?:clinician|public)\/[a-z0-9-]+\.md$/.test(path);
}

function isSourceUrl(value: string): boolean {
  try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password; } catch { return false; }
}
/** Review files are evidence for an editor, never an approval credential. */
export function validateReview(
  q: QualityReview,
  evidence: ClinicalEvidence[],
  articles: Map<string, string>,
): string[] {
  const errors: string[] = [];
  const urls = [
    ...q.source_policy_urls,
    ...q.evidence.flatMap((r) => [...r.source_urls, r.rights.license_source_url, ...(r.rights.license_url ? [r.rights.license_url] : []), ...r.metric_reviews.map((m) => m.source_url)]),
    ...q.articles.flatMap((a) => a.paragraphs.flatMap((p) => p.source_locators.map((s) => s.url))),
  ];
  if (urls.some((url) => !isSourceUrl(url))) errors.push('Review links must use HTTPS source URLs without credentials');
  if (
    q.schema_version !== "work-quality/1" ||
    q.review_kind !== "self_verification" ||
    q.not_human_medical_approval !== true
  )
    errors.push(
      "Review origin must remain AI self-verification, not independent or human approval",
    );
  if (
    q.evidence.length !== evidence.length ||
    q.evidence.length !== 20 ||
    q.articles.length !== 6
  )
    errors.push("The existing 20-study / six-article scope changed");
  const seen = new Set<string>();
  for (const r of q.evidence) {
    if (seen.has(r.evidence_id)) errors.push("Duplicate review ID");
    seen.add(r.evidence_id);
    const e = evidence.find((x) => x.evidence_id === r.evidence_id);
    if (!e) {
      errors.push("Unknown study " + r.evidence_id);
      continue;
    }
    if (objectDigest(e) !== r.evidence_sha256)
      errors.push("Stale study review " + r.evidence_id);
    if (
      r.pmid !== e.identifiers.pmid ||
      doi(r.rights.source_doi) !== doi(e.identifiers.doi)
    )
      errors.push("Rights or study identity mismatch " + r.evidence_id);
    if (
      r.review_kind !== "self_verification" ||
      r.human_review.reviewer_id !== null ||
      r.human_review.approved_at !== null ||
      r.publication_state !== "needs_human_review" ||
      r.rights.publication_permission !== "needs_review"
    )
      errors.push("Review file must not invent human/rights approval");
    if (
      r.formal_risk_of_bias !== "not_performed" ||
      r.grade !== "not_performed"
    )
      errors.push("Informal rechecking cannot become formal RoB/GRADE");
    if (!r.checked_sections.length || !r.source_urls.length)
      errors.push("Study scope or source missing");
    if (r.metric_reviews.length !== e.metrics.length)
      errors.push("Incomplete metric review " + r.evidence_id);
    const indices = new Set<number>();
    for (const m of r.metric_reviews) {
      if (indices.has(m.metric_index)) errors.push("Duplicate metric review");
      indices.add(m.metric_index);
      if (
        !e.metrics[m.metric_index] ||
        m.metric_sha256 !== objectDigest(e.metrics[m.metric_index])
      )
        errors.push("Stale or unknown metric");
      if (!m.locator || !m.source_url.startsWith("https://"))
        errors.push("Metric source missing");
    }
  }
  const seenArticles = new Set<string>();
  for (const a of q.articles) {
    if (!safeArticlePath(a.path)) errors.push('Unsafe article path');
    if (seenArticles.has(a.asset_id)) errors.push("Duplicate article review");
    seenArticles.add(a.asset_id);
    const text = articles.get(a.path);
    const front = text?.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1] ?? '';
    const version = Number(front.match(/^version:\s*(\d+)\s*$/m)?.[1]);
    const id = front.match(/^article_id:\s*(\S+)\s*$/m)?.[1];
    if (version !== a.version || id !== a.asset_id) errors.push("Article frontmatter identity/version mismatch " + a.asset_id);
    if (text === undefined || digest(text) !== a.content_sha256)
      errors.push("Stale article review " + a.asset_id);
    if (
      a.review_kind !== "self_verification" ||
      a.human_review.reviewer_id !== null ||
      a.human_review.approved_at !== null ||
      a.publication_state !== "needs_human_review"
    )
      errors.push("Article must remain pending human review");
    for (const para of a.paragraphs) {
      if (digest(para.text) !== para.sha256 || !text?.includes(para.text))
        errors.push("Paragraph changed or absent from article");
      if (
        !para.evidence_ids.length ||
        para.evidence_ids.some((id) => !seen.has(id))
      )
        errors.push("Paragraph source identity missing");
      if (
        !para.source_locators.length ||
        para.source_locators.some(
          (x) => !para.evidence_ids.includes(x.evidence_id),
        )
      )
        errors.push("Paragraph locator missing or mismatched");
    }
  }
  const optimise = q.evidence.find((x) => x.pmid === "32453368");
  if (
    !optimise?.metric_reviews.some(
      (x) => x.metric_index === 1 && x.status === "source_discrepancy",
    ) ||
    !q.known_unresolved_source_conflicts.includes("Q-OPT-CI")
  )
    errors.push(
      "Known abstract/body CI discrepancy must stay explicit until adjudicated",
    );
  return errors;
}
export function reviewDecision(
  q: QualityReview,
  evidence: ClinicalEvidence[],
  articles: Map<string, string>,
) {
  const errors = validateReview(q, evidence, articles);
  return {
    integrity_ok: errors.length === 0,
    errors,
    can_publish: false as const,
    reason:
      "A review packet does not provide authenticated human medical or rights approval.",
  };
}
