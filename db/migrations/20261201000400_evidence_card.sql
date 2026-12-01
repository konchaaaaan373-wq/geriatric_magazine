-- 書誌カード（ADR-0015、2026-12-01 本人の決定）。
-- 要約の承認を待たずに、研究の書誌（原題・雑誌・巻号・出版日・著者・言語・出版種別・識別子・テーマ）を、
-- 人が原典と照合して承認・公開すれば公開版に出せるようにする。カードは書誌から機械的に作り、AI の文章を含まない。
--
-- 既存の公開ゲートをそのまま使う（承認は版の内容ハッシュに結びつく・訂正/撤回の通知で保留・臨時停止・役割の要求）。
-- ここで足すのは次だけ：
--   - asset_kind 'evidence_card'（1研究に1枚、primary_evidence_id 必須）
--   - created_by_kind 'system'（書誌から機械的に作った版。人の文章でも AI の文章でもない）。system はカードにだけ使える
--   - カードの版は本文の節を持たず、extra.card だけを持つ（AI・人の文章を紛れ込ませない）
BEGIN;

ALTER TABLE editorial_assets DROP CONSTRAINT editorial_assets_asset_kind_check;
ALTER TABLE editorial_assets ADD CONSTRAINT editorial_assets_asset_kind_check
  CHECK (asset_kind IN ('evidence_summary','topic_page','article','concept','perspective','evidence_card'));
ALTER TABLE editorial_assets ADD CONSTRAINT evidence_card_has_evidence
  CHECK (asset_kind <> 'evidence_card' OR primary_evidence_id IS NOT NULL);
CREATE UNIQUE INDEX editorial_assets_one_card_per_evidence ON editorial_assets (primary_evidence_id) WHERE asset_kind = 'evidence_card';

ALTER TABLE asset_versions DROP CONSTRAINT asset_versions_created_by_kind_check;
ALTER TABLE asset_versions ADD CONSTRAINT asset_versions_created_by_kind_check CHECK (created_by_kind IN ('human','ai','system'));

CREATE FUNCTION trg_evidence_card_version() RETURNS trigger AS $$
DECLARE v_kind text;
BEGIN
  SELECT asset_kind INTO v_kind FROM editorial_assets WHERE asset_id = NEW.asset_id;
  IF v_kind = 'evidence_card' THEN
    IF NEW.created_by_kind <> 'system' OR NEW.ai_run_id IS NOT NULL THEN
      RAISE EXCEPTION 'evidence card % must be generated from bibliographic data (created_by_kind system, no AI run)', NEW.asset_id;
    END IF;
    IF jsonb_typeof(NEW.body -> 'sections') IS DISTINCT FROM 'array' OR jsonb_array_length(NEW.body -> 'sections') <> 0
       OR jsonb_typeof(NEW.body -> 'extra' -> 'card') IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'evidence card % carries only the bibliographic card (extra.card), no prose sections', NEW.asset_id;
    END IF;
  ELSIF NEW.created_by_kind = 'system' THEN
    RAISE EXCEPTION 'only evidence cards may be system-generated (asset %)', NEW.asset_id;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER asset_version_evidence_card BEFORE INSERT ON asset_versions
  FOR EACH ROW EXECUTE FUNCTION trg_evidence_card_version();

COMMIT;
