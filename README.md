# 老年医学マガジン

世界の老年医学のエビデンスを集め、専門医だけでなく、医療・介護に関わる人と市民に届けるサイトの試作（Phase 2）。

> 老年医学は、専門医だけでは完結しない。

- 医療者向け：研究デザイン・対象・結果と95%信頼区間・限界・高齢者への適用可能性を、原文に沿って示す。
- 一般向け：研究で分かっていることを、平易な言葉で。
- 医学的内容は、人が原文と照合して承認した版だけを公開する（DBで強制）。
- 三本柱：**基本概念・診断基準**（`/reference/`、版別の基準ページと新旧比較）／**最新研究**（`/evidence/`）／**論説**（`/perspectives/`）。ADR-0013。

**現状**：非公開の試作。人の監修者が未定のため、公開版（public）の研究・記事は0件。試作版（preview）は PubMed の書誌21件と、AIによる下書き（未監修）を表示する。

## 役割分担
サイト本体・共通データ仕様・技術基盤の統合は Claude Code が担当します。Work の収集コネクター（`pipeline/collect/`）、検証データ（模式データ `data/specimen/work-import/`。実研究の下書きは非公開の受け渡し：ADR-0016）、テスト等への修正は独立ブランチの PR で提案し、統合前に確認します（ADR-0009）。

現在は開発段階です。本番公開、ドメイン購入、有料契約、定期ジョブの本稼働は別途承認が必要です。患者情報、秘密情報、個人用の運用文書をこのリポジトリに含めません。

## 必要なもの
- Node.js 22.23.4 以上（推奨 24、`.nvmrc`）
- PostgreSQL 16 以上（ローカル）
- pg_dump / pg_restore（バックアップ機能を使う場合）

## はじめかた
```sh
cp .env.example .env          # 値は各自の環境に合わせる。.env は Git に入れない
npm ci
createdb gm_dev && createdb gm_test
export DATABASE_URL=postgres://postgres@127.0.0.1:5432/gm_dev
npm run db:migrate
npm run db:seed               # 情報源台帳・PubMed書誌（ファイル取込）・編集下書き
npm run snapshot -- preview
npm run snapshot -- public
npm run dev                   # http://localhost:4321（preview チャネル）
```

## 公開までの流れ（ADR-0015）
正本DBは本人の PC の PostgreSQL に置き、監修作業台で照合・承認し、承認済みだけの公開用スナップショットをコミットして配信します。
最初の準備は `npm run setup:local`。手順は [docs/operations/local-canonical-db.md](docs/operations/local-canonical-db.md)。準備ができたか、何が足りないかは `npm run doctor`（読み取り専用の点検。次にすることを順に示す）。
要約の監修を待たずに、人が原典と照合した書誌カードで研究を先に出せます（作業台の `/cards`）。

## ビルドと検査
```sh
npm run gate                  # 完了の定義（境界検査・型・単体・DB・公開ビルド）を1段1行で。--e2e で画面も。ログは .cache/gate/
npm run brief                 # 作業開始時の確認：main との差・開いている PR と同じファイルの変更・CI
npm run ci:status             # いまのコミットの CI の結果を1件1行で。失敗した job は失敗した段の原因の行だけ
npm run check                 # Astro + TypeScript の型検査
npm run build                 # 公開版を dist/ に生成し、漏えい検査まで実行
npm run build:preview         # 試作版を dist-preview/ に生成（アクセス制限のある場所にだけ置く）
npm test                      # 単体テスト（DB不要）
DATABASE_URL_TEST=postgres://…/gm_test npm run test:db   # DB結合テスト（gm_test を毎回作り直す）
npm run build:preview && npm run e2e                     # ブラウザテスト（幅320〜1440・キーボード・axe）
npm run perf -- 1000 10000 50000                         # 模式データでの性能測定
npm run review:serve -- --reviewer <id>                  # 監修作業台（手元専用、パスフレーズで本人確認。docs/review-workbench.md・ADR-0014）
npm run verify:repo                                      # リポジトリ境界の検査（未監修の受渡し・私的な出力・DBダンプ・秘密らしき文字列）
npm run import:reference -- <非公開ファイル>              # 基本概念（フレイル・サルコペニア等）を取込（ADR-0012、未監修本文はリポジトリに入れない）
npm run reference:build -- <private-input.json> <empty-private-output-dir> # 基本概念の閲覧・受渡し資料のみ。DB取込/承認/公開はしない
npm run reference:split -- <入力> <割付> <出力>              # 1概念のページを Reference の目録（クラスタ）のページへ分ける（ADR-0013、すべて非公開ファイル）
npm run import:perspective -- <非公開ファイル>             # 論説の下書きを編集部署名の AI の版として取込（ADR-0013）
npm run snapshot:publish                                 # 公開用スナップショットの更新（ADR-0006）
```

## 照合と裁定（人の作業）
人が原文と照合した値と、人が裁定した訂正・撤回通知だけが公開の判断に使われます（DBで強制、ADR-0011）。
```sh
npm run verify -- progress                 # 照合の進み具合（照合・訂正は npm run review:serve の作業台で）
npm run verify -- metrics                  # 監修作業の実測（照合1件の所要時間・残りの量・見積り）
npm run verify -- list GME-000031          # 原文と見比べる一覧
npm run integrity -- list                  # 未裁定の通知
```
コマンドの一覧は `docs/data-spec.md` §8。

## 既定で無効にしているもの（変更には本人の承認が必要）
外部APIからの自動取得、AI APIの有料呼び出し、定期実行（日次ジョブ）、本番デプロイ、検索エンジンへの公開。詳しくは `docs/status.md`。

## 文書
- [AGENTS.md](AGENTS.md)：開発に参加する人とAIエージェント向けの規則（CLAUDE.md も同じ内容を参照）
- [docs/status.md](docs/status.md)：進捗、担当、未実装・未検証の一覧
- [docs/runbook-reference.md](docs/runbook-reference.md)：基本概念・診断基準を本人の PC の正本DBで照合・承認・公開するまでの手順
- [docs/architecture.md](docs/architecture.md)、[docs/data-spec.md](docs/data-spec.md)（外部作業者向け接続仕様）
- [docs/adr/](docs/adr/)：技術選定の記録
- [docs/design-system.md](docs/design-system.md)、[docs/editorial-guide.md](docs/editorial-guide.md)
- [docs/quality/report.md](docs/quality/report.md)：テスト・性能・画面確認の結果


## 画面品質の模式検査（Work PR #6 から取り込み）

```sh
npm run build:specimen
npm run test:quality
QUALITY_BUILD=specimen npm run test:quality
```

模式データのビルドは `dist-specimen/` のみに出力する、ローカル表示試験用です。
実研究・DOI/PMID・監修者を作らず、全ページに模式データの表示を出します。
通常の公開用スナップショット、DB、Netlify のビルド入口には組み込みません。
PR #6 の監修資料 CLI（`review:pack`）は監修作業台と重複するため取り込んでいません（照合・承認は作業台に一本化）。

PR #2 を丸ごと取り込まず、必要な差分だけ現行配置へ移した理由は
[統合引継ぎ](docs/work/visual-quality-integration-20261129.md)を参照してください。
