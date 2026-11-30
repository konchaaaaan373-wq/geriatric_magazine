-- 基本概念（定義・診断基準）のリファレンス（ADR-0012）。
-- 既存の編集資産（editorial_assets / asset_versions / review_events / publication_events）に asset_kind='concept' を足し、
-- 承認・公開のゲートを「強める」規則だけを加える。既存のトリガは弱めない。
--
--   - 原典（reference_sources）：識別子・版・確認範囲と、人による利用条件の判断（rights_decision）
--   - 項目ごとの原典照合（concept_item_checks）：定義・段落・年表・基準の各項目を、人が原典の位置と照合した記録
--     照合は「項目の内容＋引用している原典の識別子・版・確認範囲」のハッシュに結び付く。どちらかが変われば照合は自動で失効する
--   - 承認・公開の前提（concept_blockers）：すべての項目が現在の内容で照合済み、引用する原典すべてに人の利用判断（要約・リンクでの利用可）
BEGIN;

ALTER TABLE editorial_assets DROP CONSTRAINT editorial_assets_asset_kind_check;
ALTER TABLE editorial_assets ADD CONSTRAINT editorial_assets_asset_kind_check
  CHECK (asset_kind IN ('evidence_summary','topic_page','article','concept'));

-- ---------------------------------------------------------------
-- 原典
-- ---------------------------------------------------------------
CREATE TABLE reference_sources (
  source_key       text PRIMARY KEY CHECK (source_key ~ '^[a-z][a-z0-9-]*$'),
  title            text NOT NULL CHECK (btrim(title) <> ''),
  url              text NOT NULL CHECK (url ~ '^https://'),
  doi              text,
  pmid             text CHECK (pmid IS NULL OR pmid ~ '^[1-9][0-9]{0,8}$'),
  evidence_id      text REFERENCES records(evidence_id),   -- 識別子が厳密に一致した既存の研究だけ（推測で結び付けない）
  kind             text NOT NULL CHECK (kind IN ('original','official','official_summary','review')),
  edition          text NOT NULL CHECK (btrim(edition) <> ''),
  scope            text NOT NULL CHECK (scope IN ('abstract','selected_full_text','official_document','official_summary','metadata_only')),
  checked_on       date NOT NULL,
  -- 受け渡し側（AI・Work）の提案。人の判断ではない
  rights_proposal  text NOT NULL CHECK (rights_proposal IN ('pending','link_only','cc_by','cc_by_nc')),
  rights_basis_url text NOT NULL CHECK (rights_basis_url ~ '^https://'),
  rights_note      text NOT NULL,
  -- 人の判断：approved_for_summary = 独自の要約と原典へのリンクとして公開に使ってよい
  rights_decision  text NOT NULL DEFAULT 'pending' CHECK (rights_decision IN ('pending','approved_for_summary','rejected')),
  rights_decided_by text REFERENCES reviewers(reviewer_id),
  rights_decided_at timestamptz,
  rights_decision_note text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK ((rights_decision = 'pending') = (rights_decided_by IS NULL)),
  CHECK ((rights_decided_by IS NULL) = (rights_decided_at IS NULL)),
  CHECK (rights_decision = 'pending' OR btrim(COALESCE(rights_decision_note, '')) <> '')
);

-- 原典の同一性（照合のハッシュに入るもの）
CREATE FUNCTION reference_source_fingerprint(p_key text) RETURNS text AS $$
  SELECT md5(jsonb_build_array(s.url, s.doi, s.pmid, s.kind, s.edition, s.scope)::text) FROM reference_sources s WHERE s.source_key = p_key;
$$ LANGUAGE sql STABLE;

-- 項目が引用する原典のキー
CREATE FUNCTION concept_item_source_keys(p_item jsonb) RETURNS text[] AS $$
  SELECT COALESCE(array_agg(DISTINCT k ORDER BY k), '{}') FROM (
    SELECT jsonb_path_query(p_item, '$.citations[*].source_id') #>> '{}' AS k
    UNION ALL SELECT p_item ->> 'source_id'
  ) x WHERE k IS NOT NULL;
$$ LANGUAGE sql IMMUTABLE;

-- 照合の対象：項目の内容と、引用している原典の同一性。未登録の原典は NULL になり、照合できない
CREATE FUNCTION concept_item_hash(p_item jsonb) RETURNS text AS $$
  SELECT CASE WHEN EXISTS (SELECT 1 FROM unnest(concept_item_source_keys(p_item)) k WHERE reference_source_fingerprint(k) IS NULL) THEN NULL
    ELSE md5(p_item::text || '|' || COALESCE((SELECT string_agg(k || ':' || reference_source_fingerprint(k), ',' ORDER BY k) FROM unnest(concept_item_source_keys(p_item)) k), ''))
  END;
$$ LANGUAGE sql STABLE;

-- 版の本文から、照合が必要な項目を取り出す（定義・各段落・年表・基準）
CREATE FUNCTION concept_items(p_body jsonb) RETURNS TABLE (item_id text, item_kind text, item jsonb) AS $$
  SELECT i ->> 'id', 'definition', i FROM jsonb_path_query(p_body, '$.extra.concept.definition') i
  UNION ALL SELECT i ->> 'id', 'paragraph', i FROM jsonb_path_query(p_body, '$.extra.concept.sections[*].paragraphs[*]') i
  UNION ALL SELECT i ->> 'id', 'timeline', i FROM jsonb_path_query(p_body, '$.extra.concept.timeline[*]') i
  UNION ALL SELECT i ->> 'id', 'criterion', i FROM jsonb_path_query(p_body, '$.extra.concept.criteria[*]') i;
$$ LANGUAGE sql IMMUTABLE;

-- ---------------------------------------------------------------
-- 項目ごとの原典照合（追記のみ）
-- ---------------------------------------------------------------
CREATE TABLE concept_item_checks (
  check_id     bigserial PRIMARY KEY,
  asset_id     text NOT NULL REFERENCES editorial_assets(asset_id),
  version_id   bigint NOT NULL REFERENCES asset_versions(version_id),
  item_id      text NOT NULL,
  item_hash    text NOT NULL,          -- DB が計算して入れる（アプリの値は使わない）
  action       text NOT NULL CHECK (action IN ('verify','mismatch','not_accessible','unverify')),
  reviewer_id  text NOT NULL REFERENCES reviewers(reviewer_id),
  locator      text,
  note         text,
  carried_from bigint REFERENCES concept_item_checks(check_id),  -- 内容が同じ項目の照合を新しい版へ引き継いだ記録
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (action <> 'verify' OR btrim(COALESCE(locator, '')) <> ''),
  CHECK (action = 'verify' OR btrim(COALESCE(note, '')) <> ''),
  CHECK (carried_from IS NULL OR action = 'verify')
);
CREATE INDEX concept_item_checks_version ON concept_item_checks (version_id, item_id, check_id DESC);

CREATE FUNCTION trg_concept_item_check() RETURNS trigger AS $$
DECLARE v_body jsonb; v_kind text; v_current bigint; v_item jsonb; v_prev concept_item_checks;
BEGIN
  PERFORM require_active_reviewer(NEW.reviewer_id, 'concept verification');
  SELECT v.body, a.asset_kind, a.current_version_id INTO v_body, v_kind, v_current
    FROM asset_versions v JOIN editorial_assets a ON a.asset_id = v.asset_id
   WHERE v.version_id = NEW.version_id AND v.asset_id = NEW.asset_id;
  IF v_body IS NULL THEN RAISE EXCEPTION 'version % does not belong to asset %', NEW.version_id, NEW.asset_id; END IF;
  IF v_kind <> 'concept' THEN RAISE EXCEPTION 'item checks are only for concept assets'; END IF;
  IF v_current <> NEW.version_id THEN RAISE EXCEPTION 'only the current version can be checked'; END IF;
  SELECT item INTO v_item FROM concept_items(v_body) WHERE item_id = NEW.item_id;
  IF v_item IS NULL THEN RAISE EXCEPTION 'item % is not in version %', NEW.item_id, NEW.version_id; END IF;
  NEW.item_hash := concept_item_hash(v_item);
  IF NEW.item_hash IS NULL THEN RAISE EXCEPTION 'item % cites a source that is not registered', NEW.item_id; END IF;
  IF NEW.carried_from IS NOT NULL THEN
    SELECT * INTO v_prev FROM concept_item_checks WHERE check_id = NEW.carried_from;
    IF v_prev.action <> 'verify' OR v_prev.item_id <> NEW.item_id OR v_prev.asset_id <> NEW.asset_id
       OR v_prev.item_hash <> NEW.item_hash OR v_prev.reviewer_id <> NEW.reviewer_id THEN
      RAISE EXCEPTION 'carried verification must come from a verification of the same unchanged item by the same reviewer';
    END IF;
  END IF;
  NEW.created_at := clock_timestamp();
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER concept_item_check_guard BEFORE INSERT ON concept_item_checks
  FOR EACH ROW EXECUTE FUNCTION trg_concept_item_check();

CREATE FUNCTION trg_concept_item_check_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'concept item checks are append-only';
END $$ LANGUAGE plpgsql;

CREATE TRIGGER concept_item_check_append_only BEFORE UPDATE OR DELETE ON concept_item_checks
  FOR EACH ROW EXECUTE FUNCTION trg_concept_item_check_immutable();

-- 公開中・承認済みの概念で、人が「原典と不一致」「確認できない」「照合の取り消し」を記録したら、保留にして公開から外す。
-- 再公開には照合し直しと、保留より後の再承認が要る（has_valid_approval の hold_since）。
CREATE FUNCTION trg_concept_item_check_hold() RETURNS trigger AS $$
DECLARE v_reason text;
BEGIN
  IF NEW.action = 'verify' THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM live_assets l WHERE l.asset_id = NEW.asset_id)
     OR EXISTS (SELECT 1 FROM editorial_assets a WHERE a.asset_id = NEW.asset_id AND a.editorial_status IN ('approved','published')) THEN
    v_reason := 'concept item ' || NEW.item_id || ' ' || NEW.action || ' (check #' || NEW.check_id || ')';
    UPDATE editorial_assets
       SET editorial_status = CASE WHEN editorial_status IN ('excluded','archived') THEN editorial_status ELSE 'needs_recheck' END,
           hold_reason = v_reason, hold_since = clock_timestamp()
     WHERE asset_id = NEW.asset_id;
    INSERT INTO audit_events (actor, action, target, detail)
    VALUES ('db-trigger', 'hold_asset', NEW.asset_id, jsonb_build_object('item_id', NEW.item_id, 'action', NEW.action, 'reviewer_id', NEW.reviewer_id));
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER concept_item_check_hold AFTER INSERT ON concept_item_checks
  FOR EACH ROW EXECUTE FUNCTION trg_concept_item_check_hold();

-- ---------------------------------------------------------------
-- 承認・公開の前提
-- ---------------------------------------------------------------
-- 版を承認・公開できない理由の一覧（空なら可）
CREATE FUNCTION concept_blockers(p_asset text, p_version bigint) RETURNS TABLE (kind text, ref text, detail text) AS $$
  WITH v AS (SELECT body FROM asset_versions WHERE version_id = p_version AND asset_id = p_asset),
  items AS (SELECT c.* FROM v, concept_items(v.body) c),
  latest AS (
    SELECT DISTINCT ON (k.item_id) k.item_id, k.action, k.item_hash, k.reviewer_id
      FROM concept_item_checks k WHERE k.version_id = p_version ORDER BY k.item_id, k.check_id DESC
  ),
  keys AS (SELECT DISTINCT unnest(concept_item_source_keys(i.item)) AS k FROM items i)
  SELECT 'empty', p_asset, 'the version has no checkable items' WHERE NOT EXISTS (SELECT 1 FROM items)
  UNION ALL
  SELECT 'item_unverified', i.item_id,
         CASE WHEN l.item_id IS NULL THEN 'not checked'
              WHEN l.action <> 'verify' THEN 'latest check is ' || l.action
              WHEN l.item_hash IS DISTINCT FROM concept_item_hash(i.item) THEN 'item or cited source changed after verification'
              ELSE 'reviewer is no longer active' END
    FROM items i LEFT JOIN latest l ON l.item_id = i.item_id
   WHERE l.item_id IS NULL OR l.action <> 'verify' OR l.item_hash IS DISTINCT FROM concept_item_hash(i.item)
      OR NOT EXISTS (SELECT 1 FROM reviewers r WHERE r.reviewer_id = l.reviewer_id AND r.active)
  UNION ALL
  SELECT 'source_unregistered', keys.k, 'cited source is not registered' FROM keys
   WHERE NOT EXISTS (SELECT 1 FROM reference_sources s WHERE s.source_key = keys.k)
  UNION ALL
  SELECT 'rights_' || s.rights_decision, s.source_key, 'use of the source has not been approved by a person'
    FROM keys JOIN reference_sources s ON s.source_key = keys.k WHERE s.rights_decision <> 'approved_for_summary';
$$ LANGUAGE sql STABLE;

CREATE FUNCTION trg_concept_review_gate() RETURNS trigger AS $$
DECLARE v_kind text; v_n integer; v_first text;
BEGIN
  IF NEW.action <> 'approve' THEN RETURN NEW; END IF;
  SELECT asset_kind INTO v_kind FROM editorial_assets WHERE asset_id = NEW.asset_id;
  IF v_kind <> 'concept' THEN RETURN NEW; END IF;
  SELECT count(*), min(kind || ':' || ref) INTO v_n, v_first FROM concept_blockers(NEW.asset_id, NEW.version_id);
  IF v_n > 0 THEN
    RAISE EXCEPTION 'cannot approve concept: % unmet requirement(s), e.g. %', v_n, v_first;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER review_event_concept_gate BEFORE INSERT ON review_events
  FOR EACH ROW EXECUTE FUNCTION trg_concept_review_gate();

CREATE FUNCTION trg_concept_publication_gate() RETURNS trigger AS $$
DECLARE v_kind text; v_n integer; v_first text;
BEGIN
  IF NEW.action <> 'publish' THEN RETURN NEW; END IF;
  SELECT asset_kind INTO v_kind FROM editorial_assets WHERE asset_id = NEW.asset_id;
  IF v_kind <> 'concept' THEN RETURN NEW; END IF;
  SELECT count(*), min(kind || ':' || ref) INTO v_n, v_first FROM concept_blockers(NEW.asset_id, NEW.version_id);
  IF v_n > 0 THEN
    RAISE EXCEPTION 'publication blocked: concept % version % has % unmet requirement(s), e.g. %', NEW.asset_id, NEW.version_id, v_n, v_first;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- 既存の publication_event_checked（承認の確認）より先に走らせる必要はない。どちらかが拒否すれば挿入されない
CREATE TRIGGER publication_event_concept_gate BEFORE INSERT ON publication_events
  FOR EACH ROW EXECUTE FUNCTION trg_concept_publication_gate();

-- ---------------------------------------------------------------
-- 原典の変更：識別子・版・確認範囲が変わる、または利用判断が取り消されたら、引用する概念を保留する
-- 人の利用判断は人だけが記録でき、同一性が変わった原典の判断は pending に戻す
-- ---------------------------------------------------------------
CREATE FUNCTION trg_reference_source_guard() RETURNS trigger AS $$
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
       WHERE a.asset_kind = 'concept' AND (v.body -> 'extra' -> 'source_keys') ? OLD.source_key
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

CREATE TRIGGER reference_source_guard BEFORE INSERT OR UPDATE ON reference_sources
  FOR EACH ROW EXECUTE FUNCTION trg_reference_source_guard();

COMMIT;
