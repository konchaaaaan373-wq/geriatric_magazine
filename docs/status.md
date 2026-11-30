# 状態・担当・未実装の一覧（共有ファイル）

最終更新：2026-11-30（Claude、照合の DB 強化と裁定の CLI を作業台に統合）。作業を始める人・AIは、まず「担当」に自分の範囲を書いてからコミットしてください。

## 担当（同時編集を避けるため）

| 範囲 | 担当 | 状態 | 備考 |
|---|---|---|---|
| 基本概念リファレンス制作支援（`pipeline/reference/` `scripts/build-reference-review.ts` `tests/unit/reference-*` `tests/e2e/reference.spec.ts` `docs/work/reference-*`、既存CIの模式JPEG保存step） | Work | 実装済み・Draft PR #8（2026-11-30） | main b705ea8を起点。医学本文/診断値は非公開受渡し、公開repoは汎用コードと模式fixtureのみ。共通DB/監修機構/サイト構造は変更せず、既存作業台への受渡し案を提出 |
| DBスキーマ・移行・パイプライン（`db/` `pipeline/`） | Claude | Phase 2 試作完了 | 変更は ADR と PR で |
| サイト（`src/`）・デザインシステム | Claude | Phase 2 試作完了・PR #6 の画面改善を限定取込（2026-11-30） | 採否は `docs/work/pr6-adoption-20261130.md` |
| テスト・CI（`tests/` `.github/`） | Claude | 試作完了 | |
| 通知の裁定・照合の確認の CLI（`pipeline/integrity.ts` `pipeline/verify.ts` `pipeline/cli-review.ts`、移行 `20261130000100`） | Claude | 試作完了（ADR-0011） | 照合の記録は作業台に一本化。`npm run verify` は読み取り専用 |
| 収集コネクタ（`pipeline/collect/`） | Work（修正PR）＋Claude（統合） | 統合済み（ADR-0009） | 外部取得は無効のまま |
| 監修作業台（`pipeline/review/` `scripts/review-server.ts`） | Claude | 試作完了（ADR-0010） | 手元専用。`docs/review-workbench.md` |
| 監修者の役割と本人確認（`pipeline/auth.ts` `db/migrations/20261130000300_*`） | Claude | 試作完了（ADR-0013、バックログ I08） | 役割の割当・監修体制は本人の判断 |
| 基本概念の共通DB・取込・作業台・公開ページ（`db/migrations/20261130000200_*` `pipeline/reference/import.ts` `pipeline/review/concepts.ts` `src/pages/concepts/` `scripts/build-specimen.ts`） | Claude | 試作完了（ADR-0012、バックログ I04/I05、I06 は模式データで再現） | 実際の概念の内容は Work の非公開受渡しを手元DBに取り込んで監修する。承認は本人のみ |
| 研究の原文照合・構造化（`study_fields` `outcomes`） | 未定（人） | 実研究20件の AI 下書きを取込済み（PR #2 の再照合を反映）・人の照合は未着手。作業台で照合できる | 監修者・照合担当の決定待ち |
| 一般向け記事・テーマ解説の執筆と監修 | 未定（人＋Work 下書き可） | AI下書き3本＋Work の記事下書き6本（取込済み・未承認） | `docs/data-spec.md` §6 の形式で受け渡し |
| 情報源の利用条件の確認 | 未定 | PubMed 書誌のみ確認済み | 台帳 `data/seed/sources.json` |

## 本人の承認待ち

| 項目 | 内容 | 根拠 |
|---|---|---|
| 試作版の配信とアクセス制限 | 2026-11-29 本人の方針で、当面は GitHub・Netlify とも Public、配信するのは公開版（承認済みのみ・noindex）だけ。未監修を含む試作版は配信しない（保護を確認したサイトでのみ、`GM_PREVIEW_ACCESS_PROTECTED=true` が必要） | ADR-0006 |
| 本番DB | Supabase 等の契約・作成 | ADR-0002 |
| 外部取得の自動化 | PubMed E-utilities の定期取得（連絡先 email の設定を含む）。EFetch の応答には抄録が含まれるため、保存しなくても**抄録の取得許可**（`source_permissions` DB-PUBMED/abstract）の記録が必要。未記録のあいだ定期取得は送信前に止まる | ADR-0007, ADR-0009 |
| 定期実行 | `daily.yml` の schedule 有効化。公開用スナップショットのコミット・デプロイの権限（contents: write）。dry run（`npx tsx pipeline/cli.ts daily --dry-run`）は承認なしで使える | ADR-0007 |
| AI API | 提供者・予算上限・AI処理を許す情報源 | ADR-0005 |
| 運営者・監修体制・訂正窓口 | サイト上は「未定」と表示中 | `/about/#operator` |
| 監修者の役割の割当と職務の分離 | 誰に照合・医学監修・利用条件・公開・裁定の役割を付けるか。自分の修正を自分で承認してよいか | ADR-0013 |

## 未実装

- 本番の認証基盤（多要素・端末の制限）。試作としてパスフレーズの本人確認と役割の DB 強制を追加済み（ADR-0013）。職務の分離（自分の修正を自分で承認しない）は本人の判断待ち
- 作業台での記事全体の書き直し・段落の追加削除（現在は段落単位の修正だけ）。版の差分表示（段落・文字単位）は追加済み
- Work の記事下書き6本（`data/work-import/articles/`）の取込口。段落ごとの主張と根拠の割付を人が確認してから（data-spec §6.3）
- 訂正・撤回の通知を人が裁定する画面（CLI は `npm run integrity`。OPERAM・SENATOR の通知は未裁定のまま）
- 作業台で項目を「記載なし・該当なし・原文を確認できない」として照合する操作、項目の照合の取り消し（結果には「報告なし」「取り消し」がある）
- 入力者と照合者を別の人にする二重チェック（現在は照合者一人。監修体制の決定後に要否を決める）
- 訳題（`record_translations`）の照合の CLI（現在は SQL のみ）
- Crossref / Europe PMC コネクタの定期処理への組込み（コネクタ自体は統合済み・既定で無効）。Retraction Watch 等の追加経路
- 全文検索（要約本文）。1万件超での索引分割（ADR-0004）
- 図表（結果のフォレストプロット等）
- 基本概念：一般向けの基準ページ（現在は医療者向けだけ）。概念と研究・記事の明示的な関係（テーマとの相互リンクは追加済み）
- SEO/AIO：構造化データ（schema.org の JSON-LD）・OGP・canonical の基盤は追加済み（公開チャンネルの承認済みページだけ、canonical は `SITE_URL` があるときだけ）。noindex の解除・ドメイン・検索エンジンへの登録は本人の承認待ち
- 検索：同義語の辞書は人の確認前（Claude が作成。医学用語の対応として監修者が見直す）。要約本文の全文検索、検索語の記録による辞書の改善
- 基本概念：作業台での概念名・別名の編集（現在は取込時の値。SQL で変更）

## 未検証（「合格」と書いていないもの）

- 実際の配信先でのアクセス制限（未認証で拒否されること）
- PubMed への自動接続：この開発環境のネットワークから E-utilities に接続できず（403）、取得は本人の端末の内蔵ブラウザから手動で行った。EFetch コネクタは模擬応答で再試行・件数検証・通知検出を試験したのみ（Work の環境では小規模の実接続を確認済み）
- GitHub Actions 上での CI 実行（リポジトリ未作成のため未実行。ローカルでは同じコマンドが通る）
- スクリーンリーダー（VoiceOver / NVDA）での読み上げ。axe の自動検査とキーボード操作のみ確認
- 実機（iPhone / Android）での表示。Chromium の幅指定のみ
- 基本概念：Work の実際の受渡し（Drive `Reference_Concepts_20261130/Reference_Bundle_20261130.json`、非公開）を手元DBに取り込んだ確認。この開発環境には Drive のファイルを保存する手段がなく未実施。リポジトリでは模式データだけで試験した。Work か本人の端末で `npm run import:reference -- <file>` を手元DBに対して実行する
- 日本語フォント：開発環境に明朝・ゴシックの日本語フォントがなく、スクリーンショットは代替フォント
- Node 24 での実行（ローカルは Node 22.23.5）
- 本番のDBサービスでのバックアップ・復元時間（手元の PostgreSQL では試作・模式1万/5万件で測定済み：`docs/quality/report.md` §4）

## 試作データについて

- 実研究20件（Work 提供、`data/work-import/`）：書誌は PubMed・Crossref、対象・結果・限界は AI 補助で原著抄録と照合した下書き（1件のみ本文の一部を確認）。すべて「未照合」で、人の照合・RoB・GRADE は未実施。要約は AI 下書き。
  - OPERAM（PMID 34257088）・SENATOR（PMID 32484850）は訂正通知の候補があり、要約は保留中（人の裁定待ち）。
  - OPTiMISE（PMID 32453368）の主要結果は 97.5% 片側信頼区間（非劣性）。両側95%として扱わない。
- 研究21件は PubMed の書誌情報のみ（2026-11-28 取得、PMID・DOI 付き実在論文）。抄録・本文は取得していない。
- 研究デザインは PubMed の出版種別からの暫定ラベル。対象・結果・限界などはすべて「未照合」。
- 訳題・テーマ解説・一般向け記事は AI（この開発セッションの Claude）による下書き。数値を含まない。人の監修前。
- 選定（どの論文を入れるか）も AI による候補抽出で、人の採否判断前。
