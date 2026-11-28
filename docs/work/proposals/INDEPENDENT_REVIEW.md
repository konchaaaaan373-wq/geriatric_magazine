# Claude Code PR #1 統合前のソース確認（Workによる独立確認）

対象commit: `a10c367577439bb5a7e33c4740570a4da8e77a28`。2026-11-28。Work所有ファイルの自己検証とは区別する。サイト本体の実ブラウザ監査は、閲覧可能な非本番URLがなく未実施。

## 独立に実行した確認

Node 24.22.3で `npm ci --ignore-scripts`、`npm test` は44件成功、`npm run check` はAstro60ファイル診断0件とTypeScript成功。DB専用19件・e2e25件はClaude側の報告でありWorkは再実行していない。PostgreSQL実行環境とスナップショットがなくDB試験・本体buildは未実行。ローカルファイルや候補データを公開デプロイして検証することはしていない。

## 修正・合意が必要な点

| 優先 | 箇所・条件 | 確認した挙動・影響 | 提案・検証範囲 |
|---|---|---|---|
| 公開前P1 | `src/lib/labels.ts:71` にci_level=0.975の有限区間を渡す | 実関数の再現結果は `RR 0.98（98%CI 0.92〜1.05）`。97.5%の情報が変わる。数値は合成入力であり研究結果ではない | `proposals/claude-ci-display.patch` は整数丸めを除去する。対象commitにgit apply --check成功。適用と回帰試験は所有者側で実施 |
| 公開前P1 | `src/pages/evidence/[id].astro:73`、`src/pages/internal/[...page].astro:140` | 見出しが95%固定。共通OutcomeViewに片側・無限境界の明示型がなく、実在OPTiMISEの97.5%片側を損失なく表現できない | パッチは見出し一般化のみ。共通schemaでlevel/sidedness/bound kindを決めるまでWork adapterは文章と原型を保持し警告を返す |
| 公開前P1 | `db/migrations/20261128000100_init.sql:193` outcomes、`pipeline/snapshot.ts:191` | study_fieldsにはverified_by/atの同時NULL制約があるがoutcomesにはない。snapshotはbyだけでhuman_verifiedを決めるため、by有/at無の数値を照合済みと扱う経路がある | outcomesにも対応制約とsnapshot両値確認を提案。既存データ整合確認、境界値DB回帰試験が必要。ソース上の経路確認のみ、DB実行再現は未実施 |
| 日次稼働前P1 | `pipeline/sources/pubmed.ts:126`、`pipeline/daily.ts` | EDAT窓だけでは古い論文の後日の修正が窓外になる。ESummaryだけではRetractionIn等の原文側リンクを十分に保持しない。1万件超の分割も未実装 | WorkのCRDT/LR・EFetchリンク・日単位分割を接続候補にする。現在の失敗検出やcheckpointを維持しながら統合する |
| 統合前P1 | `pipeline/ingest.ts` upsertRawRecords（既存レコードの書誌UPDATE） | Workの省略したauthors/巻頁等を空値付きRawRecordにすると、既存の豊かな書誌を消すおそれがある | 直接接続を保留。取得項目拡張またはfield-presence-awareな更新契約を先に合意 |
| 方針合意 | `db/migrations/20261128000200_publication_gate.sql:125` | confirmed通知は保留し、metadata_update由来candidateは保留しない。Workは通知候補でもゲートを閉じる | 誤検知と見逃しの扱いを人間の裁定SLAと併せて決める。これは単純な欠陥と断定しない。訂正/撤回の確定通知を自動公開へ通さない |

認証済み人間の識別、通知裁定、本番の権利確認は未完の本番前要件として扱う。公開未実施の現段階で漏えいや医学的事故が起きたと推測していない。

## 統合手順

PR #1を正本仕様として、Work PR #2はtools/evidence-pipeline配下だけを追加する。PMID→GME-6桁は正本DBからエクスポートされた実IDを使う。テンプレートは全件nullで、未解決なら出力を止める。医療者audience=professional、created_by.kind=ai、段落/数値のclaimsを保持する。6本の独立編集記事は人間による段落別根拠確認後に取り込む。いずれもdraft以外の状態にしない。

修正担当が共通schema・DB・サイトを更新した後、Workが自分の実装ではない修正箇所を再確認する。WorkパッケージはClaude Code等の別担当レビューを受ける。
