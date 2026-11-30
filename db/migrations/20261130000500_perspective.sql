-- Perspective（論説・批判的レビュー・Expert Opinion）を編集資産として扱う（ADR-0013）。
-- 既存の版・承認・公開の仕組み（asset_versions / review_events / publication_events とそのトリガ）をそのまま使い、
-- 承認・公開のゲートを「強める」規則だけを足す。既存のトリガは弱めない。
--
--   - 文ごとの主張の種類（事実／研究結果／基準・指針の記載／編集部の解釈／仮説／執筆者の意見）を必須にし、
--     事実・研究結果・基準の記載には出典（研究または登録済みの原典）を必須にする
--   - 署名は「編集部」か「実在の執筆者」。執筆者の意見（expert_opinion）は実在の執筆者の署名のときだけ書ける
--   - 実在の執筆者の論説は、人が作成した版であること・執筆者全員が有効な人のレビュアーで公開表示に同意していること・
--     その版の内容（content_hash）に執筆者全員が署名していることを、承認・公開の前に DB が確かめる
--     （AI の下書きを、そのまま実在の専門家の意見として公開できない）
--   - 引用する原典の利用判断の取り消し・同一性の変更で、論説も保留する（基本概念と同じ）
BEGIN;

ALTER TABLE editorial_assets DROP CONSTRAINT editorial_assets_asset_kind_check;
ALTER TABLE editorial_assets ADD CONSTRAINT editorial_assets_asset_kind_check
  CHECK (asset_kind IN ('evidence_summary','topic_page','article','concept','perspective'));

-- ---------------------------------------------------------------
-- 執筆者の署名（追記のみ）
-- ---------------------------------------------------------------
CREATE TABLE perspective_signoffs (
  signoff_id   bigserial PRIMARY KEY,
  asset_id     text NOT NULL REFERENCES editorial_assets(asset_id),
  version_id   bigint NOT NULL REFERENCES asset_versions(version_id),
  reviewer_id  text NOT NULL REFERENCES reviewers(reviewer_id),
  content_hash text NOT NULL,              -- DB が対象版から入れる（アプリの値は使わない）
  statement    text NOT NULL CHECK (btrim(statement) <> ''),
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (version_id, reviewer_id)
);

CREATE FUNCTION trg_perspective_signoff() RETURNS trigger AS $$
DECLARE v_body jsonb; v_hash text; v_kind text; v_current bigint; v_by text; v_credit boolean;
BEGIN
  PERFORM require_active_reviewer(NEW.reviewer_id, 'signing a perspective');
  SELECT v.body, v.content_hash, a.asset_kind, a.current_version_id INTO v_body, v_hash, v_kind, v_current
    FROM asset_versions v JOIN editorial_assets a ON a.asset_id = v.asset_id
   WHERE v.version_id = NEW.version_id AND v.asset_id = NEW.asset_id;
  IF v_body IS NULL THEN RAISE EXCEPTION 'version % does not belong to asset %', NEW.version_id, NEW.asset_id; END IF;
  IF v_kind <> 'perspective' THEN RAISE EXCEPTION 'sign-offs are only for perspectives'; END IF;
  IF v_current <> NEW.version_id THEN RAISE EXCEPTION 'only the current version can be signed'; END IF;
  v_by := v_body #>> '{extra,perspective,byline,kind}';
  IF v_by IS DISTINCT FROM 'named_authors' THEN RAISE EXCEPTION 'only perspectives signed by named authors take author sign-offs'; END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_path_query(v_body, '$.extra.perspective.byline.authors[*]') a WHERE a ->> 'reviewer_id' = NEW.reviewer_id) THEN
    RAISE EXCEPTION 'reviewer % is not an author of this version', NEW.reviewer_id;
  END IF;
  SELECT public_credit_allowed INTO v_credit FROM reviewers WHERE reviewer_id = NEW.reviewer_id;
  IF NOT v_credit THEN RAISE EXCEPTION 'author % has not agreed to be credited publicly', NEW.reviewer_id; END IF;
  NEW.content_hash := v_hash;
  NEW.created_at := clock_timestamp();
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER perspective_signoff_guard BEFORE INSERT ON perspective_signoffs
  FOR EACH ROW EXECUTE FUNCTION trg_perspective_signoff();

CREATE FUNCTION trg_perspective_signoff_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'perspective sign-offs are append-only';
END $$ LANGUAGE plpgsql;

CREATE TRIGGER perspective_signoff_append_only BEFORE UPDATE OR DELETE ON perspective_signoffs
  FOR EACH ROW EXECUTE FUNCTION trg_perspective_signoff_immutable();

-- ---------------------------------------------------------------
-- 承認・公開の前提（空なら可）
-- ---------------------------------------------------------------
CREATE FUNCTION perspective_blockers(p_asset text, p_version bigint) RETURNS TABLE (kind text, ref text, detail text) AS $$
  WITH v AS (
    SELECT body #> '{extra,perspective}' AS c, content_hash, created_by_kind FROM asset_versions WHERE version_id = p_version AND asset_id = p_asset
  ),
  meta AS (
    SELECT c, content_hash, created_by_kind, c #>> '{byline,kind}' AS byline, c ->> 'format' AS format FROM v WHERE c IS NOT NULL
  ),
  st AS (SELECT s FROM meta, jsonb_path_query(meta.c, '$.sections[*].statements[*]') s),
  au AS (SELECT a ->> 'reviewer_id' AS rid FROM meta, jsonb_path_query(meta.c, '$.byline.authors[*]') a),
  ct AS (SELECT st.s ->> 'id' AS sid, x FROM st, jsonb_path_query(st.s, '$.citations[*]') x)
  SELECT 'missing', p_asset, 'body.extra.perspective is missing' WHERE NOT EXISTS (SELECT 1 FROM meta)
  UNION ALL
  SELECT 'empty', p_asset, 'the version has no statements' FROM meta WHERE NOT EXISTS (SELECT 1 FROM st)
  UNION ALL
  SELECT 'byline', p_asset, 'byline must be editorial_board or named_authors' FROM meta WHERE byline IS NULL OR byline NOT IN ('editorial_board','named_authors')
  UNION ALL
  SELECT 'format', p_asset, 'unknown format' FROM meta WHERE format IS NULL OR format NOT IN ('critical_review','editorial','expert_opinion','hot_topic')
  UNION ALL
  SELECT 'expert_format_without_author', p_asset, 'Expert Opinion requires named authors' FROM meta WHERE format = 'expert_opinion' AND byline IS DISTINCT FROM 'named_authors'
  UNION ALL
  SELECT 'coi_missing', p_asset, 'conflict of interest statement is required' FROM meta WHERE btrim(COALESCE(c ->> 'coi_statement', '')) = ''
  UNION ALL
  SELECT 'statement', COALESCE(s ->> 'id', '?'), 'statement kind or text is invalid' FROM st
   WHERE COALESCE(s ->> 'kind', '') NOT IN ('established_fact','study_finding','guideline_statement','editorial_interpretation','hypothesis','expert_opinion')
      OR btrim(COALESCE(s ->> 'text', '')) = ''
  UNION ALL
  SELECT 'citation_required', s ->> 'id', 'facts, study findings and guideline statements need a citation' FROM st
   WHERE s ->> 'kind' IN ('established_fact','study_finding','guideline_statement')
     AND (jsonb_typeof(s -> 'citations') IS DISTINCT FROM 'array' OR jsonb_array_length(s -> 'citations') = 0)
  UNION ALL
  SELECT 'opinion_without_author', s ->> 'id', 'expert opinion requires named authors' FROM st, meta
   WHERE s ->> 'kind' = 'expert_opinion' AND meta.byline IS DISTINCT FROM 'named_authors'
  UNION ALL
  SELECT 'editorial_with_authors', au.rid, 'editorial board perspectives do not list personal authors' FROM au, meta WHERE meta.byline = 'editorial_board'
  UNION ALL
  SELECT 'no_author', p_asset, 'named_authors needs at least one author' FROM meta WHERE byline = 'named_authors' AND NOT EXISTS (SELECT 1 FROM au)
  UNION ALL
  SELECT 'ai_version_named', p_asset, 'a perspective signed by named authors must be a human-created version' FROM meta WHERE byline = 'named_authors' AND created_by_kind <> 'human'
  UNION ALL
  SELECT 'author_inactive', au.rid, 'author is not an active human reviewer' FROM au, meta
   WHERE meta.byline = 'named_authors' AND NOT EXISTS (SELECT 1 FROM reviewers r WHERE r.reviewer_id = au.rid AND r.active)
  UNION ALL
  SELECT 'author_credit_not_allowed', au.rid, 'author has not agreed to be credited publicly' FROM au, meta
   WHERE meta.byline = 'named_authors' AND EXISTS (SELECT 1 FROM reviewers r WHERE r.reviewer_id = au.rid AND NOT r.public_credit_allowed)
  UNION ALL
  SELECT 'author_not_signed', au.rid, 'author has not signed this version' FROM au, meta
   WHERE meta.byline = 'named_authors'
     AND NOT EXISTS (SELECT 1 FROM perspective_signoffs g WHERE g.version_id = p_version AND g.reviewer_id = au.rid AND g.content_hash = meta.content_hash)
  UNION ALL
  SELECT 'citation', ct.sid, 'citation needs kind, ref and locator' FROM ct
   WHERE COALESCE(x ->> 'kind', '') NOT IN ('evidence','reference_source') OR btrim(COALESCE(x ->> 'ref', '')) = '' OR btrim(COALESCE(x ->> 'locator', '')) = ''
  UNION ALL
  SELECT 'evidence_unknown', x ->> 'ref', 'cited study is not in the database' FROM ct
   WHERE x ->> 'kind' = 'evidence' AND NOT EXISTS (SELECT 1 FROM records r WHERE r.evidence_id = x ->> 'ref')
  UNION ALL
  SELECT 'source_unregistered', x ->> 'ref', 'cited source is not registered' FROM ct
   WHERE x ->> 'kind' = 'reference_source' AND NOT EXISTS (SELECT 1 FROM reference_sources s WHERE s.source_key = x ->> 'ref')
  UNION ALL
  SELECT DISTINCT 'rights_' || s.rights_decision, s.source_key, 'use of the source has not been approved by a person' FROM ct
    JOIN reference_sources s ON s.source_key = ct.x ->> 'ref'
   WHERE ct.x ->> 'kind' = 'reference_source' AND s.rights_decision <> 'approved_for_summary';
$$ LANGUAGE sql STABLE;

CREATE FUNCTION trg_perspective_review_gate() RETURNS trigger AS $$
DECLARE v_kind text; v_n integer; v_first text;
BEGIN
  IF NEW.action <> 'approve' THEN RETURN NEW; END IF;
  SELECT asset_kind INTO v_kind FROM editorial_assets WHERE asset_id = NEW.asset_id;
  IF v_kind <> 'perspective' THEN RETURN NEW; END IF;
  SELECT count(*), min(kind || ':' || ref) INTO v_n, v_first FROM perspective_blockers(NEW.asset_id, NEW.version_id);
  IF v_n > 0 THEN
    RAISE EXCEPTION 'cannot approve perspective: % unmet requirement(s), e.g. %', v_n, v_first;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER review_event_perspective_gate BEFORE INSERT ON review_events
  FOR EACH ROW EXECUTE FUNCTION trg_perspective_review_gate();

CREATE FUNCTION trg_perspective_publication_gate() RETURNS trigger AS $$
DECLARE v_kind text; v_n integer; v_first text;
BEGIN
  IF NEW.action <> 'publish' THEN RETURN NEW; END IF;
  SELECT asset_kind INTO v_kind FROM editorial_assets WHERE asset_id = NEW.asset_id;
  IF v_kind <> 'perspective' THEN RETURN NEW; END IF;
  SELECT count(*), min(kind || ':' || ref) INTO v_n, v_first FROM perspective_blockers(NEW.asset_id, NEW.version_id);
  IF v_n > 0 THEN
    RAISE EXCEPTION 'publication blocked: perspective % version % has % unmet requirement(s), e.g. %', NEW.asset_id, NEW.version_id, v_n, v_first;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER publication_event_perspective_gate BEFORE INSERT ON publication_events
  FOR EACH ROW EXECUTE FUNCTION trg_perspective_publication_gate();

-- 執筆者が無効になる・公開表示の同意を取り消すと、その執筆者の論説を保留する（公開から外れる）
CREATE FUNCTION trg_reviewer_perspective_hold() RETURNS trigger AS $$
BEGIN
  IF (OLD.active AND NOT NEW.active) OR (OLD.public_credit_allowed AND NOT NEW.public_credit_allowed) THEN
    WITH affected AS (
      SELECT DISTINCT a.asset_id FROM editorial_assets a JOIN asset_versions v ON v.asset_id = a.asset_id
       WHERE a.asset_kind = 'perspective'
         AND EXISTS (SELECT 1 FROM jsonb_path_query(v.body, '$.extra.perspective.byline.authors[*]') x WHERE x ->> 'reviewer_id' = NEW.reviewer_id)
    ), upd AS (
      UPDATE editorial_assets a
         SET editorial_status = CASE WHEN a.editorial_status IN ('excluded','archived') THEN a.editorial_status ELSE 'needs_recheck' END,
             hold_reason = 'author ' || NEW.reviewer_id || ' is no longer active or credited', hold_since = now()
        FROM affected f WHERE a.asset_id = f.asset_id
      RETURNING a.asset_id
    )
    INSERT INTO audit_events (actor, action, target, detail)
    SELECT 'db-trigger', 'hold_asset', u.asset_id, jsonb_build_object('author', NEW.reviewer_id) FROM upd u;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER reviewer_perspective_hold AFTER UPDATE OF active, public_credit_allowed ON reviewers
  FOR EACH ROW EXECUTE FUNCTION trg_reviewer_perspective_hold();

-- ---------------------------------------------------------------
-- 原典の変更で論説も保留する（ADR-0012 の規則を perspective にも広げる。基本概念の扱いは変えない）
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_reference_source_guard() RETURNS trigger AS $$
DECLARE v_identity_changed boolean := false; v_reason text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_identity_changed := ROW(NEW.url, NEW.doi, NEW.pmid, NEW.kind, NEW.edition, NEW.scope) IS DISTINCT FROM ROW(OLD.url, OLD.doi, OLD.pmid, OLD.kind, OLD.edition, OLD.scope);
    IF v_identity_changed AND OLD.rights_decision <> 'pending'
       AND NEW.rights_decided_at IS NOT DISTINCT FROM OLD.rights_decided_at THEN
      NEW.rights_decision := 'pending'; NEW.rights_decided_by := NULL; NEW.rights_decided_at := NULL; NEW.rights_decision_note := NULL;
    END IF;
    NEW.updated_at := now();
  END IF;
  IF NEW.rights_decided_by IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.rights_decided_by IS DISTINCT FROM OLD.rights_decided_by
                                            OR NEW.rights_decided_at IS DISTINCT FROM OLD.rights_decided_at) THEN
    PERFORM require_active_reviewer(NEW.rights_decided_by, 'deciding the use of a source');
  END IF;
  IF TG_OP = 'UPDATE' AND (v_identity_changed OR (OLD.rights_decision = 'approved_for_summary' AND NEW.rights_decision <> 'approved_for_summary')) THEN
    v_reason := 'reference source ' || OLD.source_key || CASE WHEN v_identity_changed THEN ' changed' ELSE ' use no longer approved' END;
    WITH affected AS (
      SELECT DISTINCT a.asset_id FROM editorial_assets a JOIN asset_versions v ON v.asset_id = a.asset_id
       WHERE a.asset_kind IN ('concept','perspective') AND (v.body -> 'extra' -> 'source_keys') ? OLD.source_key
    ), upd AS (
      UPDATE editorial_assets a
         SET editorial_status = CASE WHEN a.editorial_status IN ('excluded','archived') THEN a.editorial_status ELSE 'needs_recheck' END,
             hold_reason = v_reason, hold_since = now()
        FROM affected f WHERE a.asset_id = f.asset_id
      RETURNING a.asset_id
    )
    INSERT INTO audit_events (actor, action, target, detail)
    SELECT 'db-trigger', 'hold_asset', u.asset_id, jsonb_build_object('reference_source', OLD.source_key, 'reason', v_reason) FROM upd u;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

COMMIT;
