-- 0003：信頼区間の型、書誌の主情報源、訂正・撤回候補での公開保留
-- 既存の移行は編集しない（migrate.ts がチェックサムで検出する）。
BEGIN;

-- ---------------------------------------------------------------
-- 1. 信頼区間：水準・両側/片側・無限境界を構造で持つ。
--    97.5% 片側（例：非劣性試験）を「98%CI」や両側区間として表示しないため。
-- ---------------------------------------------------------------
ALTER TABLE outcomes
  ADD COLUMN ci_sided text NOT NULL DEFAULT 'two_sided'
    CHECK (ci_sided IN ('two_sided','lower_one_sided','upper_one_sided')),
  ADD COLUMN ci_lower_unbounded boolean NOT NULL DEFAULT false,
  ADD COLUMN ci_upper_unbounded boolean NOT NULL DEFAULT false,
  ADD COLUMN import_key text,
  ADD CONSTRAINT outcomes_ci_level_range CHECK (ci_level > 0 AND ci_level < 1),
  -- 無限側の境界値は持たない（Infinity 文字列や 999 などの代用値を禁止）
  ADD CONSTRAINT outcomes_ci_unbounded_has_no_value CHECK (
    (NOT ci_lower_unbounded OR ci_low IS NULL) AND (NOT ci_upper_unbounded OR ci_high IS NULL)),
  -- 片側区間は反対側だけが無限
  ADD CONSTRAINT outcomes_ci_sidedness CHECK (
    (ci_sided = 'two_sided'       AND NOT ci_lower_unbounded AND NOT ci_upper_unbounded) OR
    (ci_sided = 'lower_one_sided' AND NOT ci_lower_unbounded AND ci_upper_unbounded) OR
    (ci_sided = 'upper_one_sided' AND ci_lower_unbounded AND NOT ci_upper_unbounded)),
  -- 検証者と検証日時は対で記録する（study_fields と同じ規則）
  ADD CONSTRAINT outcomes_verified_pair CHECK ((verified_by IS NULL) = (verified_at IS NULL));

-- 取込元ごとの冪等キー（例：'work-clinical/1:ev-28898390:0'）。人の入力では NULL。
CREATE UNIQUE INDEX outcomes_import_key ON outcomes (import_key) WHERE import_key IS NOT NULL;

-- ---------------------------------------------------------------
-- 2. 書誌の主情報源。records の書誌項目は主情報源だけが上書きでき、
--    他の情報源は空欄を埋めるだけにする（取得項目の少ない情報源が既存書誌を消さない）。
-- ---------------------------------------------------------------
ALTER TABLE records ADD COLUMN primary_source_id text REFERENCES sources(source_id);
UPDATE records r SET primary_source_id = (
  SELECT v.source_id FROM record_versions v WHERE v.evidence_id = r.evidence_id ORDER BY v.version_id LIMIT 1);

-- ---------------------------------------------------------------
-- 3. 訂正・撤回・懸念表明は「候補」の段階で依存資産を保留する。
--    人が裁定して再承認するまで公開しない（自動では再公開しない）。
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_integrity_event() RETURNS trigger AS $$
BEGIN
  IF NEW.kind IN ('correction','retraction','expression_of_concern')
     AND NEW.status IN ('candidate','confirmed')
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status) THEN
    PERFORM hold_assets_for_evidence(NEW.evidence_id, NEW.kind || ' ' || NEW.status || ' (integrity #' || NEW.integrity_id || ')');
  ELSIF NEW.status = 'confirmed' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'confirmed') THEN
    PERFORM hold_assets_for_evidence(NEW.evidence_id, NEW.kind || ' confirmed (integrity #' || NEW.integrity_id || ')');
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- 通知が先に記録され、後から要約・記事が作られた場合も保留する（作成順に依存しない）
CREATE FUNCTION trg_asset_evidence_notice() RETURNS trigger AS $$
DECLARE r record;
BEGIN
  SELECT kind, status, integrity_id INTO r FROM integrity_events
   WHERE evidence_id = NEW.evidence_id AND kind IN ('correction','retraction','expression_of_concern') AND status IN ('candidate','confirmed')
   ORDER BY integrity_id LIMIT 1;
  IF FOUND THEN
    PERFORM hold_assets_for_evidence(NEW.evidence_id, r.kind || ' ' || r.status || ' (integrity #' || r.integrity_id || ')');
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER asset_evidence_notice AFTER INSERT ON asset_version_evidence
  FOR EACH ROW EXECUTE FUNCTION trg_asset_evidence_notice();

-- 公開イベント：通知が未裁定（candidate）または確定（confirmed）の研究に依存する版は、
-- 人の再承認があっても公開できない。人が通知を裁定（dismissed / resolved）してから公開する。
CREATE OR REPLACE FUNCTION trg_publication_event() RETURNS trigger AS $$
DECLARE v_blocking text;
BEGIN
  IF NEW.action = 'publish' THEN
    IF NEW.version_id IS NULL THEN
      RAISE EXCEPTION 'publish requires a version';
    END IF;
    IF NOT has_valid_approval(NEW.asset_id, NEW.version_id) THEN
      RAISE EXCEPTION 'publication blocked: version % of % has no valid human approval', NEW.version_id, NEW.asset_id;
    END IF;
    SELECT i.evidence_id INTO v_blocking
      FROM integrity_events i
     WHERE i.kind IN ('correction','retraction','expression_of_concern') AND i.status IN ('candidate','confirmed')
       AND (i.evidence_id IN (SELECT evidence_id FROM asset_version_evidence WHERE version_id = NEW.version_id)
            OR i.evidence_id = (SELECT primary_evidence_id FROM editorial_assets WHERE asset_id = NEW.asset_id))
     LIMIT 1;
    IF v_blocking IS NOT NULL THEN
      RAISE EXCEPTION 'publication blocked: evidence % has an unresolved correction/retraction notice', v_blocking;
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

-- 同じ通知を取込のたびに重複登録しない
ALTER TABLE integrity_events ADD COLUMN notice_key text;
CREATE UNIQUE INDEX integrity_events_notice_key ON integrity_events (evidence_id, notice_key) WHERE notice_key IS NOT NULL;

-- 未裁定または確定の通知がある研究（公開スナップショットから除く）
CREATE VIEW evidence_with_open_notice AS
  SELECT DISTINCT evidence_id FROM integrity_events
   WHERE kind IN ('correction','retraction','expression_of_concern') AND status IN ('candidate','confirmed');

COMMIT;
