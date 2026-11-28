-- 老年医学マガジン：エビデンス・記事・承認履歴の正本スキーマ（初版）
-- 方針：標準SQL中心。PostgreSQL固有機能は enum 相当の CHECK、jsonb、部分インデックス、トリガに限定する。
-- 原文・研究記録・編集記事を分離し、人の承認と公開状態をDBの制約で守る。

BEGIN;

-- ---------------------------------------------------------------
-- 人（レビュー担当者）。AIはここに登録できない。
-- ---------------------------------------------------------------
CREATE TABLE reviewers (
  reviewer_id   text PRIMARY KEY,
  display_name  text NOT NULL,
  actor_kind    text NOT NULL DEFAULT 'human' CHECK (actor_kind = 'human'),
  roles         text[] NOT NULL DEFAULT '{}',
  -- 監修者として公開表示してよいか。本人同意・所属確認が済むまで false。
  public_credit_allowed boolean NOT NULL DEFAULT false,
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------
-- 情報源と利用権限（Phase 1 情報源マスター由来。既定ですべて無効）
-- ---------------------------------------------------------------
CREATE TABLE sources (
  source_id          text PRIMARY KEY,
  name               text NOT NULL,
  country_region     text,
  source_type        text NOT NULL,
  priority           text CHECK (priority IN ('P0','P1','P2')),
  acquisition_gate   text NOT NULL,            -- 説明文字列。許可フラグではない
  verification_level text,
  terms_url          text,
  source_url         text,
  verified_at        date,
  enabled            boolean NOT NULL DEFAULT false,
  config_version     integer NOT NULL DEFAULT 1,
  enabled_by         text REFERENCES reviewers(reviewer_id),
  enabled_at         timestamptz,
  notes              text,
  CHECK (enabled = false OR (enabled_by IS NOT NULL AND enabled_at IS NOT NULL))
);

CREATE TABLE source_permissions (
  source_id     text NOT NULL REFERENCES sources(source_id),
  data_kind     text NOT NULL CHECK (data_kind IN ('identifier','metadata','abstract','fulltext','figure')),
  acquire       text NOT NULL DEFAULT 'unknown' CHECK (acquire IN ('unknown','denied','conditional','allowed')),
  store         text NOT NULL DEFAULT 'unknown' CHECK (store   IN ('unknown','denied','conditional','allowed')),
  ai_process    text NOT NULL DEFAULT 'unknown' CHECK (ai_process IN ('unknown','denied','conditional','allowed')),
  publish       text NOT NULL DEFAULT 'unknown' CHECK (publish IN ('unknown','denied','conditional','allowed')),
  max_retention interval,                      -- 例：J-STAGE API 由来は 24 時間未満
  evidence_url  text,
  expires_at    date,
  approved_by   text REFERENCES reviewers(reviewer_id),
  approved_at   timestamptz,
  PRIMARY KEY (source_id, data_kind)
);

-- ---------------------------------------------------------------
-- 収集実行。source 単位で同時に1件だけ running を許す（排他）。
-- ---------------------------------------------------------------
CREATE TABLE ingestion_runs (
  run_id          bigserial PRIMARY KEY,
  source_id       text NOT NULL REFERENCES sources(source_id),
  query_version   text NOT NULL,
  window_start    timestamptz NOT NULL,
  window_end      timestamptz NOT NULL,
  started_at      timestamptz NOT NULL DEFAULT now(),
  finished_at     timestamptz,
  status          text NOT NULL DEFAULT 'running' CHECK (status IN ('running','succeeded','partial','failed')),
  expected_count  integer,
  fetched_count   integer NOT NULL DEFAULT 0,
  inserted_count  integer NOT NULL DEFAULT 0,
  duplicate_count integer NOT NULL DEFAULT 0,
  conflict_count  integer NOT NULL DEFAULT 0,
  error_kind      text CHECK (error_kind IN ('rate_limited','timeout','server_error','auth','parse','truncated','permission','other')),
  error_detail    text,
  cursor          jsonb,
  CHECK (window_end > window_start)
);
CREATE UNIQUE INDEX ingestion_one_running_per_source ON ingestion_runs (source_id) WHERE status = 'running';

-- 取得元ごとの最終成功地点。未完の run では更新しない。
CREATE TABLE source_state (
  source_id               text PRIMARY KEY REFERENCES sources(source_id),
  last_success_window_end timestamptz,
  last_success_run_id     bigint REFERENCES ingestion_runs(run_id),
  updated_at              timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------
-- 原文（書誌）レコード。evidence_id は内部で不変・再利用しない。
-- ---------------------------------------------------------------
CREATE SEQUENCE evidence_seq START 1;

CREATE TABLE records (
  evidence_id        text PRIMARY KEY DEFAULT ('GME-' || lpad(nextval('evidence_seq')::text, 6, '0')),
  document_type      text NOT NULL CHECK (document_type IN ('journal_article','guideline','consensus','preprint','trial_registration','report','other')),
  title_original     text NOT NULL,
  title_language     text,
  journal            text,
  journal_abbr       text,
  volume             text,
  issue              text,
  pages              text,
  authors            text[] NOT NULL DEFAULT '{}',
  author_count       integer,
  publication_types  text[] NOT NULL DEFAULT '{}',   -- 取得元の分類（PubMed publication type 等）をそのまま保持
  pub_date           date,
  pub_date_precision text CHECK (pub_date_precision IN ('year','month','day')),
  epub_date          date,
  epub_date_precision text CHECK (epub_date_precision IN ('year','month','day')),
  languages          text[] NOT NULL DEFAULT '{}',
  access_status      text NOT NULL DEFAULT 'not_verified' CHECK (access_status IN ('open','subscription','mixed','not_accessible','not_verified')),
  license_status     text NOT NULL DEFAULT 'not_verified',
  created_at         timestamptz NOT NULL DEFAULT now(),
  created_by_run     bigint REFERENCES ingestion_runs(run_id)
);

CREATE TABLE identifiers (
  evidence_id      text NOT NULL REFERENCES records(evidence_id),
  id_type          text NOT NULL CHECK (id_type IN ('doi','pmid','pmcid','nct','jrct','isrctn','url','other')),
  value_normalized text NOT NULL,
  value_raw        text NOT NULL,
  source_id        text REFERENCES sources(source_id),
  asserted_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id_type, value_normalized)       -- 同じ識別子は一つの evidence_id にしか属さない
);
CREATE INDEX identifiers_by_evidence ON identifiers (evidence_id);

-- 識別子が食い違う候補（DOIは既存A、PMIDは既存B 等）。自動統合しない。
CREATE TABLE identity_conflicts (
  conflict_id   bigserial PRIMARY KEY,
  run_id        bigint REFERENCES ingestion_runs(run_id),
  candidate     jsonb NOT NULL,
  matched_ids   text[] NOT NULL,
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved_same','resolved_distinct')),
  resolved_by   text REFERENCES reviewers(reviewer_id),
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- 原文版（取得ごとの来歴）。保存が許される項目だけを metadata に入れる。
CREATE TABLE record_versions (
  version_id      bigserial PRIMARY KEY,
  evidence_id     text NOT NULL REFERENCES records(evidence_id),
  source_id       text NOT NULL REFERENCES sources(source_id),
  run_id          bigint REFERENCES ingestion_runs(run_id),
  retrieved_at    timestamptz NOT NULL,
  content_hash    text NOT NULL,
  change_kind     text NOT NULL CHECK (change_kind IN ('initial','metadata_update','correction','retraction_notice','new_version')),
  metadata        jsonb NOT NULL,
  delete_after    timestamptz,                -- 保存期限付き取得元（TTL）
  is_current      boolean NOT NULL DEFAULT true,
  UNIQUE (evidence_id, source_id, content_hash)
);
CREATE UNIQUE INDEX record_versions_one_current ON record_versions (evidence_id, source_id) WHERE is_current;

-- 同一試験・複数報告・プレプリント/正式版の関係
CREATE TABLE record_relations (
  from_evidence_id text NOT NULL REFERENCES records(evidence_id),
  to_evidence_id   text NOT NULL REFERENCES records(evidence_id),
  relation         text NOT NULL CHECK (relation IN ('same_trial','preprint_of','secondary_analysis_of','update_of','correction_of','retraction_of','companion')),
  status           text NOT NULL DEFAULT 'candidate' CHECK (status IN ('candidate','confirmed')),
  PRIMARY KEY (from_evidence_id, to_evidence_id, relation),
  CHECK (from_evidence_id <> to_evidence_id)
);

-- ---------------------------------------------------------------
-- 研究記録（構造化）。値ごとに状態と根拠位置を持つ。欠損をAIで補完しない。
-- ---------------------------------------------------------------
CREATE TABLE study_fields (
  evidence_id        text NOT NULL REFERENCES records(evidence_id),
  field_key          text NOT NULL CHECK (field_key IN (
                        'study_design','question','population','intervention','comparison','setting',
                        'country_of_study','sample_size','age_distribution','frailty','adl_function','cognition',
                        'comorbidity','followup','limitations','applicability_older_adults','academic_significance',
                        'funding_coi')),
  value              jsonb,
  statement_kind     text NOT NULL DEFAULT 'fact' CHECK (statement_kind IN ('fact','interpretation')),
  data_status        text NOT NULL CHECK (data_status IN ('reported','not_reported','not_applicable','not_verified','not_accessible')),
  derived_from       text,                       -- 例：'pubmed_publication_type'
  source_version_id  bigint REFERENCES record_versions(version_id),
  locator            jsonb,                      -- {section, page, table}
  extracted_by_kind  text CHECK (extracted_by_kind IN ('human','ai','rule')),
  ai_run_id          bigint,
  verified_by        text REFERENCES reviewers(reviewer_id),
  verified_at        timestamptz,
  PRIMARY KEY (evidence_id, field_key),
  CHECK (data_status <> 'reported' OR value IS NOT NULL),
  CHECK ((verified_by IS NULL) = (verified_at IS NULL))
);

CREATE TABLE outcomes (
  outcome_id         bigserial PRIMARY KEY,
  evidence_id        text NOT NULL REFERENCES records(evidence_id),
  name               text NOT NULL,
  comparison         text,
  population         text,
  timepoint          text,
  measure            text CHECK (measure IN ('RR','OR','HR','RD','MD','SMD','IRR','NNT','proportion','other')),
  value              numeric,
  ci_low             numeric,
  ci_high            numeric,
  ci_level           numeric NOT NULL DEFAULT 0.95,
  unit               text,
  n_intervention     integer,
  n_control          integer,
  adjusted           boolean,
  absolute_effect    text,
  data_status        text NOT NULL CHECK (data_status IN ('reported','not_reported','not_applicable','not_verified','not_accessible')),
  source_version_id  bigint REFERENCES record_versions(version_id),
  locator            jsonb,
  extracted_by_kind  text CHECK (extracted_by_kind IN ('human','ai','rule')),
  verified_by        text REFERENCES reviewers(reviewer_id),
  verified_at        timestamptz,
  CHECK (ci_low IS NULL OR ci_high IS NULL OR ci_low <= ci_high),
  CHECK (data_status <> 'reported' OR value IS NOT NULL)
);

CREATE TABLE assessments (
  assessment_id  bigserial PRIMARY KEY,
  evidence_id    text NOT NULL REFERENCES records(evidence_id),
  outcome_id     bigint REFERENCES outcomes(outcome_id),
  tool           text NOT NULL CHECK (tool IN ('rob2','robins_i','robins_i_v2','amstar2','robis','agree2','grade','descriptive')),
  tool_version   text,
  judgement      text,
  rationale      text,
  formal_status  text NOT NULL CHECK (formal_status IN ('formal','descriptive','not_performed')),
  assessor_id    text REFERENCES reviewers(reviewer_id),
  assessed_at    timestamptz,
  CHECK (formal_status = 'not_performed' OR assessor_id IS NOT NULL)
);

-- ---------------------------------------------------------------
-- テーマ
-- ---------------------------------------------------------------
CREATE TABLE topics (
  topic_id    text PRIMARY KEY,               -- URL スラッグ
  name_ja     text NOT NULL,
  name_en     text,
  sort_order  integer NOT NULL DEFAULT 100
);

CREATE TABLE record_topics (
  evidence_id text NOT NULL REFERENCES records(evidence_id),
  topic_id    text NOT NULL REFERENCES topics(topic_id),
  assigned_by_kind text NOT NULL CHECK (assigned_by_kind IN ('human','ai','rule')),
  PRIMARY KEY (evidence_id, topic_id)
);

-- ---------------------------------------------------------------
-- AI 実行の監査（交換可能な境界の記録）
-- ---------------------------------------------------------------
CREATE TABLE ai_runs (
  ai_run_id     bigserial PRIMARY KEY,
  provider      text NOT NULL,
  model         text NOT NULL,
  purpose       text NOT NULL CHECK (purpose IN ('translate_title','structure_extract','draft_summary','draft_article','triage','qa')),
  input_hash    text NOT NULL,
  input_source_kinds text[] NOT NULL DEFAULT '{}',  -- 送信した data_kind（権限照合の証跡）
  status        text NOT NULL CHECK (status IN ('succeeded','failed','blocked_budget','blocked_permission','manual_session')),
  cost_estimate_usd numeric,
  created_at    timestamptz NOT NULL DEFAULT now(),
  note          text
);
ALTER TABLE study_fields ADD CONSTRAINT study_fields_ai_run_fk FOREIGN KEY (ai_run_id) REFERENCES ai_runs(ai_run_id);

-- 書誌の訳題（原文と翻訳を分ける）
CREATE TABLE record_translations (
  evidence_id   text NOT NULL REFERENCES records(evidence_id),
  field         text NOT NULL CHECK (field IN ('title')),
  language      text NOT NULL,
  text          text NOT NULL,
  status        text NOT NULL CHECK (status IN ('ai_draft','human_draft','verified','official')),
  ai_run_id     bigint REFERENCES ai_runs(ai_run_id),
  verified_by   text REFERENCES reviewers(reviewer_id),
  verified_at   timestamptz,
  PRIMARY KEY (evidence_id, field, language),
  CHECK (status <> 'verified' OR verified_by IS NOT NULL)
);

-- ---------------------------------------------------------------
-- 編集資産（記事・要約・テーマ本文）と版
-- ---------------------------------------------------------------
CREATE TABLE editorial_assets (
  asset_id         text PRIMARY KEY,
  asset_kind       text NOT NULL CHECK (asset_kind IN ('evidence_summary','topic_page','article')),
  audience         text NOT NULL CHECK (audience IN ('professional','public')),
  language         text NOT NULL DEFAULT 'ja',
  slug             text NOT NULL,
  topic_id         text REFERENCES topics(topic_id),
  primary_evidence_id text REFERENCES records(evidence_id),
  editorial_status text NOT NULL DEFAULT 'draft' CHECK (editorial_status IN (
                     'candidate','excluded','draft','in_review','changes_requested','approved','published','needs_recheck','archived')),
  current_version_id bigint,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (asset_kind, language, slug)
);

CREATE TABLE asset_versions (
  version_id     bigserial PRIMARY KEY,
  asset_id       text NOT NULL REFERENCES editorial_assets(asset_id),
  version_no     integer NOT NULL,
  title          text NOT NULL,
  dek            text,
  body           jsonb NOT NULL,                -- 構造化本文（セクション配列）
  content_hash   text NOT NULL,
  created_by_kind text NOT NULL CHECK (created_by_kind IN ('human','ai')),
  ai_run_id      bigint REFERENCES ai_runs(ai_run_id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (asset_id, version_no)
);
ALTER TABLE editorial_assets ADD CONSTRAINT editorial_assets_current_version_fk
  FOREIGN KEY (current_version_id) REFERENCES asset_versions(version_id) DEFERRABLE INITIALLY DEFERRED;

-- 記事版が根拠とした原文版（原文版と記事版の対応）
CREATE TABLE asset_version_evidence (
  version_id         bigint NOT NULL REFERENCES asset_versions(version_id),
  evidence_id        text NOT NULL REFERENCES records(evidence_id),
  record_version_id  bigint REFERENCES record_versions(version_id),
  role               text NOT NULL DEFAULT 'supports' CHECK (role IN ('primary','supports','context')),
  PRIMARY KEY (version_id, evidence_id)
);

-- 人のレビュー記録。reviewer_id は reviewers（人のみ）を参照する。
CREATE TABLE review_events (
  review_id      bigserial PRIMARY KEY,
  asset_id       text NOT NULL REFERENCES editorial_assets(asset_id),
  version_id     bigint NOT NULL REFERENCES asset_versions(version_id),
  content_hash   text NOT NULL,
  reviewer_id    text NOT NULL REFERENCES reviewers(reviewer_id),
  action         text NOT NULL CHECK (action IN ('approve','request_changes','comment','exclude')),
  checklist      jsonb NOT NULL DEFAULT '{}',   -- 原文照合・数値照合・用語・適用範囲 等
  note           text,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE publication_events (
  publication_id bigserial PRIMARY KEY,
  asset_id       text NOT NULL REFERENCES editorial_assets(asset_id),
  version_id     bigint REFERENCES asset_versions(version_id),
  action         text NOT NULL CHECK (action IN ('publish','unpublish','emergency_unpublish')),
  actor_id       text NOT NULL REFERENCES reviewers(reviewer_id),
  reason         text,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- 訂正・撤回・懸念表明・指南改訂
CREATE TABLE integrity_events (
  integrity_id   bigserial PRIMARY KEY,
  evidence_id    text NOT NULL REFERENCES records(evidence_id),
  kind           text NOT NULL CHECK (kind IN ('correction','retraction','expression_of_concern','guideline_replaced','source_version_change')),
  detected_via   text NOT NULL,                 -- 'crossref','retraction_watch','pubmed','publisher','reader_report','manual'
  status         text NOT NULL DEFAULT 'candidate' CHECK (status IN ('candidate','confirmed','dismissed','resolved')),
  detail         text,
  detected_at    timestamptz NOT NULL DEFAULT now(),
  confirmed_by   text REFERENCES reviewers(reviewer_id),
  confirmed_at   timestamptz,
  CHECK (status NOT IN ('confirmed','resolved') OR confirmed_by IS NOT NULL)
);

CREATE TABLE audit_events (
  audit_id    bigserial PRIMARY KEY,
  actor       text NOT NULL,                    -- reviewer_id / 'pipeline' / 'ai:<run>'
  action      text NOT NULL,
  target      text,
  detail      jsonb NOT NULL DEFAULT '{}',      -- 制限付き本文やキーを入れない
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- 公開用スナップショットの履歴（差分がなければ再デプロイしない）
CREATE TABLE snapshots (
  snapshot_id   bigserial PRIMARY KEY,
  channel       text NOT NULL CHECK (channel IN ('public','preview')),
  content_hash  text NOT NULL,
  item_counts   jsonb NOT NULL,
  changed       boolean NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

COMMIT;
