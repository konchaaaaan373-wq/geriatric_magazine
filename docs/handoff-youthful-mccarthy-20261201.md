# 引き継ぎ：session youthful-mccarthy の未着手・残り（2026-12-01）

このセッションの成果はすべて main に統合済み（PR #14・#16・#21・#25・#28・#32 など、最終 58eb417）。以下は未着手、または本人の判断・操作を待つ項目。分担は `docs/status.md` の担当表、優先順位は同ファイルの「本人の方針」。

## 1. 本人の操作（コードは用意済み）
手順は `docs/operations/local-canonical-db.md`。
- [ ] Mac で初回の準備：`npm run doctor` → `npm run setup:local` → 本人の登録（全役割）とパスフレーズ → 抄録の利用許可の記録（`review permit-source DB-PUBMED abstract …`）
- [ ] 19件の要約の AI 下書きを取り込む：非公開 Drive の `Evidence_Drafts_20261201` をリポジトリの外に置き、`npm run drafts:check -- <フォルダ>`（abstracts.json がない場合は `validate:work`）→ `npm run import:work -- <フォルダ>`。README に研究ごとの要確認点（抄録の誤植が疑われる箇所を含む）
- [ ] 作業台の `/cards` で書誌カード39枚を照合・承認・公開 → `/publish`（または `npm run snapshot:publish -- --source db`）→ 公開用スナップショットをコミット・push
- [ ] バックアップの運用：`npm run backup` を作業のたび、月1回 `npm run backup:drill`

## 2. 未着手（開発）
### 研究の監修の効率化（②）
- [x] 作業台のキーボード操作：スクリプトを使わない accesskey で、h 一覧・n 次の研究・v まとめて照合・s 提出。承認と公開は意図した操作に限るためキーを割り当てない（一覧の画面に案内）。2026-12-01、session「老年医学マガジン開発戦略」
- [x] 要約の画面で、要約の本文と照合済みの数値を並べて見比べる表示：要約も記事と同じ画面（`renderAsset`）で、段落ごとに「数値の照合」と「根拠の研究」（結果の数値と照合の状態）の列が並ぶことを確かめた（2026-12-01、開発用 DB の要約で確認。追加の実装なし）
- [ ] 実際の監修での所要時間の測定を見て、時間のかかる操作を特定する（測定の仕組みは PR #34 で送信ごと・基準ページの照合を含めて拡張し、作業台の「監修の所要時間」画面に1件あたりで最も時間のかかる操作を出す。本人の実際の監修の記録が要る）

### 収集・構造化・記事候補（④）
- [x] 記事の下書きの準備：`npm run article:prepare`（`pipeline/article-prepare.ts`）が承認済みの要約・照合済みの数値だけを非公開フォルダに書き出し、`npm run import:articles`（`pipeline/import/articles.ts`）で記事だけのフォルダを取り込む。規則は `docs/operations/drafting-brief.md` の「記事」。2026-12-01、session「老年医学マガジン開発戦略」
- [x] `add:pmid` の候補探し：`npm run find:pmid`（`pipeline/collect/find-candidates.ts`）。テーマの検索式に研究デザインの絞り込みを足して ESearch・ESummary（抄録なし）で一覧にし、正本DBにある研究を除く。定期実行にしない。2026-12-01、session「老年医学マガジン開発戦略」
- [ ] 抄録の DB 保存：ADR-0015 決定4 の補足どおり、AI 下書きを自動で作る段階（AI API の契約後）で表を作るか決める

### 公開経路
- [x] サイトマップに、承認済みの書誌カードで公開した研究を含める：PR #23 で対応済み（`src/lib/sitemap.ts` の `evidencePublished`＝承認済みの要約か承認済みの書誌カード、撤回は除く。漏えい検査の条件と同じ。`tests/unit/sitemap.test.ts`・`tests/db/publish-path.test.ts` で確認）。2026-12-01、session「老年医学マガジン開発戦略」が追記
- [ ] macOS（Homebrew）での `setup:local`・作業台・バックアップの実機確認（このセッションは Linux のクラウド環境でのみ確認）

## 3. 本人の判断待ち（`docs/status.md` の承認待ちの表）
- AI API の提供者・予算（下書きの自動化の前提）
- 定期実行の有効化（正本DBが PC にある間は `.github/workflows/daily.yml` を使わない。PC で `npm run daily -- --dry-run`）
- 運営者・監修体制・訂正窓口の表示（UI-06）、検索エンジンへの掲載（noindex の解除）
- ホスティングの DB（事業化のとき）。論説・インタビューは事業化まで保留

## 4. 環境のメモ
- このクラウド環境（設定名 neco）の許可ホストに `eutils.ncbi.nlm.nih.gov` を追加した（2026-12-01、本人の承認。抄録の取得のため）。不要になれば環境の設定から外す
- 未監修の医学内容（下書き・抄録）は公開リポジトリに入れない。受け渡しは非公開 Drive（`Reference_Concepts_20261130` と同じ親フォルダ）
