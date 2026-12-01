/** 臨床データの受渡し形式 work-clinical/1（AI補助で原文照合した下書き。人の監修を含まない）。 */
import type { Identifiers } from "../collect/types.ts";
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
    | "SMD"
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
    /** 参加者数。抄録・原著に記載がないときは null にし、sample_size_note に理由を書く（研究数などで代用しない） */
    sample_size: number | null;
    sample_size_note?: string;
    age: string;
    frailty: string;
    comorbidities: string;
    setting: string;
  };
  /** 効果量。原著に数値がないとき（「有意」との記述だけ、範囲だけ等）は [] にし、metrics_note に理由を書く */
  metrics: Metric[];
  metrics_note?: string;
  interpretation: string;
  bias_and_limitations: string[];
  applicability_to_older_adults: string;
  practice_boundary: string;
  related_evidence_ids: string[];
  related_guideline_ids?: string[];
  integrity_check?: {
    status:
      "no_notice_found_in_checked_metadata" | "notice_requires_human_review" | "not_checked";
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
