# アーキテクチャ

## 全体の流れ

```
情報源（PubMed ほか、利用条件を確認済みのもの）
  │  pipeline/sources/*      取得（間隔制御・再試行・件数検証）
  ▼
ingestion_runs ── 排他（情報源ごとに実行中1件）・失敗時は最終成功地点を進めない
  │  pipeline/ingest.ts      識別子で重複統合 → records / identifiers / record_versions
  ▼
構造化（study_fields / outcomes / assessments）   すべて「未照合」から開始
  │
下書き（editorial_assets / asset_versions）       AI利用は ai_runs に記録
  │  pipeline/editorial.ts
人のレビュー（review_events）  ── DBトリガ：内容ハッシュ一致・現行版のみ・人のみ
  │
公開（publication_events）     ── DBトリガ：有効な承認がなければ拒否
  │
live_assets ビュー（公開中かつ承認有効かつ保留なし）
  │  pipeline/snapshot.ts    selectForChannel（純関数）
  ▼
data/published/public/snapshot.json   公開用。リポジトリで管理（npm run snapshot:publish、内容が同じなら書き換えない）
data/snapshots/preview/snapshot.json  試作用。手元の生成物（Git管理外）
  │  Astro 静的ビルド（src/）  DBには接続しない
  ▼
dist/（公開版）→ scripts/verify-public-build.ts（漏えい検査）→ 配信
dist-preview/（試作版）→ アクセス制限のある配信先のみ（ADR-0006）
```

## 訂正・撤回の伝播
- 撤回・訂正・懸念表明を「候補」として記録 → 人が確認すると、その研究を参照するすべての編集資産（主根拠・各版の参照研究）を `needs_recheck` にし、`hold_reason` を設定する（`hold_assets_for_evidence`）。
- 保留中は `live_assets` から外れる。保留より前の承認は無効で、再レビューが必要。
- 原文の訂正・撤回通知・新版を取り込んだ場合も同じく即保留。単なる書誌更新は確認候補を作る。
- 臨時経路：`npm run review -- emergency-unpublish <asset> <actor> <理由>` → スナップショット → 再ビルド。

## ディレクトリ

| パス | 内容 |
|---|---|
| `db/migrations/` | 版付きSQL（適用後に改変しない） |
| `pipeline/` | 取込・編集状態・スナップショット・バックアップ・CLI（Node + TypeScript、`tsx` で実行） |
| `pipeline/sources/` | 情報源ごとのコネクタ。現在は PubMed とファイル取込のみ |
| `pipeline/ai/` | AI境界（既定は無効） |
| `data/seed/` | 情報源台帳、PubMed 書誌（2026-11-28取得）、編集下書き |
| `data/published/public/` | 公開用スナップショット（承認済みのみ、Git管理。公開ビルドの入力） |
| `data/snapshots/` | 手元の生成物（Git管理外） |
| `src/` | Astro サイト。`src/lib/data.ts` がスナップショットの唯一の入口 |
| `scripts/` | 公開ビルド検査、性能測定、スクリーンショット |
| `tests/unit` `tests/db` `tests/e2e` | 単体・DB結合・ブラウザ |

## 安全装置の所在（どこで強制しているか）

| 要件 | 強制する場所 |
|---|---|
| AIは承認者になれない | `reviewers.actor_kind` CHECK（DB） |
| 承認のない版は公開できない | `trg_publication_event` / `has_valid_approval`（DB） |
| 改訂すると承認が失効 | 新版で `draft` に戻る＋承認は版とハッシュに紐づく（DB） |
| 撤回時の公開停止 | `trg_integrity_event` → `hold_assets_for_evidence`（DB） |
| 照合は人だけ・根拠位置が必要・内容を変えると失効 | `trg_study_field_verification` / `trg_outcome_verification`、CHECK（DB。ADR-0011） |
| 通知の裁定には人・理由が必要、種類は変更不可 | `integrity_adjudication_recorded` CHECK、`trg_integrity_event_guard`（DB。ADR-0011） |
| 同時取込の禁止 | 部分一意索引 `ingestion_one_running_per_source`（DB） |
| 公開物に未承認を含めない | `selectForChannel`（純関数・単体テスト）＋ `verify-public-build`（ビルド後検査） |
| 外部取得・AI・課金・定期実行は既定で無効 | 環境変数フラグ、`paidServicesEnabled=false`、`daily.yml` の schedule 無効 |
| 公開の承認前は検索エンジンに出さない（2026-12-11 承認済み） | 本番の公開版だけ `ALLOW_INDEXING=true`。それ以外の配信は noindex meta・robots 全拒否・X-Robots-Tag（ビルド検査と `scripts/netlify-build.ts`） |

## 三本柱と Reference のクラスタ（ADR-0013）
- Reference の恒久URLは目録 `pipeline/reference/catalog.ts`（目次と書誌だけ）が決める。本文は concept 資産の承認済みの版。
- 基準の値は基準ページにだけ置き、比較表と SVG 図（`/figures/*.svg`）は公開中の基準ページから導出する（`pipeline/reference/figure-table.ts` → `FigureTableView.astro` / `svg.ts`）。
- Perspective は asset_kind='perspective'。文ごとの主張の種類・出典・署名を DB（`perspective_blockers`）が承認・公開の前に確かめる。
- SEO：canonical（`SITE_URL`）・パンくず・構造化データ（公開中の版だけ）・サイトマップ（承認済みのみ）。noindex は 2026-12-11 の公開承認で本番だけ解除（検索結果などページごとの noindex は維持）。

