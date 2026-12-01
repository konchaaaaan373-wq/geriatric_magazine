-- 監修作業の実測（O02）の2：作業台の送信1回ごとの所要時間（画面を描いてから記録できるまで）。
-- verification_events.elapsed_ms は研究の照合だけを測る。基本概念（Reference）の項目の照合、記事の編集、承認などは、
-- 照合記録が追記専用で後から時間を書き込めないため、この表に送信ごとに1行を足す。
-- 計画の目安（残りの作業の見積り、どの操作に時間がかかるか）のための記録で、評価や承認・公開の条件には使わない。
BEGIN;
CREATE TABLE review_timings (
  timing_id   bigserial PRIMARY KEY,
  reviewer_id text NOT NULL REFERENCES reviewers(reviewer_id),
  op          text NOT NULL CHECK (op ~ '^[a-z][a-z_]{0,39}$'),
  asset_id    text,                      -- 対象が資産のとき（研究の照合などは空）
  items       integer NOT NULL CHECK (items >= 1 AND items <= 1000),  -- まとめて照合した項目の数（1回の送信で複数）
  elapsed_ms  integer NOT NULL CHECK (elapsed_ms >= 0 AND elapsed_ms <= 21600000),  -- 6時間を超える記録は作らない
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX review_timings_op ON review_timings (op, created_at);
COMMIT;
