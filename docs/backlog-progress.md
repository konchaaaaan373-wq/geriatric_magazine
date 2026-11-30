# バックログの進捗（Claude Code 担当分、2026-11-30）

対象：Drive の `Geriatrics_Development_Backlog_MASTER.md`（GERIATRICS-BACKLOG-001 v1.0.0）。ブランチ `claude/youthful-mccarthy-0pqhtt`（起点 main `b705ea8`）。
状態の語はバックログに合わせる（planned / ready / in_progress / blocked / verified / accepted / done / superseded）。**verified はコードと自動試験の確認で、医学監修・本人の受入（accepted）ではない。**
医学的内容の承認は 0 件（この作業で承認・公開した実データはない）。

| ID | 状態 | 何をしたか | 証跡 | 残り |
|---|---|---|---|---|
| I01 PR #7 統合 | verified | 差分を読み、作業ブランチへマージ。型・単体・実DB・E2E・公開ビルドを再実行 | `49ae38a` | main への取込（PR）は本人の判断 |
| I02 PR #8 統合 | verified | 汎用コードと模式 fixture を統合（package.json の衝突のみ解消） | `aee3934` | 同上 |
| I03 PR #6 限定取込 | verified | 採否表を作り画面改善を採用、review:pack と表示用模式ビルドは見送り。旧 PR #2 はクローズを提案 | `5b0bdd5`、`docs/work/pr6-adoption-20261130.md` | PR #2・#6 のクローズは本人の判断 |
| I04 概念の共通DB | verified | concepts・concept_criteria（outcomes と別）・record_rights。版・閾値・位置・対象・単位・演算子・権利を保持 | `61e3452`、ADR-0012 | — |
| I05 作業台への接続 | verified | 基準行の照合・修正・取消・削除、利用条件の判断、承認の前提の表示、失効と保留、版の差分 | `61e3452` `5fa1a34`、`tests/db/concepts.test.ts` | — |
| I06 初回縦断 | verified（模式） | 取込→照合→承認→公開→訂正で保留→再承認を組み込みDBで再現し、公開ビルドの漏えい検査まで（CI でも実行） | `npm run build:specimen` | Work の実データ（非公開）を手元DBで取り込む確認は未実施（この環境に Drive のファイルを保存する手段がない） |
| I07 漏えいの多層検査 | verified | リポジトリ境界の検査を追加（CI）。公開版の原文位置から AI メモを除外。概念ページ・サイトマップも検査対象に | `75d9089` | 実際の配信先でのアクセス制限の確認（本人） |
| I08 認証・権限 | verified（試作） | 5つの役割を DB で強制、scrypt のパスフレーズで本人確認、ロックと監査記録 | `85833e5`、ADR-0013 | 本番の認証基盤・職務の分離（本人の判断） |
| S08 訂正・撤回の監視（一部） | in_progress | 作業台に通知の裁定画面（確認・却下・解決・やり直し、理由必須、裁定担当のみ）。基準ページは出典の通知でも保留 | `0fb395f` | 自動検出の経路の追加（Crossref・Retraction Watch。外部取得は承認待ち） |
| U01 トップの導線 | verified | 基本概念の節。公開0件の空状態の整理（PR #6） | `5b0bdd5` | — |
| U02 テーマハブ | in_progress | テーマ⇔基本概念の相互リンク | `dba3ffe` | 研究・記事と概念の明示的な関係 |
| U03 日本語検索 | verified | 同義語・略語・AND、検索評価セット23問（訳題なしの再現率 0%→100%） | `60a8f46` | 辞書の監修者による見直し |
| U04 版別の比較UI | verified | 概念ページの版別の表と版の比較表（PC/SP・キーボード・axe） | `61e3452` | — |
| U06 SEO/AIO 基盤 | verified | JSON-LD（承認済みページのみ）・OGP・canonical（SITE_URL 指定時のみ） | `dba3ffe` | noindex 解除・ドメイン（本人の承認） |
| E07 研究詳細の改善 | in_progress | 公開版の結果表に人が照合した原文位置と原典リンク | `d593135` | 絶対効果・対象・限界の表示の拡充（照合済みデータが入ってから） |
| S07 日次の dry run | verified | `daily --dry-run`：取得・書き出し・記録なしで、正本DBの公開版と配信中の公開用スナップショットを比較。差分があり公開ゲートに通るときだけ配信要。失敗は終了コード1。日次ジョブは公開用スナップショットを DB から作り直してからビルドするよう修正（従来は古いファイルでビルドされた） | `tests/db/daily.test.ts` | 定期実行・コミット・デプロイは本人の承認 |
| O02 監修の実測 | verified | 作業台の照合ごとの所要時間を記録、`npm run verify -- metrics` で残量と見積り | `d593135` | 実際の監修が始まってからの計測 |
| O03 バックアップ・復元 | verified | 中身の指紋・公開スナップショットの一致・役割と公開ゲートの再確認、規模別の時間 | `75d9089`、`docs/quality/report.md` §4 | 本番DBサービスでの測定 |
| O05 品質ダッシュボード | in_progress | 試作版の内部画面「品質の指標」 | `5fa1a34` | 更新遅延・原典到達率の指標 |

## 本人の判断が必要なこと（作業は止めていない）
1. この作業ブランチを main へ取り込むか（PR を作るかどうか）。PR #6・#7・#8 と旧 PR #2 の扱い。
2. 監修者の登録と役割の割当（ADR-0013）。職務の分離を入れるか。
3. Work の実データ（基本概念）を手元の正本DBに取り込む実行（`npm run import:reference -- Reference_Bundle_20261130.json`）。
4. 公開・ドメイン・noindex の解除・本番DB・定期取得（従来どおり）。
