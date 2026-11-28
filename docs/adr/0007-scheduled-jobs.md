# ADR-0007 日次処理は GitHub Actions、本稼働は承認後

- 状態：採用（定期実行は無効のまま）

## 決定
- `.github/workflows/daily.yml` は `workflow_dispatch`（手動）のみ。`schedule` はコメントアウト。
- 日次処理：取込（外部取得フラグが false なら skipped を記録）→ public/preview スナップショット → 内容ハッシュ比較 → 変わったときだけ `deploy_needed=true`。
- 排他：情報源ごとに実行中の取込は1件（部分一意索引）。異常終了は `recoverStaleRuns` で解除。GitHub Actions 側も `concurrency` で直列化。
- 欠損回収：最終成功地点から3日重ねて、最大7日の窓に分けて再取得。失敗した窓は最終成功地点を進めない。
- 臨時経路：重大な訂正・撤回は `npm run review -- emergency-unpublish` で日次を待たずに外し、再ビルドする。

## 理由
- 追加のサーバーやスケジューラ契約が不要で、ログがリポジトリと一緒に残る。

## 未決定
- 本番DB・配信先・秘密情報（DB接続文字列）の置き場所。本稼働は本人の承認後。
