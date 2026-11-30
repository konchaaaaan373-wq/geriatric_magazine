-- 監修作業の実測（O02）：作業台で画面を開いてから照合・修正を記録するまでの時間。
-- 監修の待ち行列の大きさと所要時間を見積もるための記録で、評価や承認の条件には使わない。
BEGIN;
ALTER TABLE verification_events
  ADD COLUMN elapsed_ms integer CHECK (elapsed_ms IS NULL OR elapsed_ms >= 0);
COMMIT;
