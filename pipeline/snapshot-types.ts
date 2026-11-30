/**
 * 公開用スナップショットの形式（サイトと Work 向け接続仕様の共通契約）。
 * 版：SNAPSHOT_SCHEMA_VERSION。破壊的変更時は上げ、docs/data-spec.md を更新する。
 */
import type { PartialDate } from './dates.ts';
import type { DataStatus, EditorialStatus } from './types.ts';

export const SNAPSHOT_SCHEMA_VERSION = 1;

export type Channel = 'public' | 'preview';

export interface FieldView {
  value: unknown;
  data_status: DataStatus;
  statement_kind: 'fact' | 'interpretation';
  derived_from: string | null;
  human_verified: boolean;
}

export interface OutcomeView {
  name: string;
  comparison: string | null;
  population: string | null;
  timepoint: string | null;
  measure: string | null;
  value: number | null;
  ci_low: number | null;
  ci_high: number | null;
  /** 0〜1（例：0.95、0.975） */
  ci_level: number;
  ci_sided: 'two_sided' | 'lower_one_sided' | 'upper_one_sided';
  ci_lower_unbounded: boolean;
  ci_upper_unbounded: boolean;
  unit: string | null;
  absolute_effect: string | null;
  adjusted: boolean | null;
  data_status: DataStatus;
  human_verified: boolean;
  locator: Record<string, unknown> | null;
}

export interface AssessmentView {
  tool: string;
  tool_version: string | null;
  judgement: string | null;
  formal_status: 'formal' | 'descriptive' | 'not_performed';
}

export interface BodyBlock {
  type: 'paragraphs' | 'list' | 'questions';
  text?: string[];
  items?: string[];
}
export interface BodySectionView {
  heading: string;
  blocks: BodyBlock[];
}

export interface AssetView {
  asset_id: string;
  asset_kind: 'evidence_summary' | 'topic_page' | 'article' | 'reference_page';
  audience: 'professional' | 'public';
  slug: string;
  topic_id: string | null;
  title: string;
  dek: string | null;
  sections: BodySectionView[];
  extra: Record<string, unknown>;
  evidence_ids: string[];
  editorial_status: EditorialStatus;
  /** 人の承認を受け、現在公開中の版か */
  human_approved: boolean;
  version_no: number;
  created_by_kind: 'human' | 'ai';
  updated_at: string;
  hold_reason: string | null;
}

export interface IdentifierView {
  type: string;
  value: string;
  url: string | null;
}

export interface EvidenceView {
  evidence_id: string;
  document_type: string;
  design: { code: string; label_ja: string; basis: string } | null;
  title_original: string;
  title_ja: { text: string; status: 'ai_draft' | 'human_draft' | 'verified' | 'official' } | null;
  journal: string | null;
  journal_abbr: string | null;
  volume: string | null;
  issue: string | null;
  pages: string | null;
  authors: string[];
  author_count: number | null;
  pub_date: PartialDate | null;
  epub_date: PartialDate | null;
  languages: string[];
  publication_types: string[];
  identifiers: IdentifierView[];
  topics: string[];
  fields: Record<string, FieldView>;
  outcomes: OutcomeView[];
  assessments: AssessmentView[];
  summary: AssetView | null;
  related_articles: string[];
  integrity: { kind: string; status: string; detail: string | null; detected_at: string }[];
  retracted: boolean;
  /** 未裁定または確定の訂正・撤回・懸念表明がある（public には出さない） */
  notice_open: boolean;
  source_id: string;
  retrieved_at: string;
  record_version_hash: string;
}

export interface TopicView {
  topic_id: string;
  name_ja: string;
  name_en: string | null;
  sort_order: number;
  page: AssetView | null;
  evidence_ids: string[];
  article_ids: string[];
}

/** 基本概念の版別の基準行（ADR-0012）。研究の結果（OutcomeView）とは別物 */
export interface CriterionView {
  criterion_key: string;
  edition: string;
  role: 'definition' | 'case_finding' | 'diagnostic_component' | 'severity' | 'assessment' | 'outcome';
  component: string;
  population: string;
  age: string;
  sex: 'male' | 'female' | 'all' | 'as_reported';
  method: string;
  normalization: string;
  threshold_kind: 'numeric' | 'categorical';
  comparator: '<' | '<=' | '>' | '>=' | '=' | null;
  value: number | null;
  unit: string | null;
  note: string | null;
  /** 原文中の位置（例：Table 2） */
  locator_section: string | null;
  data_status: DataStatus;
  human_verified: boolean;
  /** 取込時に AI が確認できた範囲。人の照合ではない */
  check_scope: 'primary' | 'official_summary' | 'not_accessible';
  source: { evidence_id: string; title: string; document_type: string; identifiers: IdentifierView[]; url: string | null };
}

export interface ConceptView {
  concept_id: string;
  name_ja: string;
  name_en: string | null;
  taxonomy: 'concept' | 'syndrome' | 'assessment' | 'diagnostic_criteria';
  topic_id: string | null;
  /** 検索用の別名・略語 */
  aliases: string[];
  sort_order: number;
  page: AssetView | null;
  criteria: CriterionView[];
}

export interface InternalView {
  review_queue: { asset_id: string; asset_kind: string; title: string; editorial_status: EditorialStatus; version_no: number; hold_reason: string | null }[];
  ingestion_runs: { run_id: number; source_id: string; status: string; started_at: string; finished_at: string | null; fetched: number; inserted: number; duplicates: number; conflicts: number; error_kind: string | null }[];
  source_state: { source_id: string; last_success_window_end: string | null }[];
  sources: { source_id: string; name: string; source_type: string; country_region: string | null; priority: string | null; acquisition_gate: string; enabled: boolean; metadata_permission: string | null }[];
  integrity_events: { integrity_id: number; evidence_id: string; kind: string; status: string; detected_via: string; detected_at: string }[];
  identity_conflicts: number;
  ai_runs: { ai_run_id: number; provider: string; purpose: string; status: string; note: string | null }[];
  /** 品質の指標（O05）。古いスナップショットには無い */
  quality?: {
    issues: { blocking_open: number; advisory_open: number; closed: number };
    rights: { decided: number; pending: number };
    reviewers: { active: number; with_passphrase: number; by_role: Record<string, number> };
    verifications: number;
    approvals: number;
    last_ingestion: string | null;
  };
}

export interface Snapshot {
  meta: {
    schema_version: number;
    channel: Channel;
    generated_at: string;
    content_hash: string;
    counts: { evidence: number; topics: number; articles: number };
    /** 生成元。公開用スナップショット（data/published）に記録する。content_hash には含めない */
    source?: 'fixture' | 'database';
  };
  evidence: EvidenceView[];
  topics: TopicView[];
  articles: AssetView[];
  /** 基本概念（ADR-0012）。古いスナップショットには無い。content_hash には空でないときだけ含める */
  concepts?: ConceptView[];
  internal: InternalView | null;
}

/** content_hash の対象。concepts は空でないときだけ含める（概念がない時期のスナップショットとハッシュを変えないため） */
export function snapshotHashBody(s: Pick<Snapshot, 'evidence' | 'topics' | 'articles' | 'internal' | 'concepts'>) {
  return { evidence: s.evidence, topics: s.topics, articles: s.articles, internal: s.internal, concepts: s.concepts?.length ? s.concepts : undefined };
}
