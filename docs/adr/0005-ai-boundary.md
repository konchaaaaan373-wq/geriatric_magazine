# ADR-0005 AIは差し替え可能な境界の内側に置き、既定で無効にする

- 状態：採用（2026-11-28）

## 決定
- `pipeline/ai/boundary.ts` の `AiProvider` インタフェースだけに依存する。既定は `NullProvider`（呼び出すと失敗）。
- `GuardedAi` が、情報源ごとのAI処理権限（`source_permissions.ai_process`）と予算上限を毎回確認する。上限に達したら停止し、別の有料APIへ自動で切り替えない。
- AIの出力は必ず `ai_runs` に記録し、AIが作った版は `created_by_kind='ai'` とする。
- AIは承認者になれない（`reviewers.actor_kind` は 'human' のみ許可するCHECK制約）。
- 有料API呼び出しは本人の承認まで無効（`PIPELINE_AI_ENABLED=false`、`paidServicesEnabled` は定数 false）。

## 試作での扱い
- 訳題・テーマ解説・一般向け記事の下書きは、この開発セッション内で Claude が作成した（外部APIの有料呼び出しなし）。入力は書誌情報と一般的な老年医学の概念のみで、抄録・本文は入力していない。`ai_runs` に provider 'claude-code-session' として記録。
