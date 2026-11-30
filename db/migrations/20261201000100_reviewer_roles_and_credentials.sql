-- 監修者の役割（最小権限）と本人確認の記録（ADR-0013）。
-- ゲートを強める変更だけを行う。これまで「有効な人のレビュアー」なら誰でもできた操作に、役割を要求する。
--   verifier         ：原文照合（研究の項目・結果、基本概念の項目、訳題）の照合・修正・取り消し
--   medical_reviewer ：医学監修（版の承認・差し戻し・除外、重大な未確認事項の解決）
--   rights_reviewer  ：利用条件の判断（基本概念の原典ごと・情報源ごと）、情報源の有効化
--   publisher        ：公開・公開の取り下げ（臨時の公開停止は有効な人なら誰でもできる＝安全側）
--   adjudicator      ：訂正・撤回・懸念表明の通知の確認・裁定
-- 役割は人が CLI（npm run review -- grant）で付ける。AI はレビュアーに登録できない（0001 の CHECK）。
BEGIN;

ALTER TABLE reviewers
  ADD CONSTRAINT reviewers_roles_known CHECK (roles <@ ARRAY['verifier','medical_reviewer','rights_reviewer','publisher','adjudicator']::text[]);

CREATE FUNCTION require_reviewer_role(p_reviewer text, p_roles text[], p_what text) RETURNS void AS $$
DECLARE v_roles text[]; v_active boolean;
BEGIN
  SELECT roles, active INTO v_roles, v_active FROM reviewers WHERE reviewer_id = p_reviewer;
  IF v_active IS NULL OR NOT v_active THEN
    RAISE EXCEPTION '% requires an active human reviewer (got %)', p_what, p_reviewer;
  END IF;
  IF NOT (v_roles && p_roles) THEN
    RAISE EXCEPTION '% requires role % (reviewer % has %)', p_what, array_to_string(p_roles, ' or '), p_reviewer,
      CASE WHEN cardinality(v_roles) = 0 THEN 'no roles' ELSE array_to_string(v_roles, ', ') END;
  END IF;
END $$ LANGUAGE plpgsql;

-- 汎用：TG_ARGV[0] の列（人のID）が設定・変更されたとき、TG_ARGV[1]（カンマ区切り）のいずれかの役割を要求する。
-- TG_ARGV[2] に日時の列を渡すと、同じ人のまま日時だけ更新した場合（照合し直し）も確かめる。
CREATE FUNCTION trg_require_reviewer_role() RETURNS trigger AS $$
DECLARE v_new text; j_new jsonb := to_jsonb(NEW); j_old jsonb;
BEGIN
  v_new := j_new ->> TG_ARGV[0];
  IF v_new IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' THEN
    j_old := to_jsonb(OLD);
    IF v_new IS NOT DISTINCT FROM (j_old ->> TG_ARGV[0])
       AND (TG_NARGS < 3 OR (j_new ->> TG_ARGV[2]) IS NOT DISTINCT FROM (j_old ->> TG_ARGV[2])) THEN
      RETURN NEW;
    END IF;
  END IF;
  PERFORM require_reviewer_role(v_new, string_to_array(TG_ARGV[1], ','), TG_TABLE_NAME || '.' || TG_ARGV[0]);
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- 照合（verifier）
CREATE TRIGGER study_fields_verifier_role BEFORE INSERT OR UPDATE ON study_fields
  FOR EACH ROW EXECUTE FUNCTION trg_require_reviewer_role('verified_by', 'verifier', 'verified_at');
CREATE TRIGGER outcomes_verifier_role BEFORE INSERT OR UPDATE ON outcomes
  FOR EACH ROW EXECUTE FUNCTION trg_require_reviewer_role('verified_by', 'verifier', 'verified_at');
-- 基本概念の項目ごとの照合（PR #9、追記のみの表）
CREATE TRIGGER concept_item_checks_verifier_role BEFORE INSERT ON concept_item_checks
  FOR EACH ROW EXECUTE FUNCTION trg_require_reviewer_role('reviewer_id', 'verifier');
CREATE TRIGGER record_translations_verifier_role BEFORE INSERT OR UPDATE ON record_translations
  FOR EACH ROW EXECUTE FUNCTION trg_require_reviewer_role('verified_by', 'verifier', 'verified_at');
CREATE TRIGGER verification_events_verifier_role BEFORE INSERT ON verification_events
  FOR EACH ROW EXECUTE FUNCTION trg_require_reviewer_role('reviewer_id', 'verifier');

-- 正式な評価（RoB・GRADE 等）は医学監修の役割
CREATE TRIGGER assessments_reviewer_role BEFORE INSERT OR UPDATE ON assessments
  FOR EACH ROW EXECUTE FUNCTION trg_require_reviewer_role('assessor_id', 'medical_reviewer', 'assessed_at');

-- 利用条件（rights_reviewer）
CREATE TRIGGER reference_sources_rights_role BEFORE INSERT OR UPDATE ON reference_sources
  FOR EACH ROW EXECUTE FUNCTION trg_require_reviewer_role('rights_decided_by', 'rights_reviewer', 'rights_decided_at');
CREATE TRIGGER source_permissions_reviewer_role BEFORE INSERT OR UPDATE ON source_permissions
  FOR EACH ROW EXECUTE FUNCTION trg_require_reviewer_role('approved_by', 'rights_reviewer', 'approved_at');
CREATE TRIGGER sources_enabled_reviewer_role BEFORE INSERT OR UPDATE ON sources
  FOR EACH ROW EXECUTE FUNCTION trg_require_reviewer_role('enabled_by', 'rights_reviewer', 'enabled_at');

-- 通知の確認・裁定（adjudicator）、書誌の同一性の裁定
CREATE TRIGGER integrity_confirm_reviewer_role BEFORE INSERT OR UPDATE ON integrity_events
  FOR EACH ROW EXECUTE FUNCTION trg_require_reviewer_role('confirmed_by', 'adjudicator', 'confirmed_at');
CREATE TRIGGER integrity_adjudicate_reviewer_role BEFORE INSERT OR UPDATE ON integrity_events
  FOR EACH ROW EXECUTE FUNCTION trg_require_reviewer_role('adjudicated_by', 'adjudicator', 'adjudicated_at');
CREATE TRIGGER identity_conflicts_reviewer_role BEFORE INSERT OR UPDATE ON identity_conflicts
  FOR EACH ROW EXECUTE FUNCTION trg_require_reviewer_role('resolved_by', 'adjudicator,verifier');

-- 未確認事項：起票は有効な人なら誰でも。人が閉じるのは照合か医学監修の役割
CREATE TRIGGER review_issues_raise_role BEFORE INSERT OR UPDATE ON review_issues
  FOR EACH ROW EXECUTE FUNCTION trg_require_reviewer_role('raised_by', 'verifier,medical_reviewer,rights_reviewer,publisher,adjudicator');
CREATE TRIGGER review_issues_resolve_role BEFORE INSERT OR UPDATE ON review_issues
  FOR EACH ROW EXECUTE FUNCTION trg_require_reviewer_role('resolved_by', 'verifier,medical_reviewer', 'resolved_at');

-- 版の承認・差し戻し・除外は医学監修。コメントは有効な人なら誰でも
CREATE FUNCTION trg_review_event_role() RETURNS trigger AS $$
BEGIN
  IF NEW.action IN ('approve','request_changes','exclude') THEN
    PERFORM require_reviewer_role(NEW.reviewer_id, ARRAY['medical_reviewer'], 'review ' || NEW.action);
  ELSE
    PERFORM require_active_reviewer(NEW.reviewer_id, 'review ' || NEW.action);
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER review_event_role BEFORE INSERT ON review_events
  FOR EACH ROW EXECUTE FUNCTION trg_review_event_role();

-- 公開・取り下げは公開担当。臨時の公開停止は有効な人なら誰でも（止める方向は広く許す）
CREATE FUNCTION trg_publication_event_role() RETURNS trigger AS $$
BEGIN
  IF NEW.action IN ('publish','unpublish') THEN
    PERFORM require_reviewer_role(NEW.actor_id, ARRAY['publisher'], NEW.action);
  ELSE
    PERFORM require_active_reviewer(NEW.actor_id, NEW.action);
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER publication_event_role BEFORE INSERT ON publication_events
  FOR EACH ROW EXECUTE FUNCTION trg_publication_event_role();

-- ---------------------------------------------------------------
-- 本人確認の記録（パスフレーズの scrypt ハッシュ）。照合はアプリ側（pipeline/auth.ts）で行い、ここには平文を置かない。
-- 本番の認証（外部の認証基盤）を入れるまでの試作。失敗が続くと一定時間ロックする
-- ---------------------------------------------------------------
CREATE TABLE reviewer_credentials (
  reviewer_id      text PRIMARY KEY REFERENCES reviewers(reviewer_id),
  algorithm        text NOT NULL CHECK (algorithm = 'scrypt'),
  params           jsonb NOT NULL,
  salt             text NOT NULL,
  hash             text NOT NULL,
  failed_attempts  integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until     timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

COMMIT;
