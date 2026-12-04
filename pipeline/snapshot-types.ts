/**
 * 公開用スナップショットの形式（サイトと Work 向け接続仕様の共通契約）。
 * 版：SNAPSHOT_SCHEMA_VERSION。破壊的変更時は上げ、docs/data-spec.md を更新する。
 */
import type { PartialDate } from './dates.ts';
import type { DataStatus, EditorialStatus } from './types.ts';
import type { ConceptSourceView } from './concept/content.ts';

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
  asset_kind: 'evidence_summary' | 'topic_page' | 'article' | 'concept' | 'perspective' | 'evidence_card';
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
  created_by_kind: 'human' | 'ai' | 'system';
  updated_at: string;
  hold_reason: string | null;
  /**
   * 公開表示に同意した人のクレジット（ADR-0013）。公開中の版だけに付く。
   * author / co_author：論説の執筆者（署名済み）、reviewer：その版を承認した監修者。
   * 名前は reviewers.public_credit_allowed=true の人だけ。未設定のときは付けない（架空の監修者を作らない）。
   */
  credits?: CreditView[];
  /** 公開の履歴（人の承認を経て公開された版と日時）。公開中の版だけに付く */
  revisions?: { version_no: number; published_at: string }[];
}

export interface CreditView { role: 'author' | 'co_author' | 'reviewer'; display_name: string }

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
  /**
   * 書誌カード（ADR-0015）。public では、人が承認・公開し、いまの書誌と中身が一致するカードがあるときだけ付く。
   * 旧いスナップショットにはない（undefined）。
   */
  card?: { version_no: number; human_approved: boolean; editorial_status: EditorialStatus } | null;
  related_articles: string[];
  /**
   * 掲載日（docs/design/site-definition.md §4）：承認済みの要約または書誌カードが最初に公開された日時（ISO、UTC）。
   * 公開の履歴がないもの（未承認の試作版の研究）と、旧いスナップショットにはない。
   */
  listed_at?: string | null;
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
    concept_items: { total: number; unverified: number };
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
    counts: { evidence: number; topics: number; articles: number; concepts?: number; perspectives?: number };
    /** 生成元。公開用スナップショット（data/published）に記録する。content_hash には含めない */
    source?: 'fixture' | 'database';
  };
  evidence: EvidenceView[];
  topics: TopicView[];
  articles: AssetView[];
  /** 基本概念（定義・診断基準、ADR-0012）。本文は extra.concept。public は人の承認済みで公開中の版だけ */
  concepts: AssetView[];
  /** concepts と perspectives が引用する原典。public は公開中のページが引用するものだけ（人の利用判断が済んだもの） */
  concept_sources: ConceptSourceView[];
  /** 論説・批判的レビュー・Expert Opinion（ADR-0013）。本文は extra.perspective。public は人の承認済みで公開中の版だけ */
  perspectives: AssetView[];
  internal: InternalView | null;
}
