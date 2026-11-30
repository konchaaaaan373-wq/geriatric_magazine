-- 人の照合（study_fields / outcomes）と、訂正・撤回・懸念表明の通知の裁定を DB で記録・強制する（ADR-0011）。
-- 既存の移行は編集しない。ゲートを強める変更だけを行う（弱める変更はしない）。照合の操作は監修作業台（20261129000100_review_workbench）が行い、ここでは規則だけを足す。
BEGIN;

-- 照合・確認・裁定は、有効な人のレビュアーだけが行える（reviewers は CHECK で人のみ）。
CREATE FUNCTION require_active_reviewer(p_reviewer text, p_what text) RETURNS void AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM reviewers WHERE reviewer_id = p_reviewer AND active) THEN
    RAISE EXCEPTION '% requires an active human reviewer (got %)', p_what, p_reviewer;
  END IF;
END $$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------
-- 1. 照合（verified_by / verified_at）の整合
--    - 照合済みの値は「未照合」の状態を持たない（照合の結果、記載あり・記載なし・該当なし・確認不能のいずれか）
--    - 原文に記載がある事実を照合済みにするには、原文中の位置（locator）が必要
--      （locator が NULL のとき式全体が NULL になって CHECK を素通りしないよう、IS NOT NULL を明示する）
-- ---------------------------------------------------------------
ALTER TABLE study_fields
  ADD CONSTRAINT study_fields_verified_status CHECK (verified_by IS NULL OR data_status <> 'not_verified'),
  ADD CONSTRAINT study_fields_verified_fact_locator CHECK (
    verified_by IS NULL OR data_status <> 'reported' OR statement_kind <> 'fact'
    OR (locator IS NOT NULL AND jsonb_typeof(locator) = 'object' AND locator <> '{}'::jsonb));

ALTER TABLE outcomes
  ADD CONSTRAINT outcomes_verified_status CHECK (verified_by IS NULL OR data_status <> 'not_verified'),
  ADD CONSTRAINT outcomes_verified_locator CHECK (
    verified_by IS NULL OR data_status <> 'reported'
    OR (locator IS NOT NULL AND jsonb_typeof(locator) = 'object' AND locator <> '{}'::jsonb));

-- 照合した内容が後から変わったら、照合は自動で失効する（承認が版のハッシュで失効するのと同じ考え方）。
-- 失効は「同じ照合記録のまま内容だけが変わった更新」で起きる。人が照合し直す更新（verified_at を新しくする）は失効させない。
CREATE FUNCTION trg_study_field_verification() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.verified_by IS NOT NULL
     AND NEW.verified_by IS NOT DISTINCT FROM OLD.verified_by
     AND NEW.verified_at IS NOT DISTINCT FROM OLD.verified_at
     AND ROW(NEW.evidence_id, NEW.field_key, NEW.value, NEW.data_status, NEW.statement_kind, NEW.locator)
         IS DISTINCT FROM ROW(OLD.evidence_id, OLD.field_key, OLD.value, OLD.data_status, OLD.statement_kind, OLD.locator) THEN
    NEW.verified_by := NULL;
    NEW.verified_at := NULL;
    NEW.data_status := 'not_verified';
    INSERT INTO audit_events (actor, action, target, detail)
    VALUES ('db-trigger', 'verification_invalidated', OLD.evidence_id || ':' || OLD.field_key,
            jsonb_build_object('table', 'study_fields', 'previous_verified_by', OLD.verified_by));
  END IF;
  IF NEW.verified_by IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.verified_by IS DISTINCT FROM OLD.verified_by
                                      OR NEW.verified_at IS DISTINCT FROM OLD.verified_at) THEN
    PERFORM require_active_reviewer(NEW.verified_by, 'verification');
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER study_field_verification BEFORE INSERT OR UPDATE ON study_fields
  FOR EACH ROW EXECUTE FUNCTION trg_study_field_verification();

CREATE FUNCTION trg_outcome_verification() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.verified_by IS NOT NULL
     AND NEW.verified_by IS NOT DISTINCT FROM OLD.verified_by
     AND NEW.verified_at IS NOT DISTINCT FROM OLD.verified_at
     AND ROW(NEW.evidence_id, NEW.name, NEW.comparison, NEW.population, NEW.timepoint, NEW.measure, NEW.value,
             NEW.ci_low, NEW.ci_high, NEW.ci_level, NEW.ci_sided, NEW.ci_lower_unbounded, NEW.ci_upper_unbounded,
             NEW.unit, NEW.n_intervention, NEW.n_control, NEW.adjusted, NEW.absolute_effect, NEW.data_status, NEW.locator)
         IS DISTINCT FROM
         ROW(OLD.evidence_id, OLD.name, OLD.comparison, OLD.population, OLD.timepoint, OLD.measure, OLD.value,
             OLD.ci_low, OLD.ci_high, OLD.ci_level, OLD.ci_sided, OLD.ci_lower_unbounded, OLD.ci_upper_unbounded,
             OLD.unit, OLD.n_intervention, OLD.n_control, OLD.adjusted, OLD.absolute_effect, OLD.data_status, OLD.locator) THEN
    NEW.verified_by := NULL;
    NEW.verified_at := NULL;
    NEW.data_status := 'not_verified';
    INSERT INTO audit_events (actor, action, target, detail)
    VALUES ('db-trigger', 'verification_invalidated', 'outcome:' || OLD.outcome_id,
            jsonb_build_object('table', 'outcomes', 'evidence_id', OLD.evidence_id, 'previous_verified_by', OLD.verified_by));
  END IF;
  IF NEW.verified_by IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.verified_by IS DISTINCT FROM OLD.verified_by
                                      OR NEW.verified_at IS DISTINCT FROM OLD.verified_at) THEN
    PERFORM require_active_reviewer(NEW.verified_by, 'verification');
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER outcome_verification BEFORE INSERT OR UPDATE ON outcomes
  FOR EACH ROW EXECUTE FUNCTION trg_outcome_verification();

-- ---------------------------------------------------------------
-- 2. 通知の裁定（dismissed：該当しない / resolved：内容を確認し影響を反映した）
--    - 裁定には、有効な人のレビュアー・日時・理由が必要。未裁定（candidate / confirmed）には裁定記録を残さない
--    - 確認（confirmed_by / confirmed_at）も対で記録する
--    - 通知の対象・種類・識別子は後から変えられない（種類を変えて保留を外す経路を塞ぐ）。別の通知は新しい行にする
--    裁定しても編集資産は自動では再公開されない（保留の時刻より後の人の再承認が必要。0002/0003 のまま）。
-- ---------------------------------------------------------------
ALTER TABLE integrity_events
  ADD COLUMN adjudicated_by text REFERENCES reviewers(reviewer_id),
  ADD COLUMN adjudicated_at timestamptz,
  ADD COLUMN adjudication_note text,
  ADD CONSTRAINT integrity_adjudication_recorded CHECK (
    (status IN ('dismissed','resolved')
      AND adjudicated_by IS NOT NULL AND adjudicated_at IS NOT NULL AND btrim(COALESCE(adjudication_note, '')) <> '')
    OR (status IN ('candidate','confirmed')
      AND adjudicated_by IS NULL AND adjudicated_at IS NULL AND adjudication_note IS NULL)),
  ADD CONSTRAINT integrity_confirmed_pair CHECK ((confirmed_by IS NULL) = (confirmed_at IS NULL));

CREATE FUNCTION trg_integrity_event_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND ROW(NEW.evidence_id, NEW.kind, NEW.notice_key, NEW.detected_via, NEW.detected_at)
                          IS DISTINCT FROM ROW(OLD.evidence_id, OLD.kind, OLD.notice_key, OLD.detected_via, OLD.detected_at) THEN
    RAISE EXCEPTION 'integrity event % cannot change its target, kind or source; record a new event instead', OLD.integrity_id;
  END IF;
  IF NEW.confirmed_by IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.confirmed_by IS DISTINCT FROM OLD.confirmed_by
                                       OR NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at) THEN
    PERFORM require_active_reviewer(NEW.confirmed_by, 'confirming a notice');
  END IF;
  IF NEW.adjudicated_by IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.adjudicated_by IS DISTINCT FROM OLD.adjudicated_by
                                         OR NEW.adjudicated_at IS DISTINCT FROM OLD.adjudicated_at) THEN
    PERFORM require_active_reviewer(NEW.adjudicated_by, 'adjudicating a notice');
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER integrity_event_guard BEFORE INSERT OR UPDATE ON integrity_events
  FOR EACH ROW EXECUTE FUNCTION trg_integrity_event_guard();

COMMIT;
