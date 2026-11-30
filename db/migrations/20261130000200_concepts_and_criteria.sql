-- 基本概念（定義・版別の基準）の正本モデル（ADR-0012）。
-- 研究の結果（outcomes）とは別の表に置く。診断の閾値は介入の効果ではないため、同じ表で照合・表示しない。
-- 公開ゲートは弱めない。足すのは次の強制だけ：
--   - 基準行の照合は有効な人だけ。照合後に内容が変わると照合は失効する（outcomes と同じ考え方）
--   - 基準ページ（reference_page）の承認には、全基準行の人の照合・引用文献の利用条件の人の判断・訂正撤回の未裁定がないことが必要
--   - 承認・公開後に基準行が変わる・照合が外れる・行が消えると、そのページは保留（要再確認）になる
--   - 基準行が引用する文献に訂正・撤回の通知が来たら、そのページも保留になる（hold_assets_for_evidence の対象を広げる）
BEGIN;

-- ---------------------------------------------------------------
-- 1. 概念。URL のスラッグを兼ねる。別名は検索のための語（医学的主張ではない）
-- ---------------------------------------------------------------
CREATE TABLE concepts (
  concept_id  text PRIMARY KEY CHECK (concept_id ~ '^[a-z][a-z0-9-]*$'),
  name_ja     text NOT NULL CHECK (btrim(name_ja) <> ''),
  name_en     text,
  taxonomy    text NOT NULL CHECK (taxonomy IN ('concept','syndrome','assessment','diagnostic_criteria')),
  topic_id    text REFERENCES topics(topic_id),
  aliases     text[] NOT NULL DEFAULT '{}',
  sort_order  integer NOT NULL DEFAULT 100,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- 基準ページは編集資産の一種。承認・公開・保留は既存の仕組み（0002/0003/0004）をそのまま使う
ALTER TABLE editorial_assets
  ADD COLUMN concept_id text REFERENCES concepts(concept_id),
  DROP CONSTRAINT editorial_assets_asset_kind_check,
  ADD CONSTRAINT editorial_assets_asset_kind_check CHECK (asset_kind IN ('evidence_summary','topic_page','article','reference_page')),
  ADD CONSTRAINT editorial_assets_reference_page_concept CHECK (asset_kind <> 'reference_page' OR concept_id IS NOT NULL);
CREATE UNIQUE INDEX editorial_assets_one_reference_page ON editorial_assets (concept_id, audience, language) WHERE asset_kind = 'reference_page';

-- ---------------------------------------------------------------
-- 2. 文献ごとの利用条件（転載・翻訳・図表の扱い）。sources/source_permissions は「取得元」の条件、こちらは「個々の文献」の条件
--    pending 以外は人の判断（判断者・日時が必須）。AI・取込元の見立ては proposal に置き、判断としては扱わない
--      link_only          ：書誌とリンク、独自の説明、事実（基準の値など）の記載だけ。表・図・質問票の転載はしない
--      cc_by / cc_by_nc   ：文献の利用許諾（表示・非営利の条件を守る）
--      permission_granted ：個別の許諾を得た（basis_url に記録）
-- ---------------------------------------------------------------
CREATE TABLE record_rights (
  evidence_id  text PRIMARY KEY REFERENCES records(evidence_id),
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','link_only','cc_by','cc_by_nc','permission_granted')),
  basis_url    text,
  note         text,
  proposal     jsonb,
  decided_by   text REFERENCES reviewers(reviewer_id),
  decided_at   timestamptz,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CHECK ((decided_by IS NULL) = (decided_at IS NULL)),
  CHECK ((status = 'pending') = (decided_by IS NULL)),
  CHECK (status = 'pending' OR btrim(COALESCE(note, '')) <> '')
);

CREATE FUNCTION trg_record_rights_guard() RETURNS trigger AS $$
BEGIN
  IF NEW.decided_by IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.decided_by IS DISTINCT FROM OLD.decided_by
                                     OR NEW.decided_at IS DISTINCT FROM OLD.decided_at OR NEW.status IS DISTINCT FROM OLD.status) THEN
    PERFORM require_active_reviewer(NEW.decided_by, 'deciding rights');
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER record_rights_guard BEFORE INSERT OR UPDATE ON record_rights
  FOR EACH ROW EXECUTE FUNCTION trg_record_rights_guard();

-- ---------------------------------------------------------------
-- 3. 版別の基準行。役割・版・対象・年齢・性別・測定法・補正・不等号・値・単位・出典と位置を一組で持つ
--    不明な境界（不等号・値・単位）を一般知識で埋めない：未確認なら NULL のまま。照合済みにするには揃っている必要がある
--    threshold_kind = categorical は数値の境界を持たない基準（例：自己申告の有無）。component/note に内容を書く
-- ---------------------------------------------------------------
CREATE TABLE concept_criteria (
  criterion_id      bigserial PRIMARY KEY,
  concept_id        text NOT NULL REFERENCES concepts(concept_id),
  criterion_key     text NOT NULL CHECK (criterion_key ~ '^[a-z][a-z0-9-]*$'),
  edition           text NOT NULL CHECK (btrim(edition) <> ''),
  role              text NOT NULL CHECK (role IN ('definition','case_finding','diagnostic_component','severity','assessment','outcome')),
  component         text NOT NULL CHECK (btrim(component) <> ''),
  population        text NOT NULL,
  age               text NOT NULL,
  sex               text NOT NULL CHECK (sex IN ('male','female','all','as_reported')),
  method            text NOT NULL,
  normalization     text NOT NULL,
  threshold_kind    text NOT NULL DEFAULT 'numeric' CHECK (threshold_kind IN ('numeric','categorical')),
  comparator        text CHECK (comparator IN ('<','<=','>','>=','=')),
  value             numeric,
  unit              text,
  note              text,
  evidence_id       text NOT NULL REFERENCES records(evidence_id),
  locator           jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- 取込時（AI 補助）に確認できた範囲。人の照合ではない
  check_scope       text NOT NULL DEFAULT 'not_accessible' CHECK (check_scope IN ('primary','official_summary','not_accessible')),
  data_status       text NOT NULL DEFAULT 'not_verified' CHECK (data_status IN ('reported','not_reported','not_verified','not_accessible')),
  extracted_by_kind text NOT NULL CHECK (extracted_by_kind IN ('human','ai')),
  ai_run_id         bigint REFERENCES ai_runs(ai_run_id),
  import_key        text,
  verified_by       text REFERENCES reviewers(reviewer_id),
  verified_at       timestamptz,
  sort_order        integer NOT NULL DEFAULT 100,
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (concept_id, criterion_key),
  CHECK (jsonb_typeof(locator) = 'object'),
  CHECK ((verified_by IS NULL) = (verified_at IS NULL)),
  CHECK (verified_by IS NULL OR data_status <> 'not_verified'),
  CHECK (extracted_by_kind <> 'ai' OR ai_run_id IS NOT NULL),
  CHECK (unit IS NULL OR btrim(unit) <> ''),
  -- 区分の基準は数値の境界を持たない
  CHECK (threshold_kind = 'numeric' OR (comparator IS NULL AND value IS NULL AND unit IS NULL)),
  -- 人が照合した「記載あり」：原文中の位置が必要。数値の基準は不等号・値・単位が揃う
  CONSTRAINT concept_criteria_verified_locator CHECK (
    verified_by IS NULL OR data_status <> 'reported' OR btrim(COALESCE(locator->>'section', '')) <> ''),
  CONSTRAINT concept_criteria_verified_boundary CHECK (
    verified_by IS NULL OR data_status <> 'reported' OR threshold_kind = 'categorical'
    OR (comparator IS NOT NULL AND value IS NOT NULL AND unit IS NOT NULL))
);
CREATE UNIQUE INDEX concept_criteria_import_key ON concept_criteria (import_key) WHERE import_key IS NOT NULL;
CREATE INDEX concept_criteria_by_evidence ON concept_criteria (evidence_id);

-- 照合後に内容が変わったら照合を失効させる。人が照合し直す更新（verified_at を新しくする）は失効させない
CREATE FUNCTION trg_concept_criterion_verification() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.verified_by IS NOT NULL
     AND NEW.verified_by IS NOT DISTINCT FROM OLD.verified_by
     AND NEW.verified_at IS NOT DISTINCT FROM OLD.verified_at
     AND ROW(NEW.concept_id, NEW.criterion_key, NEW.edition, NEW.role, NEW.component, NEW.population, NEW.age, NEW.sex, NEW.method,
             NEW.normalization, NEW.threshold_kind, NEW.comparator, NEW.value, NEW.unit, NEW.note, NEW.evidence_id, NEW.locator, NEW.data_status)
         IS DISTINCT FROM
         ROW(OLD.concept_id, OLD.criterion_key, OLD.edition, OLD.role, OLD.component, OLD.population, OLD.age, OLD.sex, OLD.method,
             OLD.normalization, OLD.threshold_kind, OLD.comparator, OLD.value, OLD.unit, OLD.note, OLD.evidence_id, OLD.locator, OLD.data_status) THEN
    NEW.verified_by := NULL;
    NEW.verified_at := NULL;
    NEW.data_status := 'not_verified';
    INSERT INTO audit_events (actor, action, target, detail)
    VALUES ('db-trigger', 'verification_invalidated', 'criterion:' || OLD.criterion_id,
            jsonb_build_object('table', 'concept_criteria', 'concept_id', OLD.concept_id, 'previous_verified_by', OLD.verified_by));
  END IF;
  IF NEW.verified_by IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.verified_by IS DISTINCT FROM OLD.verified_by
                                      OR NEW.verified_at IS DISTINCT FROM OLD.verified_at) THEN
    PERFORM require_active_reviewer(NEW.verified_by, 'verification');
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER concept_criterion_verification BEFORE INSERT OR UPDATE ON concept_criteria
  FOR EACH ROW EXECUTE FUNCTION trg_concept_criterion_verification();

-- 基準ページの保留：承認・公開の後に基準が変わったら、承認を失効させる（hold_since より前の承認は無効：0002 の has_valid_approval）
CREATE FUNCTION hold_reference_pages(p_concept text, p_reason text) RETURNS SETOF text AS $$
  WITH upd AS (
    UPDATE editorial_assets a
       SET editorial_status = CASE WHEN a.editorial_status IN ('approved','published') THEN 'needs_recheck' ELSE a.editorial_status END,
           hold_reason = p_reason,
           hold_since  = now()
     WHERE a.asset_kind = 'reference_page' AND a.concept_id = p_concept
       AND (a.editorial_status IN ('approved','published','needs_recheck')
            OR EXISTS (SELECT 1 FROM publication_events p WHERE p.asset_id = a.asset_id))
    RETURNING a.asset_id
  ), aud AS (
    INSERT INTO audit_events (actor, action, target, detail)
    SELECT 'db-trigger', 'hold_asset', u.asset_id, jsonb_build_object('concept_id', p_concept, 'reason', p_reason) FROM upd u
  )
  SELECT asset_id FROM upd;
$$ LANGUAGE sql;

CREATE FUNCTION trg_concept_criterion_changed() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM hold_reference_pages(OLD.concept_id, 'criterion removed (' || OLD.criterion_key || ')');
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM hold_reference_pages(NEW.concept_id, 'criterion added (' || NEW.criterion_key || ')');
  ELSIF (OLD.verified_by IS NOT NULL AND NEW.verified_by IS NULL)
     OR ROW(NEW.concept_id, NEW.edition, NEW.role, NEW.component, NEW.population, NEW.age, NEW.sex, NEW.method, NEW.normalization,
            NEW.threshold_kind, NEW.comparator, NEW.value, NEW.unit, NEW.note, NEW.evidence_id, NEW.locator, NEW.data_status)
        IS DISTINCT FROM
        ROW(OLD.concept_id, OLD.edition, OLD.role, OLD.component, OLD.population, OLD.age, OLD.sex, OLD.method, OLD.normalization,
            OLD.threshold_kind, OLD.comparator, OLD.value, OLD.unit, OLD.note, OLD.evidence_id, OLD.locator, OLD.data_status) THEN
    PERFORM hold_reference_pages(NEW.concept_id, 'criterion changed (' || NEW.criterion_key || ')');
    IF NEW.concept_id IS DISTINCT FROM OLD.concept_id THEN
      PERFORM hold_reference_pages(OLD.concept_id, 'criterion moved (' || OLD.criterion_key || ')');
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER concept_criterion_changed AFTER INSERT OR UPDATE OR DELETE ON concept_criteria
  FOR EACH ROW EXECUTE FUNCTION trg_concept_criterion_changed();

-- 利用条件の判断が取り消された・変わった場合も、その文献を引く基準ページを保留する
CREATE FUNCTION trg_record_rights_changed() RETURNS trigger AS $$
DECLARE c text;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status <> 'pending' AND NEW.status IS DISTINCT FROM OLD.status THEN
    FOR c IN SELECT DISTINCT concept_id FROM concept_criteria WHERE evidence_id = NEW.evidence_id LOOP
      PERFORM hold_reference_pages(c, 'rights changed (' || NEW.evidence_id || ': ' || OLD.status || ' -> ' || NEW.status || ')');
    END LOOP;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER record_rights_changed AFTER UPDATE ON record_rights
  FOR EACH ROW EXECUTE FUNCTION trg_record_rights_changed();

-- 訂正・撤回・新版で保留する資産に、その文献を基準の出典にしている基準ページを加える（0002 の関数を広げる。弱めない）
CREATE OR REPLACE FUNCTION hold_assets_for_evidence(p_evidence text, p_reason text) RETURNS SETOF text AS $$
  WITH affected AS (
    SELECT DISTINCT a.asset_id
      FROM editorial_assets a
      LEFT JOIN asset_versions v ON v.asset_id = a.asset_id
      LEFT JOIN asset_version_evidence e ON e.version_id = v.version_id
     WHERE a.primary_evidence_id = p_evidence OR e.evidence_id = p_evidence
        OR (a.asset_kind = 'reference_page' AND a.concept_id IN (SELECT c.concept_id FROM concept_criteria c WHERE c.evidence_id = p_evidence))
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

-- ---------------------------------------------------------------
-- 4. 基準ページの承認の前提（作業台・CLI・SQL のどれから承認しても同じく強制される）
-- ---------------------------------------------------------------
CREATE FUNCTION reference_page_blockers(p_asset text, p_version bigint) RETURNS text[] AS $$
DECLARE
  v_concept text; v_out text[] := '{}'; v_n integer; v_list text;
BEGIN
  SELECT concept_id INTO v_concept FROM editorial_assets WHERE asset_id = p_asset AND asset_kind = 'reference_page';
  IF v_concept IS NULL THEN RETURN v_out; END IF;
  SELECT count(*) INTO v_n FROM concept_criteria WHERE concept_id = v_concept;
  IF v_n = 0 THEN v_out := v_out || 'no criteria recorded for concept'; END IF;
  SELECT string_agg(criterion_key, ', ' ORDER BY criterion_key) INTO v_list FROM concept_criteria
   WHERE concept_id = v_concept AND (verified_by IS NULL OR data_status <> 'reported');
  IF v_list IS NOT NULL THEN v_out := v_out || ('criteria not human-verified as reported: ' || v_list); END IF;
  -- 引用文献：基準の出典と、対象版の根拠
  WITH cited AS (
    SELECT evidence_id FROM concept_criteria WHERE concept_id = v_concept
    UNION SELECT evidence_id FROM asset_version_evidence WHERE version_id = p_version
  )
  SELECT string_agg(c.evidence_id, ', ' ORDER BY c.evidence_id) INTO v_list FROM cited c
    LEFT JOIN record_rights r ON r.evidence_id = c.evidence_id
   WHERE r.status IS NULL OR r.status = 'pending';
  IF v_list IS NOT NULL THEN v_out := v_out || ('rights not decided by a human: ' || v_list); END IF;
  WITH cited AS (
    SELECT evidence_id FROM concept_criteria WHERE concept_id = v_concept
    UNION SELECT evidence_id FROM asset_version_evidence WHERE version_id = p_version
  )
  SELECT string_agg(c.evidence_id, ', ' ORDER BY c.evidence_id) INTO v_list FROM cited c
   WHERE c.evidence_id IN (SELECT evidence_id FROM evidence_with_open_notice UNION SELECT evidence_id FROM retracted_evidence);
  IF v_list IS NOT NULL THEN v_out := v_out || ('open or confirmed correction/retraction notice: ' || v_list); END IF;
  RETURN v_out;
END $$ LANGUAGE plpgsql STABLE;

CREATE FUNCTION trg_review_event_reference_page() RETURNS trigger AS $$
DECLARE v_blockers text[];
BEGIN
  IF NEW.action <> 'approve' THEN RETURN NEW; END IF;
  v_blockers := reference_page_blockers(NEW.asset_id, NEW.version_id);
  IF cardinality(v_blockers) > 0 THEN
    RAISE EXCEPTION 'cannot approve reference page %: %', NEW.asset_id, array_to_string(v_blockers, '; ');
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER review_event_reference_page BEFORE INSERT ON review_events
  FOR EACH ROW EXECUTE FUNCTION trg_review_event_reference_page();

-- 公開の時点でも同じ前提を確かめる（承認の後に通知が来た・権利が戻った場合に、公開イベントを作らせない）
CREATE FUNCTION trg_publication_event_reference_page() RETURNS trigger AS $$
DECLARE v_blockers text[];
BEGIN
  IF NEW.action <> 'publish' THEN RETURN NEW; END IF;
  v_blockers := reference_page_blockers(NEW.asset_id, NEW.version_id);
  IF cardinality(v_blockers) > 0 THEN
    RAISE EXCEPTION 'publication blocked for reference page %: %', NEW.asset_id, array_to_string(v_blockers, '; ');
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER publication_event_reference_page BEFORE INSERT ON publication_events
  FOR EACH ROW EXECUTE FUNCTION trg_publication_event_reference_page();

-- ---------------------------------------------------------------
-- 5. 作業台の記録を基準行にも使う（照合・修正・削除の前後の値を残す）
-- ---------------------------------------------------------------
ALTER TABLE verification_events
  ADD COLUMN criterion_id bigint REFERENCES concept_criteria(criterion_id) ON DELETE SET NULL,
  ADD COLUMN concept_id text REFERENCES concepts(concept_id),
  DROP CONSTRAINT verification_events_target_kind_check,
  ADD CONSTRAINT verification_events_target_kind_check CHECK (target_kind IN ('outcome','field','criterion')),
  DROP CONSTRAINT verification_events_action_check,
  ADD CONSTRAINT verification_events_action_check CHECK (action IN ('verify','correct','mark_not_reported','unverify','remove','add')),
  ADD CONSTRAINT verification_events_criterion_target CHECK (target_kind <> 'criterion' OR concept_id IS NOT NULL),
  -- 追加にも、照合した出典と位置を必須にする
  ADD CONSTRAINT verification_events_add_locator CHECK (action <> 'add' OR (source_url IS NOT NULL AND locator IS NOT NULL AND length(trim(locator)) > 0)),
  -- 削除には理由を必須にする
  ADD CONSTRAINT verification_events_remove_note CHECK (action <> 'remove' OR length(trim(COALESCE(note, ''))) > 0);

ALTER TABLE review_issues
  ADD COLUMN criterion_id bigint REFERENCES concept_criteria(criterion_id) ON DELETE SET NULL;

COMMIT;
