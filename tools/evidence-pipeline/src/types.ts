export type SourceId = "pubmed" | "crossref" | "europepmc";
export interface DateWindow {
  from: string;
  to: string;
}
export type DatePrecision = "year" | "month" | "day" | "provider_day";
export interface PartialDate {
  value: string;
  precision: DatePrecision;
  raw: string;
}
export interface Identifiers {
  pmid: string | null;
  doi: string | null;
  pmcid: string | null;
}
export interface Provenance {
  provider: SourceId;
  provider_id: string;
  url: string;
  retrieved_at: string;
  created_date: string | null;
  indexed_date: string | null;
  modified_date: string | null;
}
export interface IntegrityEvent {
  kind: "retraction" | "correction" | "expression_of_concern" | "update";
  status: "candidate";
  target: Partial<Identifiers>;
  evidence_url: string;
  relation: string;
}
export interface MetadataRecord {
  schema_version: "work-metadata/1";
  record_id: string;
  aliases: string[];
  identifiers: Identifiers;
  title_original: string;
  journal: string | null;
  publication_date: PartialDate | null;
  languages: string[];
  publication_types: string[];
  study_countries: string[]; // Never inferred from publisher/author affiliation.
  sources: Provenance[];
  integrity_events: IntegrityEvent[];
  content_access: {
    abstract_stored: false;
    full_text_stored: false;
    ai_content_permission: "not_assessed";
    license_hint: string | null;
    oa_hint: boolean | null;
  };
  editorial_state: "candidate";
}
export interface PageResult {
  source: SourceId;
  records: MetadataRecord[];
  advertised_count: number;
  retrieved_count: number;
  complete: true;
  query: string;
  query_translation: string | null;
  checked_at: string;
  pages: number;
}
export interface SourcePermission {
  source: SourceId;
  checked_on: string;
  recheck_after: string;
  documentation: string[];
  metadata: "allowed";
  abstracts: "disabled";
  full_text: "disabled";
  public_content: "disabled";
}
export interface RunState {
  schema_version: "work-state/1";
  revision: number;
  records: MetadataRecord[];
  checkpoints: Record<
    string,
    { successful_through: string; query_hash: string; completed_at: string }
  >;
}
export interface Metric {
  label: string;
  comparison: string;
  population: string;
  timepoint: string;
  measure:
    | "RR"
    | "HR"
    | "OR"
    | "IRR"
    | "rate_ratio"
    | "sHR"
    | "MD"
    | "RD"
    | "proportion"
    | "count"
    | "other";
  estimate: number;
  ci95: [number, number] | null;
  unit: string | null;
  reported_interval?: {
    confidence_level: number;
    side: "two_sided" | "lower_one_sided" | "upper_one_sided";
    lower: number | null;
    upper: number | null;
    lower_unbounded: boolean;
    upper_unbounded: boolean;
  };
  source_ref: string;
  source_locator: string;
  note: string;
}
export interface ClinicalEvidence {
  schema_version: "work-clinical/1";
  evidence_id: string;
  identifiers: Identifiers;
  title_original: string;
  title_ja: string;
  publication_year: number;
  journal: string;
  topics: string[];
  study_design: string;
  study_country: string[];
  trial_ids: string[];
  research_question: string;
  scientific_importance: string;
  pico: {
    population: string;
    intervention: string;
    comparator: string;
    outcomes: string[];
  };
  population: {
    sample_size: number;
    age: string;
    frailty: string;
    comorbidities: string;
    setting: string;
  };
  metrics: Metric[];
  interpretation: string;
  bias_and_limitations: string[];
  applicability_to_older_adults: string;
  practice_boundary: string;
  related_evidence_ids: string[];
  related_guideline_ids?: string[];
  integrity_check?: {
    status:
      "no_notice_found_in_checked_metadata" | "notice_requires_human_review";
    checked_at: string;
    checked_sources: string[];
    notice_urls: string[];
    note: string;
  };
  verification: {
    scope: "abstract_checked" | "full_text_checked";
    source_url: string;
    source_locator: string;
    checked_at: string;
    ai_checked: true;
    human_reviewer_id: null;
    human_approved_at: null;
    formal_rob_status: "not_performed";
    grade_status: "not_performed";
  };
  rights: {
    abstract_reproduced: false;
    original_summary: true;
    figure_reproduced: false;
    publication_permission: "needs_review";
  };
  editorial_state: "needs_human_review";
}
