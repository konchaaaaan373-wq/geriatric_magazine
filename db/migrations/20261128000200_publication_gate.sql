-- 公開ゲート：人の承認・版の一致・訂正/撤回の保留をDB側で強制する。
-- アプリ側のチェックが漏れても、承認のない版は公開イベントを作れない。

BEGIN;

ALTER TABLE editorial_assets
  ADD COLUMN hold_reason text,
  ADD COLUMN hold_since  timestamptz;

-- 新しい版を作ると current_version を進め、編集状態を draft に戻す。
-- 公開中の版（publication_events）は変わらない。承認は版とハッシュに紐づくので自動的に失効する。
CREATE FUNCTION trg_asset_version_inserted() RETURNS trigger AS $$
BEGIN
  UPDATE editorial_assets
     SET current_version_id = NEW.version_id,
         editorial_status = CASE WHEN editorial_status IN ('excluded','archived') THEN editorial_status ELSE 'draft' END
   WHERE asset_id = NEW.asset_id;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER asset_version_inserted AFTER INSERT ON asset_versions
  FOR EACH ROW EXECUTE FUNCTION trg_asset_version_inserted();

-- レビュー記録：対象版のハッシュ一致を必須にし、編集状態を進める。
CREATE FUNCTION trg_review_event() RETURNS trigger AS $$
DECLARE v_hash text; v_current bigint; v_active boolean;
BEGIN
  SELECT content_hash INTO v_hash FROM asset_versions WHERE version_id = NEW.version_id AND asset_id = NEW.asset_id;
  IF v_hash IS NULL THEN
    RAISE EXCEPTION 'review target version % does not belong to asset %', NEW.version_id, NEW.asset_id;
  END IF;
  IF v_hash <> NEW.content_hash THEN
    RAISE EXCEPTION 'content hash mismatch: reviewed content is not the stored version';
  END IF;
  SELECT active INTO v_active FROM reviewers WHERE reviewer_id = NEW.reviewer_id;
  IF NOT v_active THEN
    RAISE EXCEPTION 'reviewer % is not active', NEW.reviewer_id;
  END IF;
  SELECT current_version_id INTO v_current FROM editorial_assets WHERE asset_id = NEW.asset_id;
  IF NEW.action IN ('approve','request_changes') AND v_current <> NEW.version_id THEN
    RAISE EXCEPTION 'only the current version can be approved or sent back';
  END IF;
  IF NEW.action = 'approve' THEN
    UPDATE editorial_assets SET editorial_status = 'approved' WHERE asset_id = NEW.asset_id;
  ELSIF NEW.action = 'request_changes' THEN
    UPDATE editorial_assets SET editorial_status = 'changes_requested' WHERE asset_id = NEW.asset_id;
  ELSIF NEW.action = 'exclude' THEN
    UPDATE editorial_assets SET editorial_status = 'excluded' WHERE asset_id = NEW.asset_id;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER review_event_checked BEFORE INSERT ON review_events
  FOR EACH ROW EXECUTE FUNCTION trg_review_event();

-- 有効な承認：対象版のハッシュに一致し、保留より後に、有効な人が行った approve。
CREATE FUNCTION has_valid_approval(p_asset text, p_version bigint) RETURNS boolean AS $$
  SELECT EXISTS (
    SELECT 1
      FROM review_events r
      JOIN asset_versions v ON v.version_id = r.version_id
      JOIN reviewers u ON u.reviewer_id = r.reviewer_id AND u.active
      JOIN editorial_assets a ON a.asset_id = r.asset_id
     WHERE r.asset_id = p_asset
       AND r.version_id = p_version
       AND r.action = 'approve'
       AND r.content_hash = v.content_hash
       AND (a.hold_since IS NULL OR r.created_at >= a.hold_since)
       AND NOT EXISTS (                       -- 承認後の差戻しで失効
         SELECT 1 FROM review_events r2
          WHERE r2.asset_id = r.asset_id AND r2.version_id = r.version_id
            AND r2.action IN ('request_changes','exclude') AND r2.review_id > r.review_id)
  );
$$ LANGUAGE sql STABLE;

-- 公開イベント：publish は有効な承認がある版に限る。
CREATE FUNCTION trg_publication_event() RETURNS trigger AS $$
BEGIN
  IF NEW.action = 'publish' THEN
    IF NEW.version_id IS NULL THEN
      RAISE EXCEPTION 'publish requires a version';
    END IF;
    IF NOT has_valid_approval(NEW.asset_id, NEW.version_id) THEN
      RAISE EXCEPTION 'publication blocked: version % of % has no valid human approval', NEW.version_id, NEW.asset_id;
    END IF;
    UPDATE editorial_assets
       SET editorial_status = 'published', hold_reason = NULL, hold_since = NULL
     WHERE asset_id = NEW.asset_id;
  ELSE
    UPDATE editorial_assets
       SET editorial_status = CASE WHEN editorial_status = 'published' THEN 'approved' ELSE editorial_status END,
           hold_reason = COALESCE(hold_reason, NEW.action || ': ' || COALESCE(NEW.reason, '')),
           hold_since  = COALESCE(hold_since, now())
     WHERE asset_id = NEW.asset_id;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER publication_event_checked BEFORE INSERT ON publication_events
  FOR EACH ROW EXECUTE FUNCTION trg_publication_event();

-- 影響伝播：ある原文に依存する編集資産（現行版・公開版・主根拠）を保留し、要再確認にする。
CREATE FUNCTION hold_assets_for_evidence(p_evidence text, p_reason text) RETURNS SETOF text AS $$
  WITH affected AS (
    SELECT DISTINCT a.asset_id
      FROM editorial_assets a
      LEFT JOIN asset_versions v ON v.asset_id = a.asset_id
      LEFT JOIN asset_version_evidence e ON e.version_id = v.version_id
     WHERE a.primary_evidence_id = p_evidence OR e.evidence_id = p_evidence
  ), upd AS (
    UPDATE editorial_assets a
       SET editorial_status = CASE WHEN a.editorial_status IN ('excluded','archived') THEN a.editorial_status ELSE 'needs_recheck' END,
           hold_reason = p_reason,
           hold_since  = now()
      FROM affected f
     WHERE a.asset_id = f.asset_id
    RETURNING a.asset_id
  ), aud AS (
    INSERT INTO audit_events (actor, action, target, detail)
    SELECT 'pipeline', 'hold_asset', u.asset_id, jsonb_build_object('evidence_id', p_evidence, 'reason', p_reason) FROM upd u
  )
  SELECT asset_id FROM upd;
$$ LANGUAGE sql;

CREATE FUNCTION trg_integrity_event() RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'confirmed' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'confirmed') THEN
    PERFORM hold_assets_for_evidence(NEW.evidence_id, NEW.kind || ' confirmed (integrity #' || NEW.integrity_id || ')');
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER integrity_event_propagates AFTER INSERT OR UPDATE OF status ON integrity_events
  FOR EACH ROW EXECUTE FUNCTION trg_integrity_event();

-- 原文版の変更：訂正・撤回通知・新版は即保留。単なる書誌更新は確認候補として記録する。
CREATE FUNCTION trg_record_version_inserted() RETURNS trigger AS $$
BEGIN
  IF NEW.change_kind IN ('correction','retraction_notice','new_version') THEN
    PERFORM hold_assets_for_evidence(NEW.evidence_id, 'source ' || NEW.change_kind || ' (record version #' || NEW.version_id || ')');
  ELSIF NEW.change_kind = 'metadata_update' THEN
    INSERT INTO integrity_events (evidence_id, kind, detected_via, status, detail)
    VALUES (NEW.evidence_id, 'source_version_change', NEW.source_id, 'candidate', 'record version #' || NEW.version_id);
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER record_version_inserted AFTER INSERT ON record_versions
  FOR EACH ROW EXECUTE FUNCTION trg_record_version_inserted();

-- 公開中の版：最後の publication_event が publish で、保留がなく、除外・保管でないもの。
CREATE VIEW live_assets AS
  SELECT a.asset_id, p.version_id
    FROM editorial_assets a
    JOIN LATERAL (
      SELECT pe.action, pe.version_id FROM publication_events pe
       WHERE pe.asset_id = a.asset_id ORDER BY pe.publication_id DESC LIMIT 1
    ) p ON p.action = 'publish'
   WHERE a.hold_reason IS NULL
     AND a.editorial_status NOT IN ('excluded','archived','needs_recheck')
     AND has_valid_approval(a.asset_id, p.version_id);

-- 撤回が確定した原文
CREATE VIEW retracted_evidence AS
  SELECT DISTINCT evidence_id FROM integrity_events WHERE kind = 'retraction' AND status IN ('confirmed','resolved');

COMMIT;
