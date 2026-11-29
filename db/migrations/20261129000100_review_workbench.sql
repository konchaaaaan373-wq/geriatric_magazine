-- 監修作業台（ADR-0010）：未確認事項と、数値・項目の照合記録。
-- 承認の強制を弱めない。追加するのは「未解決の重大な未確認事項があると承認できない」制約だけ。

BEGIN;

-- 未確認事項。研究・記事・数値・項目のいずれかに紐づく。
--   origin = work_quality_review：Work の自己検証記録（data/work-import/quality-review.json）から取り込んだもの
--   origin = auto_check         ：作業台の自動照合（記事中の数値が照合済みの結果と一致しない 等）。条件が消えると自動で閉じる
--   origin = reviewer           ：監修者・編集者が起票したもの
CREATE TABLE review_issues (
  issue_id     bigserial PRIMARY KEY,
  issue_key    text NOT NULL UNIQUE,
  evidence_id  text REFERENCES records(evidence_id),
  asset_id     text REFERENCES editorial_assets(asset_id),
  outcome_id   bigint REFERENCES outcomes(outcome_id) ON DELETE SET NULL,
  field_key    text,
  severity     text NOT NULL CHECK (severity IN ('blocking','advisory')),
  category     text NOT NULL,
  summary      text NOT NULL,
  detail       text,
  source_urls  text[] NOT NULL DEFAULT '{}',
  locator      text,
  origin       text NOT NULL CHECK (origin IN ('work_quality_review','auto_check','reviewer')),
  raised_by    text REFERENCES reviewers(reviewer_id),
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','wont_fix')),
  resolved_by  text REFERENCES reviewers(reviewer_id),
  resolved_at  timestamptz,
  resolution   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (evidence_id IS NOT NULL OR asset_id IS NOT NULL),
  CHECK (origin <> 'reviewer' OR raised_by IS NOT NULL),
  CHECK ((status = 'open') = (resolved_at IS NULL)),
  -- 人が閉じる未確認事項は、閉じた人と理由を必須にする。自動照合は条件が消えたときだけ自動で閉じる
  CHECK (status = 'open' OR origin = 'auto_check' OR (resolved_by IS NOT NULL AND resolution IS NOT NULL AND length(trim(resolution)) > 0)),
  -- 重大な事項を「対応しない」で閉じるには理由が要る（上の制約で担保）。自動照合は wont_fix にできない
  CHECK (NOT (origin = 'auto_check' AND status = 'wont_fix'))
);
CREATE INDEX review_issues_open_evidence ON review_issues (evidence_id) WHERE status = 'open';
CREATE INDEX review_issues_open_asset ON review_issues (asset_id) WHERE status = 'open';

-- 照合・修正の記録。数値や項目を人が照合・修正するたびに、前後の値を残す（outcomes / study_fields は現在値だけを持つ）
CREATE TABLE verification_events (
  verification_id bigserial PRIMARY KEY,
  evidence_id  text NOT NULL REFERENCES records(evidence_id),
  target_kind  text NOT NULL CHECK (target_kind IN ('outcome','field')),
  outcome_id   bigint REFERENCES outcomes(outcome_id) ON DELETE SET NULL,
  field_key    text,
  action       text NOT NULL CHECK (action IN ('verify','correct','mark_not_reported','unverify')),
  reviewer_id  text NOT NULL REFERENCES reviewers(reviewer_id),
  before_value jsonb NOT NULL,
  after_value  jsonb NOT NULL,
  source_url   text,
  locator      text,
  note         text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (target_kind <> 'field' OR field_key IS NOT NULL),
  -- 修正には照合した出典と位置を必須にする（どこを見て直したかを残す）
  CHECK (action <> 'correct' OR (source_url IS NOT NULL AND locator IS NOT NULL AND length(trim(locator)) > 0))
);

-- 承認の前提：その資産に紐づく事項と、対象版が根拠とする研究の事項（資産に紐づかないもの）に、
-- 未解決の重大な未確認事項がないこと。別の記事の自動照合の事項は、この資産の承認を止めない。
CREATE FUNCTION trg_review_event_blocking_issues() RETURNS trigger AS $$
DECLARE v_n integer;
BEGIN
  IF NEW.action <> 'approve' THEN RETURN NEW; END IF;
  SELECT count(*) INTO v_n FROM review_issues i
   WHERE i.status = 'open' AND i.severity = 'blocking'
     AND (i.asset_id = NEW.asset_id
          OR (i.asset_id IS NULL AND i.evidence_id IN (SELECT e.evidence_id FROM asset_version_evidence e WHERE e.version_id = NEW.version_id AND e.role IN ('primary','supports'))));
  IF v_n > 0 THEN
    RAISE EXCEPTION 'cannot approve: % open blocking review issue(s)', v_n;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER review_event_blocking_issues BEFORE INSERT ON review_events
  FOR EACH ROW EXECUTE FUNCTION trg_review_event_blocking_issues();

COMMIT;
