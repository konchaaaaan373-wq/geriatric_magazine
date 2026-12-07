# 状態・担当・未実装の一覧（共有ファイル）

最終更新：2026-12-07（Claude、下線つきの文字リンクの廃止：レビューの指摘の修正と統合。同日、session pensive-knuth が L1-004a の取込の入力の種類と取込前の確認を担当に追加。以前：2026-12-06 Claude、テーマの挿絵の微修正と図像つきの名前の折り返し。同日、session dreamy-cori が L1-001 を統合済みにし、L1-002〜L1-004 の非公開の下書き・選定と試験DBでの検証を記録。続けて、公開反映の指示に対し本人の Mac に接続できないことを記録し、公開前の点検を `npm run doctor` に追加）。作業を始める人・AIは、まず「担当」に自分の範囲を書いてからコミットしてください。

## 本人の方針（優先順位）

- 2026-12-01：当面は、エビデンス（研究の紹介）と記事を淡々と（無機的に）出し続けることを優先する。インタビューと論説（Perspective）は、軌道に乗って事業化した後に出す。論説の仕組み（ADR-0013）は試作のまま置き、追加の作業は事業化まで行わない。
- 2026-12-01 の決定（ADR-0015）：①要約を待たずに書誌カード（AI の文章なし）を、人が原典と照合・承認すれば公開版に出す ②当面は本人ひとりが全役割（照合・医学監修・利用条件・公開・裁定。自己承認可）③正本DBは本人の PC の PostgreSQL（`docs/operations/local-canonical-db.md`）④PubMed の抄録を取得して内部DBにだけ置き、AI の下書きに使ってよい（抄録は公開しない。DB への許可の記録は本人の正本DBで行う）
- 2026-12-01（PR #23 の後）の優先順位：①本人の Mac での正本DB・監修作業台の運用準備と初回運用の支援 ②監修の操作数・所要時間の削減（本人一人で多数の研究・記事を処理し続けられる仕組み） ③低栄養・嚥下・口腔機能・CGA の Reference ④重要研究の収集・構造化・記事候補の生成の効率化 ⑤模式データで、書誌カードの承認・公開・サイトマップ・検索・構造化データ・漏えい検査を通す回帰試験 ⑥バックログを main と照合し、完了を整理して新しい課題を見つける。人の監修や他セッションの作業を待つことを理由に開発を止めない。分担はこの担当表で管理し、重複しない作業から着手する。

## 担当（同時編集を避けるため）

| 範囲 | 担当 | 状態 | 備考 |
|---|---|---|---|
| 承認済みの内容の一括公開と公開用PR作成（`pipeline/review/{publish-pr,render-publish,render-concept}.ts`、`scripts/{review-server,publish-pr}.ts`、対応試験・運用文書） | Work | 実装（2026-12-06、`fix/autonomous-reference-publish-20261206`）。単体295件・型検査・公開ビルド/漏えい検査に合格。DB/e2eはCIで確認する | 本人の「許可は一切不要。この段階でなぜ許可を求める」という指示を反映。既存の医学監修・利用判断・公開ゲートを再利用し、個別の公開操作とPR作成を一度に実行。接続不足と許可不足は分ける。Work実装の自己検証。正本DBの承認状態・取込・実医学データの公開は未確認。ローカルにはPostgreSQLとChromium実体がなく、DB/e2eは未実施（CI待ち）。`brief` はgh未認証でJSONを読めず、GitHub接続でmain/PRを確認 |
| 基本概念リファレンス制作支援（`pipeline/reference/` `scripts/build-reference-review.ts` `tests/unit/reference-*` `tests/e2e/reference.spec.ts` `docs/work/reference-*`、既存CIの模式JPEG保存step） | Work | 統合済み（PR #8 を統合PRに取込） | 医学本文/診断値は非公開受渡し、公開repoは汎用コードと模式fixtureのみ |
| 基本概念の取込・監修・公開（`db/migrations/20261130000200` `pipeline/concept/` `pipeline/import/reference.ts` `pipeline/review/render-concept.ts`） | Claude | 試作完了（ADR-0012） | 項目ごとの原典照合・原典の利用判断・版と差分・承認を作業台に統合。公開は承認済みのみ。公開URLは ADR-0013 で `/reference/` に移行 |
| 三本柱とReferenceクラスタ（`pipeline/reference/catalog.ts` `figure-table.ts` `svg.ts` `split.ts` `src/pages/reference/` `src/pages/figures/` `src/lib/reference.ts` `src/lib/figures.ts` `src/lib/seo.ts` `src/components/FigureTableView.astro` `Breadcrumbs.astro`、トップ・ナビ） | Claude（session「老年医学マガジン開発戦略」） | 試作完了（ADR-0013） | 目録＝恒久URLの正本（医学的内容なし）。基準の値は基準ページにだけ置き、比較表・SVG図は公開中の基準ページから導出 |
| Perspective（論説）（移行 `20261130000500` `pipeline/perspective/` `pipeline/import/perspective.ts` `src/pages/perspectives/`） | Claude（同上） | 試作完了（ADR-0013） | 文ごとの主張の種類と出典を必須化。実在の執筆者の論説は人の版・公開表示の同意・版への署名を DB が確認 |
| フレイル・サルコペニアの各ページの医学本文・基準値（非公開の受け渡し） | Work（制作）＋人（監修） | Work の2ページを17ページに分割した非公開の受け渡しを作成（Claude、項目IDのまま移動・内容は不変）。承認0 | 分割の割付・align_key の提案は AI。監修者の項目照合の対象 |
| DBスキーマ・移行・パイプライン（`db/` `pipeline/`） | Claude | Phase 2 試作完了 | 変更は ADR と PR で |
| サイト（`src/`）・デザインシステム | Claude | Phase 2 試作完了 | |
| テスト・CI（`tests/` `.github/`） | Claude | 試作完了 | |
| 通知の裁定・照合の確認の CLI（`pipeline/integrity.ts` `pipeline/verify.ts` `pipeline/cli-review.ts`、移行 `20261130000100`） | Claude | 試作完了（ADR-0011） | 照合の記録は作業台に一本化。`npm run verify` は読み取り専用 |
| 収集コネクタ（`pipeline/collect/`） | Work（修正PR）＋Claude（統合） | 統合済み（ADR-0009） | 外部取得は無効のまま |
| 監修作業台（`pipeline/review/` `scripts/review-server.ts`） | Claude | 試作完了（ADR-0010） | 手元専用。`docs/review-workbench.md` |
| 監修者の役割と本人確認・作業台の通知裁定と版の差分・照合の実測・日次の dry run・復元の検証・境界検査・日本語の同義語検索・品質の指標（`pipeline/auth.ts` `pipeline/review/{diff,metrics}.ts` `pipeline/daily.ts` `pipeline/backup.ts` `scripts/{backup-drill,backup-scale,verify-repo-boundary}.ts` `src/lib/search-vocab.ts`、移行 `20261201000100` `20261201000200` `20261201000300`、ADR-0014） | Claude（session youthful-mccarthy、ブランチ `claude/youthful-mccarthy-0pqhtt`） | 試作完了（PR #9 の上に移植。バックログ I07・I08・O02・O03・O05・S07・U03・E07、PR #7 の残り）。自己レビューの指摘11件を修正済み（同時試行でのロック回避・ID の有無の漏えい・裁定のやり直しの役割・作業台の役割の読み直し・略語の誤一致・動いている正本での復元訓練・基本概念の差分 ほか） | 三本柱・トップ/ナビ・図表・構造化データ・canonical・サイトマップは別セッション（`claude/focused-brown-wi9ufg`）の担当で触らない |
| 研究の照合の効率化・収集と下書きの準備・本人の PC の準備（`pipeline/review/actions.ts` の verifyMany、`pipeline/collect-add.ts`（npm run add:pmid）、`pipeline/drafts-prepare.ts`（npm run drafts:prepare）、`scripts/check-draft-provenance.ts`、`scripts/setup-local.ts`、`docs/operations/`） | Claude（session youthful-mccarthy） | 統合済み・セッション終了（2026-12-01）。未着手は `docs/handoff-youthful-mccarthy-20261201.md` | 基本概念の照合・回帰試験・doctor・Reference は session「開発戦略」の担当 |
| 研究の原文照合・構造化（`study_fields` `outcomes`） | 本人（2026-12-01 決定） | 実研究20件の AI 下書きを取込済み（PR #2 の再照合を反映）。残り19件の AI 下書き（PubMed 抄録のみから作成、要約19・項目229・効果量57）を非公開の Drive `Evidence_Drafts_20261201` に置いた（本人の正本DBに `npm run import:work -- <フォルダ>` で取り込む。README に研究ごとの要確認点）。人の照合は未着手 | 抄録の取得・AI 下書きへの利用は本人の許可（ADR-0015）。未監修の下書きは公開リポジトリに入れない |
| 公開リポジトリの境界の是正（PUB-01／P0：`data/specimen/work-import/` `data/seed/curated-bibliography-20261128.json` `scripts/verify-repo-boundary.ts` `pipeline/import/work-*.ts` `pipeline/seed.ts` `pipeline/cli.ts`（import-work）`scripts/setup-local.ts`、該当の試験、ADR-0016） | Claude（session sleepy-tesla、ブランチ `claude/sleepy-tesla-tovlsu`） | 実装（2026-12-02）。PR で本人の確認待ち | 実研究20件の下書き・自己検証・記事6本を HEAD から外し（Git 管理外の `private-work-import/`）、試験・CI・試作版は架空の模式データ（研究5件・記事3本）に置換。書誌20件は書誌シードとして公開に残す。境界検査は形式で判定（下書きの形式は模式の置き場以外で違反、模式の置き場では実在の PMID・DOI を拒否）。**履歴（`80f4350` 以前）には残る**。履歴・公開設定の扱いは本人の判断（下の承認待ち）。`data/seed/editorial.json` の AI 下書き（テーマ解説3・記事3・訳題21）は形式が違い未対応 |
| 未監修の AI 下書きの非公開化（Claude の分）・柱の名前・テーマの追加（`data/seed/editorial.json` `pipeline/seed.ts`（`seedEditorialDrafts`）`scripts/verify-repo-boundary.ts` `tests/db/helpers.ts`（`addTestArticles`）、柱の名前を含む `src/` の各ページ、`data/published/public/snapshot.json`） | Claude（session sleepy-tesla） | 実装（2026-12-02） | 訳題21件・テーマ解説3本・記事3本（Claude の AI 下書き）を公開シードから外し、Git 管理外の `private-work-import/editorial-drafts.json` があるときだけ登録。境界検査で再混入を拒否。柱の名前を「基本概念・診断基準」から「基本概念・基準」へ（食形態分類・処方適正化基準なども含むため）。Reference のうちテーマのなかった5領域にテーマ（低栄養と栄養・摂食嚥下・口腔機能・転倒・せん妄。名前だけで本文なし）を追加し、テーマ詳細から目録へ戻れるようにした。公開用スナップショットはテーマ8件に更新（研究・記事は0件のまま） |
| 配信版監査の表示課題（UI-07・UI-08・UI-09・UI-05：`pipeline/reference/catalog.ts` の `criteria_kind`/`pageTypeLabel`、`src/pages/{index,methods}.astro` `src/pages/reference/{index,[...path]}.astro` `src/pages/topics/[slug].astro` `data/site/organization.json`、該当の試験） | Claude（session sleepy-tesla、同上） | 実装（2026-12-02）。PR で本人の確認待ち | 基準ページ24件（制作対象23件・目次のみ1件。ほかに表示見本2件）に用途を付け、一覧・ページ見出し・作業台で「診断基準／食形態分類／処方適正化基準／リスク層別化／診療ガイドライン／評価ツール」を区別（種類の総称は「基準・分類」）。用途は基準名から判断した書誌上の分類（医学監修ではない）。各原典での確認は未検証（下の一覧）。トップの見出しは目録から数を導出（「基本概念の10領域」）。テーマ詳細から、本文が未公開でも公開の目録の領域へ戻れる（「本文は監修中」と区別）。読者向けの内部用語と Reference の注意書きを修正。柱の名前「基本概念・診断基準」と、テーマ3件に対応しない5領域（低栄養・嚥下・口腔・せん妄・転倒）の扱いは未決 |
| 一般向け記事・テーマ解説の執筆と監修 | 未定（人＋Work 下書き可） | AI下書き3本＋Work の記事下書き6本（取込済み・未承認） | `docs/data-spec.md` §6 の形式で受け渡し |
| 情報源の利用条件の確認 | 未定 | PubMed 書誌のみ確認済み | 台帳 `data/seed/sources.json` |
| 実画面品質改善（EmptyState、トップ/一覧/テーマ/読みもの、出典リンク、共通heading/ナビCSS、隔離した模式画面・対応テスト） | Work | 統合済み（PR #6 を選択的に取込） | 監修資料CLI（`review:pack`）は作業台と重複するため取り込まない。記事の版番号の整合（manifest v2）と権利URLの https 化は取込 |
| 公開経路の回帰試験（優先⑤：`tests/db/publish-path.test.ts`） | Claude（session「老年医学マガジン開発戦略」） | 実装（2026-12-01） | 模式の研究で、書誌カードの承認→公開→公開用スナップショット→実際の公開ビルド→サイトマップ・検索索引・構造化データ・漏えい検査を一続きで確認。カードの API は呼ぶだけ |
| 監修の操作数の削減（優先②） | 基本概念・記事：Claude（同上）／研究の項目・効果量・書誌カード：Claude（session youthful-mccarthy） | 着手（2026-12-01） | 作業台の共有ファイル（`scripts/review-server.ts` `pipeline/review/render.ts`）を触るときは相手に知らせる |
| 運用準備・初回運用（優先①） | `npm run doctor`（読み取り専用の点検）：Claude（同上）／`setup:local`・`docs/operations/local-canonical-db.md`：Claude（session youthful-mccarthy） | 着手（2026-12-01） | doctor は setup:local の手順へ案内する |
| 低栄養・嚥下・口腔機能・CGA の Reference（優先③） | 目録：Claude（同上）／非公開の下書き：Claude（優先度1を中心に42ページ）・Work（原典の表の確認）／医学本文の照合：本人 | 目録に4クラスタ・28ページを登録。非公開の下書き8本（せん妄・身体機能・薬剤・転倒を含む42ページ）を非公開 Drive に保存し、開発用 DB への取込を確認（2026-12-01、[一覧と未確認の点](work/reference-clusters-handoff-20261130.md)） | 書誌の事実（基準名・発行主体・年）を原典で確かめてから目録に入れる。医学本文・基準値は非公開の受け渡しだけ |
| 研究の収集・構造化・記事候補の生成（優先④） | Claude（session youthful-mccarthy） | 提案中（2026-12-01） | 収集・取込・自己検査の既存の担当範囲の延長 |
| バックログの照合（優先⑥：`docs/backlog-reconciliation-20261201.md`） | Claude（session「老年医学マガジン開発戦略」） | 着手（2026-12-01） | GERIATRICS-BACKLOG-001 と main の照合。新しい課題は担当の候補を付けて記録 |
| AI計算資源の使い分け（`docs/operations/ai-resources.md` `scripts/gate.ts`（npm run gate）`scripts/ci-status.ts`（npm run ci:status）`scripts/brief.ts`（npm run brief）`tests/unit/{gate,ci-status,brief}.test.ts`、AGENTS.md §6 の追補） | Claude（session fervent-edison） | 実装（2026-12-02）。PR #45 を統合 | 共通計測基盤は未稼働のため計測は「未取得」。独自の計測の仕組みは作らない |
| UI・デザイン・世界観の再構築（`src/styles/global.css` `src/layouts/Base.astro` `src/pages/index.astro` `src/components/{Mark,HeroScene,ThemeGlyph}.astro` `public/favicon.svg` `docs/design/`、各ページの見出し・色） | Claude（session hopeful-curie、ブランチ `claude/hopeful-curie-1aw142`） | 実装（2026-12-01） | 方針 `docs/design/direction.md`、監査と before/after `docs/design/review-20261201.md`。医学的内容・承認・公開方針（noindex）は変更なし。狭い画面のトップは、題・説明・目的別の近道3つが最初の画面に収まる（Reference の節の見出しは近道の下へ移動）。Mac・iPhone の実機は未確認 |
| トップ・ヒーロー・ナビの再設計と横断検索（`src/pages/index.astro` `src/layouts/Base.astro` `src/pages/search/` `src/lib/{home,site-search,search}.ts` `src/pages/evidence/index.astro` の名称と URL の更新、`src/pages/reference/[...path].astro` の版の日付、`src/components/{TopicIndex,HeroScene}.astro`、`scripts/verify-public-build.ts` の検索索引の検査、対応する試験、`docs/design/`） | Claude（session focused-meitner、ブランチ `claude/focused-meitner-yb8i0w`） | 統合済み（PR #50、2026-12-04 本人の指示でマージ）。コードレビューの指摘8件は修正済み | ブランド表現「ひらかれた老年医学へ。」を最大の見出しに、標語は理念の節へ。件数（0・少数・多数）でトップの並びを変え、テーマの索引で領域の重複をなくした（トップの領域数の表示はやめた）。公開データだけの横断検索 `/search/`（noindex・サイトマップ外・漏えい検査つき）。柱の名前を「最新研究」に統一、挿絵に車いすの人と肌・髪の多様性。評価・測定・課題は `docs/design/home-ia-20261203.md`。医学的内容・承認・公開方針（noindex）は変更しない |
| サイトの定義と、その続き（`docs/design/site-definition.md`、研究の掲載日 `listed_at`（`pipeline/snapshot{,-types}.ts` の追加のみ・`docs/data-spec.md`）、テーマのページの一体表示と研究の比較表（`src/pages/topics/{[slug],index}.astro` `src/components/{EvidenceCompare,EvidenceRow,EmptyState}.astro` `src/lib/{evidence-compare,evidence-index,search}.ts` `src/pages/evidence/`）、テーマの挿絵 `src/components/{ThemeScene,ScenePerson,ThemeGlyph,HeroScene}.astro` `src/lib/theme-scene.ts` とデザイン見本の一覧 `src/pages/internal/[...page].astro`、トップの「基本概念・基準を引く」とテーマの索引（`src/pages/index.astro` `src/components/TopicIndex.astro` `src/lib/home.ts`）、制作予定の文言の整理（`src/pages/reference/index.astro` の目次のない領域、`src/pages/{learn,evidence}/index.astro` の空の表示ほか）、公開データの書き出し（`src/pages/data/` `src/lib/data-export.ts` `data/site/data-policy.json`）、`scripts/{perf,design-specimen,verify-public-build}.ts` の対応箇所、見出しの改行と配色（`src/styles/global.css`）、`docs/design/{direction,home-ia-20261203}.md` `docs/design-system.md` とトークンの照合試験、対応する試験） | Claude（session focused-meitner、ブランチ `claude/focused-meitner-yb8i0w`） | レビュー待ち（PR #51） | PR #50 の残課題（`docs/design/home-ia-20261203.md` §7 の 3〜9）と、2026-12-04 の本人方針（Project MASTER §22）との差分。テーマの挿絵は【提案】で、採否は本人が比較して決める。公開データの利用条件は未定のため、公開版には `/data/` を作らない。Safari・VoiceOver・配信版での確認は未実施（§7 の 1・2）。医学的内容・承認・公開方針（noindex）は変更しない。スナップショットは追加のみ（schema_version 1 のまま） |
| 本人の同意（2026-12-05）の反映：テーマの挿絵の採用、公開データの利用条件、認知症・MCI の目次（`pipeline/reference/catalog.ts` の `DEMENTIA`、`src/components/ThemeGlyph.astro`、`src/pages/about.astro`、`data/site/data-policy.json`、`src/pages/index.astro` のコメント、`tests/quality/visual-quality.spec.ts`、`docs/design/{site-definition,direction,home-ia-20261203}.md`、`docs/data-spec.md` §7.3） | Claude（session focused-meitner、ブランチ `claude/focused-meitner-yb8i0w`） | 統合済み（PR #55、2026-12-05 本人の指示でマージ） | 挿絵の【提案】を【本人決定 2026-12-05：採用】に改めた（変更・追加は比較画像と本人の判断を経る）。利用条件は CC BY 4.0（本人が選択）。公開版にも `/data/` を作り、`/about/#data` に利用条件と範囲を示す（漏えい検査は従来どおり）。認知症・MCI を目次のみから制作対象へ：15ページ（概念2・診断基準7・比較2・病型1・評価尺度2・変遷1）、基準セット7件（DSM-5・DSM-5-TR・NINCDS-ADRDA 1984・NIA-AA 2011 の認知症と MCI・アルツハイマー病協会 2024・MCI 国際ワーキンググループ 2004）。目次と書誌だけで、医学本文・基準の値は入れていない（非公開の受け渡しで作る）。認知機能の尺度は CGA のページと重ねない。図像は印をつけた壁の暦。Project MASTER への同期は本人（Drive の編集権限がないため、同期文を PR に記載） |
| テーマの挿絵の微修正と、図像つきの名前の折り返し（`src/components/{ThemeScene,ScenePerson}.astro`、`src/pages/internal/[...page].astro` の挿絵の一覧、`src/pages/topics/{index,[slug]}.astro`、`src/pages/reference/index.astro` の領域へ移動、`docs/design/site-definition.md` §6） | Claude（session focused-meitner、ブランチ `claude/focused-meitner-yb8i0w`） | 統合済み（PR #57、2026-12-06 本人の指示でマージ） | 2026-12-06 の本人の指示（「テーマに沿っていない・わかりづらいところを微修正」「名前の折り返しを直す」）。CGA は天板と縁を四つに区切り、手前に開いた手帳。ポリファーマシーは紙袋・錠剤のシート・壁のお薬カレンダー。摂食嚥下は湯呑みを口もとへ。転倒は上がり框の脇に縦の手すり。せん妄は壁の暦を日付の格子に（今日に印）。フレイル・低栄養・口腔機能は変更なし。名前が2行になるとき、図像は1行目にそろえ、語の途中で切らない（挿絵の一覧・テーマの一覧と見出し・領域へ移動の欄。領域へ移動は広い画面でも4列まで。24rem 未満のテーマの見出しは図像を題の上に）。比較画像は PR に添付 |
| トップの「基本概念・基準を引く」の名前の折り返し（`src/pages/index.astro`、`tests/quality/visual-quality.spec.ts`、`docs/design/direction.md`） | Claude（session focused-meitner、ブランチ `claude/focused-meitner-yb8i0w`） | 実装（2026-12-06）。レビュー待ち（PR #61） | 本人の指摘（配信版の画面）。「高齢者総合機能評価（CGA）」「薬剤・ポリファーマシー」が一つの欄（約170px）に収まらず折り返していた（必要 216px・182px）。欄の幅を名前の長さで決める並べ方に変更（短い名前は 9rem の欄にそろえ、長い名前は一行に収まる幅まで広げる。欄の間は 1.5rem で、長い名前の直後の名前と読み分けられるようにする。並びは文書の順のまま）。最初の案（10字以上は2欄・空いた欄を後ろの名前で詰める）は、本人の依頼によるコードレビューで、幅352〜367px（360px の端末を含む）でまだ折り返すこと、見た目とキーボードで移る順がずれること、字数の目安が欄の幅と暗黙に結びつくことが見つかり、取りやめた。あわせて、文字200%の狭い画面で一覧の欄（約48px）と「このサイトの重点」の札（約66px）が横にはみ出していたのを修正（いずれも以前から）。画面品質試験に、320〜1440px を 4px ごとに、名前が一行・並びが文書の順・はみ出さないことの確認を追加（文字200%は5つの幅。旧版で 352px で失敗することを確認） |
| 下線つきの文字リンクの廃止と挿絵リンクへの置き換え（`src/styles/global.css` のリンクの見せ方、`src/components/{ThemeGlyph,TopicIndex,EmptyState,Breadcrumbs,FigureTableView}.astro`、`src/pages/` のトップ・テーマ・研究・基本概念・基準・論説・読みもの・運営・訂正のページ、`pipeline/reference/catalog.ts` の `topicReferenceLinks`（領域の id を足すだけ）、`pipeline/reference/render.ts`（監修用の確認資料の文中リンクに下線を残す印を付けるだけ）、`tests/quality/visual-quality.spec.ts`、`docs/design/{direction,site-definition}.md`） | Claude（session focused-meitner、ブランチ `claude/focused-meitner-yb8i0w`） | 統合（PR #61、2026-12-07 本人の指示「修正してマージして」） | 本人決定（2026-12-06）「この下線テキストリンクはUIとして全面廃止・禁止とする。全部挿絵リンクにして」。サイト全体の下線つきリンクを洗い出し、領域・テーマ・基本概念・基準へのリンクは図像と名前の挿絵リンク（`.glyph-link`）、一覧へ送る・戻るなどの短いリンクは矢印の印（`.arrow-link`）、題の一覧・パンくず・表の出典は下線なし（色・太字）に替えた。本文の文中のリンク（`.prose` `.text-links` `.page-head__lead` `.note`）だけは、色だけで見分けさせないため下線を残す（WCAG 1.4.1。axe の link-in-text-block で確認）。図像のなかった3つの領域（身体機能・ADL、骨粗鬆症、褥瘡）の図像を足し、薬剤・ポリファーマシーの図像が年輪の輪に落ちていたのを錠剤に直した（比較画像は `docs/design/screens/glyphs-20261206-compare.jpg`。本人が比較画像を見たうえで統合を指示）。画面品質試験に、主要なページで例外の外に下線つきのリンクがないことの確認を追加。2026-12-07 の本人の依頼によるコードレビューで、下線を外したまま目印のないリンク（研究の行の「原著（DOI）」、識別子、検索結果の「すべてを見る」、原典・版・関連記事の題の一覧）、ナビの触れたとき・現在地の下線、旧版の注記で文の途中に入った矢印、古いブラウザで矢印が出ないこと、図像の領域を URL の形から推し量っていたこと、試験が目印のないリンクと後から描く検索結果を見ていなかったことが見つかり、すべて直した（原典へのリンクは矢印の印、題の一覧と識別子は太字 `.title-list`、ナビは面と枠、試験は目印のないリンクも失敗にする） |
| L1-001「フレイルとは」の更新候補の技術検証（Issue #53：`pipeline/import/reference.ts` の取込前の読み取り専用の確認 `--check` と AI 実行の入力の種類、`pipeline/cli.ts` の import-reference、作業台の確認日（`pipeline/review/render-concept.ts`、`pipeline/concept/review.ts` と `pipeline/dates.ts` の date 列の日付）、`tests/db/concept-reference-update.test.ts` `tests/unit/reference-{input-kinds,import-cli}.test.ts`、`docs/runbook-reference.md` `docs/data-spec.md` の該当行） | Claude（session dreamy-cori、ブランチ `claude/dreamy-cori-hgjzte`） | 統合済み（[PR #54](https://github.com/konchaaaaan373-wq/geriatric_magazine/pull/54)、2026-12-05）。正本DBでの `--check`・取込・医学監修・利用判断・公開は本人（未実施） | 医学本文・パケットは非公開 Drive のまま（リポジトリに入れない）。取込前の確認は読み取り専用。AI 実行の入力の種類を原典の確認範囲から導く（以前は固定値）。作業台の各引用に確認日を表示（以前の確認の継承と当日の確認を区別）。作業台の確認日が UTC より東（日本時間）で前日になっていたのを修正。`--check` の打ち間違いで本当の取込が走らないよう、未知のオプションを拒む。新しいスキーマ・URL・監修機構は作らない。正本DBへの取込・医学監修・利用判断・公開は本人。PR #52 の文書は取り込まない |
| L1-002〜L1-004 の非公開の下書きと選定（本人の 2026-12-06 の指示「他の記事も一斉に」。L1-002 `frailty-j-chs-2020`、L1-003 `frailty-assessment-comparison`、L1-004 研究5（詳解2）・一般向け1の既存下書きからの選定）。コードの変更なし | Claude（session dreamy-cori） | 非公開の下書きと試験DBでの検証まで（2026-12-06）。医学本文・受け渡しは Issue #53 の非公開フォルダ（`Reference_JCHS_2020_L1_002_20261206.json` sha256 `393154e4…`、`Reference_Frailty_Comparison_L1_003_20261206.json` sha256 `4025ea02…`、手順と L1-004 の選定は `Claude_Handoff_L1_002_004_20261206.md`）。本人の正本DBでの取込・医学監修・利用判断・公開は未実施 | AI の下書きと原典の確認は Claude（NCGG 配布の J-CHS 表の PDF を画像で目視照合、公式の解説・研究部ページ・PubMed の書誌と抄録）。英文原著（Letter）の本文・表、改訂前の版、測定手順の出典は未確認。work-reference/1 の既存の検証に合格（未決は疲労感の表示と利用判断のみ）。試験DBで `--check` の予測と取込が一致：L1-002 は追加8・変更7・削除0、L1-003 は追加5。**共有原典の影響**：`jchs-ncgg-pdf` の確認範囲が変わるため、取込むとその利用判断が未判断に戻り、引用する `concept-frailty-fried-phenotype` が要再確認になる（L1 の対象外に及ぶ唯一の影響）。L1-003 は原典を変えない。L1-004 は既存の20研究・6記事・Drive の19研究から選ぶ提案のみ（新しく作らない）：一般向け `public-a-longer-walk-home`、詳解 `ev-35545258`・`ev-24866862`、研究 `ev-42584791`・`ev-43091438`・`ev-31016897`（PubMed で撤回・訂正の記録なしを確認）。PR #52 の文書は取り込まない |
| 公開反映（2026-12-06 本人の指示：4ページ「フレイルとは」「J-CHS 2020」「評価法の比較」「Fried の表現型モデル」を正本DBの記録で確かめ、作業台の一括公開→公開用PR→CI→マージ→配信確認）と、公開前の点検（`scripts/doctor.ts` の作業台・公開用PRの前提・承認済みで公開待ち・保留・`--asset` のページごとの状態、`tests/db/doctor.test.ts`、`docs/review-workbench.md`「公開の前の点検」） | Claude（session dreamy-cori、ブランチ `claude/dreamy-cori-hgjzte`） | **正本DBでの確認・一括公開・公開用PRは未実施**。当初はクラウドの作業環境から本人の Mac に接続できなかった（共有フォルダ0件、3回確認）。同日、本人が Remote Control を許可し、Mac（KondonoMacBook-Air）のリポジトリ（main・`4269647`・未コミットなし）に接続して確認した結果：**この Mac には正本DBがない**（PostgreSQL・Node.js・`.env`・DB のデータ・非公開の受け渡しファイルのいずれもない）。作業台の 4330 の接続拒否は、作業台を一度も起動できる状態になかったため。Mac 上の Claude Code のサンドボックスがプロジェクト外への書き込みと npm・Homebrew の取得を拒否するため、Claude からは導入できない。Claude が置いたのは Git 管理外の `.env`（Homebrew の PostgreSQL 16 向け）と `private-reference/` だけ。承認・照合・利用判断の記録は作っていない（AI は作れない）。点検の追加は実装（同日、PR #59） | 配信中のサイトを確認（2026-12-06）：main（PR #58 の統合後）の公開ビルド20ページと同じ内容（トップ・基本概念の一覧・テーマ一覧の HTML が一致）。トップ・基本概念の一覧・テーマ・運営・訂正窓口が 200、4ページは 404（未公開。main の公開用スナップショットは 12-02 の試作入力から生成：基本概念0・研究0・記事0・テーマ8）。幅390/1440で横はみ出し0・内部リンク切れ0・全ページ noindex（meta と X-Robots-Tag、robots.txt は Disallow: /）。試験DBでの予行（医学監修・利用判断は模擬。正本DBの記録ではない）：L1 の bundle を取込み、4ページを一括公開→スナップショット（基本概念4）→公開ビルド16ページ・漏えい検査に合格・4ページの内部リンク切れ0。予行で、承認は未解決の重大な確認事項（review_issues）があると DB が拒否することを確認し、点検の表示に加えた |
| L1-004a 既存2研究・2記事の更新候補の取込（Issue #60：`pipeline/import/{work-manifest,work-check}.ts`、`pipeline/import/{work-clinical,work-review}.ts` の AI 実行の入力の種類と同一性、`pipeline/cli.ts` の import-work、`tests/{db,unit}/work-input-kinds.test.ts`、`docs/data-spec.md`・`docs/operations/local-canonical-db.md` の該当箇所）。続けて同じ session で監修の入口・月号と3コーナー・note の受渡しを別PRで | Claude（session pensive-knuth、ブランチ `claude/pensive-knuth-v80g5d`） | 実装（2026-12-07）。正本DBでの `--check`・取込・医学監修・利用判断・公開は本人（未実施） | 記事の AI 実行の入力の種類を `import-manifest.json` から記録（以前は metadata/abstract の固定値）。manifest なし・種類の記載なしは従来どおり書誌・抄録（本文に格上げしない）。知らない種類・壊れた manifest は取込前に拒む。AI 実行の同一性に入力の種類を含める（同じ本文で確認範囲だけ違う場合に誤った履歴を使い回さない）。本文が同じで入力の種類だけ違う記事は版を作らず報告。`import:work -- <フォルダ> --check`（読み取り専用）を追加し、取込元から消えた未照合の結果があれば `--keep-stale`／`--remove-stale` を明示するまで取り込まない（正本DBで別の取込が加えた指標を今回のファイルだけで消さない）。新しいスキーマ・監修機構・制作CLIは作らない。パケット（Issue #60 の非公開 Drive、ZIP と clinical-evidence.json の SHA-256 は Issue の値と一致）はリポジトリの外で扱い、本文・数値は PR・CI に入れない |
| 公開画面の課題台帳（`docs/work/public-site-issues-20261130.md`） | Work（記録）／Claude（サイト統合） | 課題記録済み（2026-11-30）。PR #9（統合）・PR #11（三本柱）を main に統合済み。UI-01・UI-02・UI-04 はコードで対応。手元の公開ビルド（Netlify と同じ入力）で再測定：幅390でヘッダー145px（記録時178px）・ナビ2段で孤立なし・「基本概念・診断基準」の見出しは上端から456px（記録時のテーマ入口は約1,103px）、幅320も145px。配信中のサイトはこの開発環境から接続できず未測定。UI-03 のトップ・テーマ一覧・基本概念の一覧は、1ページも公開されていないあいだ状態表示を1回にまとめた（トップ・テーマ一覧で「監修中」「公開準備中」の繰り返し 7回・3回→0回） | UI-01〜06。実画面の観察とPR内の実装を区別し、既存機能・医学データを重複導入しない |

## 本人の承認待ち

| 項目 | 内容 | 根拠 |
|---|---|---|
| 試作版の配信とアクセス制限 | 2026-11-29 本人の方針で、当面は GitHub・Netlify とも Public、配信するのは公開版（承認済みのみ・noindex）だけ。未監修を含む試作版は配信しない（保護を確認したサイトでのみ、`GM_PREVIEW_ACCESS_PROTECTED=true` が必要） | ADR-0006 |
| 本番DB | 〔2026-12-01 決定：当面は本人の PC の PostgreSQL。ホスティングの DB（Supabase 等）は事業化のときに再検討〕 | ADR-0002・ADR-0015 |
| 外部取得の自動化 | PubMed E-utilities の定期取得（連絡先 email の設定を含む）。EFetch の応答には抄録が含まれるため、保存しなくても**抄録の取得許可**（`source_permissions` DB-PUBMED/abstract）の記録が必要。未記録のあいだ定期取得は送信前に止まる。〔2026-12-01：抄録の取得・内部保存・AI 下書きへの利用は本人が許可。DB への記録は本人の正本DBで本人が行う（`docs/operations/local-canonical-db.md`）。定期実行の有効化と連絡先 email は引き続き承認待ち〕 | ADR-0007, ADR-0009, ADR-0015 |
| 定期実行 | `daily.yml` の schedule 有効化。公開用スナップショットのコミット・デプロイの権限（contents: write）。dry run（`npx tsx pipeline/cli.ts daily --dry-run`）は承認なしで使える | ADR-0007 |
| AI API | 提供者・予算上限・AI処理を許す情報源 | ADR-0005 |
| 運営者・監修体制・訂正窓口 | 〔2026-12-02 本人の決定：運営者は「老年医学マガジン編集部」だけを表示（個人名・住所は出さない。事業化したら法人名に差し替える）。誤りのご指摘はサイト内のフォーム `/corrections/`（Netlify のフォーム機能）。利益相反・資金・広告は未定のまま〕。**フォームを受け付けるには本人の操作が必要**：Netlify の Site configuration → Forms で「Enable form detection」を有効にし、Form notifications で通知先のメールを追加する。編集責任者・医学監修の体制・対応の目安の日数・プライバシーポリシー・利用規約は未定 | `/about/#operator`・`docs/operations/organization-profile.md` |
| **リポジトリの非公開化（本人の操作が必要）** | 2026-12-02 に HEAD から外した未監修の下書き（実研究20件・記事6本・Claude の AI 下書き）は、過去のコミット（`80f4350`・`74d9140` 以前）と、20本のブランチ・48件の PR の参照に残る。履歴の書き換えでは PR の参照を消せないため、**非公開化を推奨**（全ブランチ・全 PR・履歴をまとめて閉じ、元にも戻せる）。開発の環境からは GitHub がリポジトリの設定の書き込みを拒否するため、本人が GitHub の Settings → General → Danger Zone → Change repository visibility で行う。Netlify・Codex は GitHub App の接続なので配信・レビューは続く。非公開のリポジトリでは GitHub Actions の無料枠（Free は月2,000分）を超えると CI が止まる（既定では課金されない） | ADR-0016 | ADR-0016 |
| 監修者の役割の割当と職務の分離 | 〔2026-12-01 決定：当面は本人ひとりが全役割、自己承認可。体制が増えたら分ける〕 | ADR-0014・ADR-0015 |
| 論説の署名に役割を要求するか（保留） | 論説の署名（`perspective_signoffs`）と承認・公開（`perspective_blockers`）にも役割を要求するか。要求するなら執筆者の役割（例：author）を ADR-0014 の役割に足す。2026-12-01 の本人の方針（論説は事業化まで行わない）により保留。両ブランチは統合済みで、承認・公開は既存の役割（medical_reviewer・publisher）で DB が検査する | ADR-0013（三本柱）・ADR-0014 |

## 未実装

- 本番の認証基盤（多要素・端末の制限）。試作としてパスフレーズの本人確認と役割の DB 強制を追加済み（ADR-0014）。職務の分離（自分の修正を自分で承認しない）は本人の判断待ち
- （済み 2026-12-01）作業台での記事の構造の編集（段落・節の追加・削除・並べ替え、見出し・題・リード）。記事・基本概念の版の差分は `/asset/<id>/diff` で見られる
- 作業台での基本概念の項目の追加・削除・並べ替え、節見出しの編集（現在は既存項目の修正だけ。追加は受け渡しファイルの再取込で）
- 作業台からの公開スナップショットの作り直し・ビルド・コミット（基本概念の公開と緊急停止は作業台の画面でできる。公開版のサイトへの反映は端末の `snapshot:publish -- --source db` → `build` → コミット）
- Reference の目録（`pipeline/reference/catalog.ts`）はサルコペニア11ページ・フレイル8ページ・低栄養・嚥下・口腔機能・CGA・せん妄（7ページ）・身体機能（5ページ）・薬剤（10ページ）・転倒（4ページ。いずれも 2026-12-01 追加）・認知症・MCI（15ページ。2026-12-05 追加）を制作対象、骨粗鬆症・褥瘡は目次のみ。追加するページは受け渡しと目録の両方に足す（目録にない概念は試作版の一覧で警告）
- AWGS 2025 の批判的レビュー（論説）の本文。企画と論点は `pipeline/perspective/plan.ts`。原著本文（購読壁）の確認が前提。下書きは非公開の `perspective-draft/1` で
- 作業台での論説の照合・署名・承認の画面（現在は CLI `npm run review -- sign-perspective` と `approve`）。論説の文ごとの原典照合
- 基準ページの `criteria_coverage: 'complete'` の確認（監修者）。未確認のあいだ、比較表は「追加・削除」を出さない
- 図（SVG）の再利用条件の方針と、構造化データの license
- 訂正・撤回の通知の裁定（画面は作業台の `/integrity`、CLI は `npm run integrity`）。OPERAM・SENATOR の通知は未裁定のまま（本人）
- 作業台で項目を「記載なし・該当なし・原文を確認できない」として照合する操作、項目の照合の取り消し（結果には「報告なし」「取り消し」がある）
- 入力者と照合者を別の人にする二重チェック（現在は照合者一人。監修体制の決定後に要否を決める）
- 訳題（`record_translations`）の照合の CLI（現在は SQL のみ）
- Crossref / Europe PMC コネクタの定期処理への組込み（コネクタ自体は統合済み・既定で無効）。Retraction Watch 等の追加経路
- 全文検索（要約本文）。1万件超での索引分割（ADR-0004）
- 研究結果の図（フォレストプロット等）。基準表・比較表の図（SVG）は ADR-0013 で実装

## 未検証（「合格」と書いていないもの）

- 文字200%・幅320〜360px の横のはみ出し（2026-12-06、表示見本の版だけ）：基本概念・基準の目次（`/reference/`）の各ページの行（種類の欄 6.5rem が固定のため、320px で約50px・360px で約10px）と、トップの研究の行（`EvidenceRow`、320px で約5px）。公開版の `/`・`/search/`・`/reference/` は 320・360・390px で、はみ出しがないことを確認。既存の文字200%の試験は 390px だけを見ている
- 認知症・MCI の基準セットの書誌（2026-12-05）：DSM-5 の刊行年（2013）は出版社の書誌で確かめていない（この開発環境から米国精神医学会のサイトに接続できない）。ほかの6件は PubMed の書誌・抄録で確認。基準の用途（すべて「診断基準」）は表題から判断したもので、原典での確認は未検証
- 誤りのご指摘のフォーム（2026-12-02）：Netlify が配信時にフォームを検出して送信を受け付けること、通知が届くことは未確認（この開発環境からは配信中のサイトに送信できず、Netlify のフォーム検出の設定も見られない）。画面・HTML の属性・e2e（ラベル・必須・axe）は確認済み
- 基準ページの用途の表示（UI-07、2026-12-02）：診断基準・食形態分類・処方適正化基準・リスク層別化・診療ガイドライン・評価ツールの割当は基準名から判断した。各原典（学会分類2021・IDDSI・AGS Beers・STOPP/START・世界転倒ガイドライン・AGS/BGS 2010・CAM など）の表題・説明での確認は未実施
- 実際の配信先でのアクセス制限（未認証で拒否されること）
- PubMed への自動接続：この開発環境のネットワークから E-utilities に接続できず（403）、取得は本人の端末の内蔵ブラウザから手動で行った。EFetch コネクタは模擬応答で再試行・件数検証・通知検出を試験したのみ（Work の環境では小規模の実接続を確認済み）
- （済み）PR ごとに GitHub Actions で Node 22・24 の単体・実DB・型・公開ビルド・漏えい検査・e2e を実行し合格している。画面品質試験は root 実行のコンテナで Chromium のサンドボックスが起動しないため、手元だけサンドボックスを外して実行している
- 基本概念の実データ（非公開の受け渡し）による画面確認は、手元の使い捨てDBと試作版ビルドでのみ実施。承認済みの実データ概念の公開表示は未確認（模式データでは承認→公開→公開ビルド→漏えい検査まで確認）
- ADR-0013 の構造化データ・canonical：Google 検索セントラルの原文（developers.google.com）にこの開発環境から接続できず、検索結果の要約で仕様を確認した。リッチリザルトテスト・Search Console は未実施（noindex のため公開後に）
- ADR-0013 の画面：模式クラスタ（試作の表示見本）で幅320〜1440・axe・キーボード・表と図の一致を確認。実データ（非公開の受け渡し）は手元の使い捨てDB・試作版ビルドでのみ確認（e2e 53件合格、画面は公開リポジトリに保存していない）
- スクリーンリーダー（VoiceOver / NVDA）での読み上げ。axe の自動検査とキーボード操作のみ確認
- 実機（iPhone / Android）での表示。Chromium の幅指定のみ
- トップ・横断検索（2026-12-03）：配信版（接続不可）と Mac・iPhone（ヒラギノ）での題の改行・挿絵の切り出し、読み上げソフトでの検索結果の通知は未確認。Chromium の 320/390/768/1440px・昼夜・文字200%・キーボード・axe と、0件・少数（模式）・多数（合成10,000件）の画面は確認済み
- 日本語フォント：開発環境に明朝・ゴシックの日本語フォントがなく、スクリーンショットは代替フォント
- 本番規模でのバックアップ・復元時間（試作規模のみ）
- L1-001（2026-12-05）：本人の PC の正本DBでの `import:reference -- <ファイル> --check` と取込は未実施（この開発環境から接続できない）。確認は使い捨ての試験DB（11-30 の分割 bundle と 12-01 の各 bundle を取込み、人の判断・照合・人の版を模擬）と模式データの試験のみ。正本DBの現在の版・人の版・判断は未確認
- L1-002・L1-003（2026-12-06）：正本DBでの `--check` と取込は未実施。確認は使い捨ての試験DB（11-30・12-01 の各 bundle と L1-001 を取込み、全原典の判断と全項目の照合を模擬した状態）のみ。正本DBの現在の版・人の版・判断は未確認。本人の編集版があるページでも、原典の更新は取込の前に走る（既存の挙動）ため、`--check` を先に実行する
- 公開反映（2026-12-06）：4ページの医学監修・利用判断の記録は、本人の Mac に正本DBがないため存在しない（承認の記録は作業台で本人が残すもので、チャットの「監修済み」からは作れない）。正本DBを用意し（local-canonical-db.md §1〜4）、bundle を取込み、作業台で照合・利用判断・承認を記録した後に一括公開できる。用意の後は本人の PC で `npm run doctor -- --asset concept-frailty --asset concept-frailty-j-chs-2020 --asset concept-frailty-assessment-comparison --asset concept-frailty-fried-phenotype` を実行すると、DB に書き込まずに表示される。L1-002 を取込むと共有原典 `jchs-ncgg-pdf` の利用判断が未判断に戻り、`concept-frailty-fried-phenotype` が要再確認になる（取込の前後で一括公開の対象が変わる）
- L1-002 の疲労感の行：数値の境界がない質問項目のため、現行の表示では「不等号未確認」と出る。表示の扱いは本人の判断（スキーマの変更は設計提案として扱う）
- 作業台の幅320：表（原典と利用判断、一覧）が横にはみ出す（基本概念のページで18px、一覧で107px）。L1-001 以前からの作業台全体の表示で、今回は変更していない

## 試作データについて

- 実研究20件（Work 提供。2026-12-02 に公開リポジトリから外し、非公開の受け渡しへ。書誌だけ `data/seed/curated-bibliography-20261128.json` に残す。試験・試作版は架空の模式データ `data/specimen/work-import/`。ADR-0016）：書誌は PubMed・Crossref、対象・結果・限界は AI 補助で原著抄録と照合した下書き（1件のみ本文の一部を確認）。すべて「未照合」で、人の照合・RoB・GRADE は未実施。要約は AI 下書き。
  - OPERAM（PMID 34257088）・SENATOR（PMID 32484850）は訂正通知の候補があり、要約は保留中（人の裁定待ち）。
  - OPTiMISE（PMID 32453368）の主要結果は 97.5% 片側信頼区間（非劣性）。両側95%として扱わない。
- 研究21件は PubMed の書誌情報のみ（2026-11-28 取得、PMID・DOI 付き実在論文）。抄録・本文は取得していない。
- 研究デザインは PubMed の出版種別からの暫定ラベル。対象・結果・限界などはすべて「未照合」。
- 訳題・テーマ解説・一般向け記事は AI（この開発セッションの Claude）による下書き。数値を含まない。人の監修前。
- 選定（どの論文を入れるか）も AI による候補抽出で、人の採否判断前。


## Work 実画面品質改善候補（2026-11-29）

- main `56f9c99` の公開配信（承認済み0件）を実画面で確認。PR #2を一括で戻さず、未反映の20研究/6記事の品質差分だけを現行配置へ移植する。
- 公開0件時の案内、SPナビ、折りたたむ条件、出典リンク、hidden表示、取得失敗時の読みやすさを修正候補にした。
- PR #2自身の本文第2版/manifest第1版の不一致を自己修正。本文・数値・段落hashと版の検証、前回との差分、監修メモ出力を追加した。人の承認は0件のまま。
- ローカル型検査と97単体テスト、公開版漏えい検査に成功。UIはローカル1363×936と実際のブラウザ200%拡大を自己確認中。PC1440×900/SP390×844/320幅とaxe/キーボードはCIでも確認する。
- この修正・Work制作コンテンツの確認は自己検証。変更前のClaudeサイトの観察とは区別する。実機・スクリーンリーダー・人の医学監修は未完。
- 古い20研究の確認範囲の記述は履歴。今回の品質台帳は抄録再照合20件/本文の指定箇所を追加照合11件で、全文全体・全補足の確認ではない。
- 手順と残課題は`docs/work/visual-quality-integration-20261129.md`。公開用スナップショット、DB移行、収集・公開ゲート、Netlify設定は変更しない。


CI初回 run46242778003：Node22/24の単体・実DB・buildと既存e2eは成功。追加画面試験は、取得したheadless shellにOSのsandboxプロファイルがなく起動に失敗した。sandboxを無効化せず、GitHub runnerに導入済みのChrome channelで再試験する。OS保護・アクセス条件は変更しない。詳細と最新結果は[PR #6](https://github.com/konchaaaaan373-wq/geriatric_magazine/pull/6)および[実画面監査資料](https://drive.google.com/drive/folders/1pX6ezLPVBXee4FAbAiSGStLI6IvKi7QH)を参照。

## 公開画面の改善課題（2026-11-30）

[公開画面の課題台帳](work/public-site-issues-20261130.md)を参照。基本概念の入口、スマートフォンのヘッダー、空表示/検索、編集デザイン、読者向け文体、運営責任/訂正窓口の6項目を記録した。担当・再現条件・修正候補・完了条件・再検証欄は同台帳で管理し、この節には重複転記しない。

課題記録の追加であり、UIの修正完了・医学監修・公開承認を意味しない。PR #9（PR #6 の画面改善と PR #8 の基本概念接続）と PR #11（三本柱・Reference の入口・狭い画面のナビ3列×2段）は main に統合済み。UI-01・UI-02・UI-04 は公開版で再測定して台帳を更新する。共通DB/監修作業台/公開ゲートを維持する。
