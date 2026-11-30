-- 裁定のやり直し（候補に戻す）にも「訂正・撤回の裁定」（adjudicator）の役割を DB で要求する（ADR-0014 の補い）。
-- これまでは候補に戻すと confirmed_by / adjudicated_by が空になり、行に操作者が残らないため、役割のトリガが掛からなかった。
-- 候補に戻した人と時刻を行に残し（reopened_by / reopened_at）、その人に役割を求める。
BEGIN;
ALTER TABLE integrity_events
  ADD COLUMN reopened_by text REFERENCES reviewers(reviewer_id),
  ADD COLUMN reopened_at timestamptz,
  ADD CONSTRAINT integrity_reopened_pair CHECK ((reopened_by IS NULL) = (reopened_at IS NULL));

CREATE FUNCTION trg_integrity_reopen_role() RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'candidate' AND OLD.status <> 'candidate' THEN
    IF NEW.reopened_by IS NULL
       OR (NEW.reopened_by IS NOT DISTINCT FROM OLD.reopened_by AND NEW.reopened_at IS NOT DISTINCT FROM OLD.reopened_at) THEN
      RAISE EXCEPTION 'integrity event %: returning a notice to candidate must record reopened_by / reopened_at', OLD.integrity_id;
    END IF;
    PERFORM require_reviewer_role(NEW.reopened_by, ARRAY['adjudicator'], 'integrity_events.reopened_by');
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER integrity_reopen_reviewer_role BEFORE UPDATE OF status ON integrity_events
  FOR EACH ROW EXECUTE FUNCTION trg_integrity_reopen_role();
COMMIT;
