# PR #6 の差分採否と旧 PR #2 の処置（2026-11-30、Claude）

対象：PR #6（`fix/visual-quality-review-20261129`、head `ccc09ac`、起点 main `56f9c99`）。取込先：`claude/youthful-mccarthy-0pqhtt`（PR #7・#8 統合後、基本概念を追加した状態）。
バックログ I03「PR #6 画面改善の限定取込・旧 #2 整理」。PR #6 は旧 main を起点にしているため一括マージせず、ファイル単位で採否を決めた。

## 採否表

| 部品 | 判断 | 理由・取り込み方 |
|---|---|---|
| 公開0件のトップ（空の検索と「まだない」の重複を掲載状況とテーマ導線に置換） | 採用 | `src/pages/index.astro`。基本概念の導線（U01）を同じページに追加 |
| 研究一覧：0件でフィルター・件数を隠す、詳しい条件を `details` に、URL に条件があれば自動で開く、検索索引の取得失敗時にサーバー描画を残す | 採用 | `src/pages/evidence/index.astro`。模式表示の分岐（`isDesignSpecimen`）は除いた |
| `[hidden]` を author の `display:flex` より優先（ページ送りが隠れない不具合） | 採用 | `src/styles/global.css` |
| 見出しの `text-wrap: balance`、状態ラベルの折り返し許可・文字の拡大 | 採用 | 同上 |
| SP ナビの安定した2列、狭幅でヒントを隠す | 採用 | `src/layouts/Base.astro`（基本概念を足した5項目でも320pxで横はみ出しなし） |
| 一覧・検索再描画・記事の参照研究から DOI / PubMed へ直接進むリンク（識別子の型を確かめ、任意の URL は受け取らない） | 採用 | `src/lib/source-link.ts`、`EvidenceRow.astro`、`evidence-index.ts`、`search.ts`（索引の任意項目 `source`）、`learn/[slug].astro` |
| 研究詳細（preview）：数値の直下に原文位置・AI 照合メモ、確認範囲の注意書き | 採用 | `src/pages/evidence/[id].astro`。PR #7 の照合済み表示（`verifiedLabel`）と併存させた。public には出ない |
| 「現在自動収集中」など運用と異なる説明の修正 | 採用 | `methods.astro`、研究一覧・詳細・トップの文言 |
| テーマ・読みもの一覧の空状態（`EmptyState`） | 採用 | `topics/`、`learn/index.astro` |
| `data/work-import/article-manifest.json` の version 1→2（本文の version=2 との不一致の修正） | 採用 | 取込（`work-review.ts`）は manifest の version を使わないため、版ハッシュ・公開用スナップショットは変わらない |
| `data/work-import/quality-review.json` のライセンス URL の https 化 | 採用 | 同じ文献の同じライセンス。値の意味は変わらない |
| 研究20件の数値・記事6本の第2版 | 取込済み | PR #5（`48fd989`）で同じ内容を取込済み。差分なし |
| `review:pack`（`scripts/build-review-pack.ts`、`pipeline/review/work-review.ts` ほか、`integrated-review-baseline.json`） | 見送り | PR #6 の後に統合された監修作業台（ADR-0010）が同じ `quality-review.json` を取り込み、照合・承認まで一か所で扱う。別の監修経路を増やさない（バックログ「共有作業台の複製を作らない」） |
| 表示用の模式ビルド（`build:specimen` の旧案、`design-specimen.ts`、`DesignSpecimenFigure`、`DESIGN_SPECIMEN`） | 見送り | 基本概念の検証用ビルド（`npm run build:specimen`、ADR-0012）が組み込みDBで取込→承認→公開まで通し、公開画面（概念ページ）の試験を担う。研究・記事が入った公開画面の試験は、架空の論文を作らない方法を別途検討する（下記「残る課題」） |
| `tests/quality/`・`playwright.quality.config.ts`・CI の追加ジョブ | 見送り | 上の模式ビルドに依存。必要な確認（出典リンクの再描画、書誌のみの研究で数値を作らない、OPTiMISE の原著内不一致の表示と狭幅の表）は `tests/e2e/site.spec.ts` に移植した |
| `tests/unit/visual-quality.test.ts` | 一部採用 | `primarySource` の試験だけを `tests/unit/concepts.test.ts` に移植 |

## 確認
- `npm run check`、`npm test`（125件）、`npm run test:db`（107件）、`npm run build`（漏えい検査）、`npm run build:specimen`、`npm run e2e`（44件）がすべて合格（2026-11-30、この取込の時点）。
- 公開用スナップショット（`data/published/public/snapshot.json`）は変わらない（`snapshot:publish --check` で changed=false）。

## 旧 PR #2 の処置（提案）
PR #2（`work/evidence-pipeline-phase2`、Draft）の内容は、次の経路ですべて取込済みか、意図的に置き換えた。
- 収集コネクタ・HTTP・検索窓 → PR #3（ADR-0009）で `pipeline/collect/` に統合
- 20研究の再照合・記事6本の第2版・`work-quality/1` → PR #5 で取込
- JSON 状態・独自の公開ゲート・旧パッチ → DB の公開ゲートで置換（復活させない）

PR #2 は**マージせずにクローズすることを提案**する（クローズは本人の判断。Claude は GitHub 上の操作を行っていない）。

## 残る課題
- 研究・記事が承認・公開された状態の公開画面の試験：実在の論文を「承認済み」と見せる模式は作らない。架空の識別子（`SPECIMEN-`）で公開スナップショットを作り、公開ゲートと漏えい検査の対象にする案を、統合担当が別に検討する。
