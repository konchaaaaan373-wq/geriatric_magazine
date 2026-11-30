# バックログの進捗（session youthful-mccarthy、2026-11-30）

対象：Drive の `Geriatrics_Development_Backlog_MASTER.md`（GERIATRICS-BACKLOG-001 v1.0.0）。ブランチ `claude/youthful-mccarthy-0pqhtt`。
**土台は PR #9（`claude/project-thread-rhm9c6`、df0e99e）**。PR #9 が PR #6・#7・#8 の統合と基本概念（I01〜I05）を先に実装していたため、
このセッションが同じ範囲で作った別設計の基本概念（concepts / concept_criteria / record_rights）は使わず、重複しない成果だけを PR #9 の上に移植した。
旧い実装はこのブランチの履歴（`6b76f10` 以前）に残っている。

状態の語はバックログに合わせる。**verified はコードと自動試験の確認で、医学監修・本人の受入（accepted）ではない。** 医学的内容の承認は 0 件。

| ID | 状態 | 内容 | 試験 |
|---|---|---|---|
| I07 漏えいの多層検査 | verified | リポジトリ境界の検査（未監修の受渡し・私的な出力・DBダンプ・.env・秘密らしき文字列）を CI に追加。公開版の結果の原文位置から AI メモを除外し、公開ゲートでも検査 | `tests/unit/repo-boundary.test.ts` `tests/unit/snapshot-channel.test.ts` |
| I08 認証・権限 | verified（試作） | 5つの役割を DB トリガで強制（研究の照合、基本概念の項目照合、原典の利用判断、承認、公開、裁定ほか）。scrypt のパスフレーズで本人確認、ロックと監査記録。作業台・CLI に組込み | `tests/db/reviewer-auth.test.ts` |
| PR #7 の残り | verified | 作業台の通知裁定画面（`/integrity`）、記事・要約の版の差分（`/asset/<id>/diff`） | `tests/db/review-workbench.test.ts` |
| O02 監修の実測 | verified | 照合ごとの所要時間を記録、`npm run verify -- metrics` で残り（基本概念の項目を含む）と見積り | 同上 |
| O03 バックアップ・復元 | verified | 件数と中身の指紋・公開スナップショットの一致、復元先での本人確認・役割・公開ゲート、規模別の時間（5万件で約4秒） | `tests/db/backup-snapshot.test.ts`、`docs/quality/report.md` |
| O05 品質の指標 | in_progress | 試作版の内部画面「品質の指標」 | E2E（`/internal/quality/`） |
| S07 日次の dry run | verified | 取得・書き出しなしで公開用スナップショットと比較。日次ジョブが古い公開用ファイルでビルドしていた不具合を修正。失敗は終了コード1 | `tests/db/daily.test.ts` |
| U03 日本語検索 | verified | 同義語・略語・AND・テーマ名。評価セット23問（訳題なしの再現率 0%→100%） | `tests/unit/search-eval.test.ts` |
| E07 研究詳細 | in_progress | 公開版の結果表に人が照合した原文位置と原典リンク | — |

## 担当外（別セッション・PR #9 の範囲）
I01〜I05（PR #9）、三本柱の共通データ構造・図表・トップ/ナビ・canonical・パンくず・構造化データ・サイトマップ（`claude/focused-brown-wi9ufg`）。

## 本人の判断が必要なこと
1. PR #9 と、このブランチ（PR #9 の上の追加分）を main へ取り込むか。旧 PR #2・#6 の扱い。
2. 監修者の登録と役割の割当、職務の分離（ADR-0014）。
3. OPERAM・SENATOR の訂正候補の裁定（作業台の `/integrity`）。
4. 公開・ドメイン・noindex の解除・本番DB・定期取得（従来どおり）。
