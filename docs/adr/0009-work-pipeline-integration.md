# ADR-0009 Work の収集・検証パッケージの統合

- 状態：採用（2026-11-28）
- 関連：ADR-0002（DB）、ADR-0003（チャネル）、ADR-0007（定期処理）、ADR-0008（同一性と版）

## 背景
Work の PR #2 は `tools/evidence-pipeline/` に独立したパッケージ（Node 24・TypeScript 7・`node --test`・独自の状態ファイルと公開判定）を追加した。
共通の正本は PostgreSQL と `pipeline/` であり、同じ機能を二系統で持つと、重複排除・保留・公開判定の規則が食い違うおそれがある。

## 決定
一つのパッケージ・一つのテスト系・一つの正本DBにまとめる。`tools/evidence-pipeline/` は廃止する。

| Work の部品 | 統合後 | 扱い |
|---|---|---|
| `http.ts`（許可・速度制限・再試行・予算） `sources.ts` `util.ts` | `pipeline/collect/` | そのまま採用 |
| `pubmed.ts`（EFetch、crdt/lr 窓、1万件超の分割、CommentsCorrections） | `pipeline/collect/pubmed.ts` | 採用。旧 ESummary の定期取得クライアントは削除 |
| `crossref.ts` `europepmc.ts` | `pipeline/collect/` | 採用（情報源の有効化は人が行うまで無効） |
| `queries.ts`（テーマ別検索式） | `pipeline/collect/queries.ts` | 採用。`daily.ts` の単一検索式は削除。テーマを topicHints に使う |
| `merge.ts`（取得元間の統合） | `pipeline/collect/merge.ts` | 収集前の正規化にのみ使う。永続の同一性判定は DB（`identifiers`、ADR-0008） |
| `types.ts` | `pipeline/collect/types.ts`（書誌）と `pipeline/import/work-types.ts`（臨床） | 分割 |
| `validate.ts` | `pipeline/import/work-clinical-validate.ts` | 取込前の検証に使用 |
| `state.ts`（JSON 状態・checkpoint） | — | 削除。`ingestion_runs` / `source_state`（排他・失敗時に窓を進めない）で代替 |
| `planning.ts`（取得窓） | — | 削除。`computeWindows`（重なり付き欠損回収）で代替 |
| `publication.ts`（公開判定・hash） | — | 削除。DB の公開ゲート（トリガ・`live_assets`）と `selectForChannel`・`content_hash` で代替 |
| `claude-adapter.ts` `export-inbox.ts` | — | 削除。`pipeline/import/work-clinical.ts` が DB に直接下書きを作る（PMID→GME の対応表を人が作る必要がない） |
| `draft-provider.ts` | — | 削除。`pipeline/ai/boundary.ts`（ADR-0005）で代替 |
| `search.ts` `brief.ts` `prototype/` `benchmarks/` | — | 削除。サイト（Astro）と `src/lib/search.ts`、研究詳細ページで代替。性能は `scripts/perf.ts` |
| `data/*` `articles/{clinician,public}` | `data/work-import/` | 保管。20件は `npm run import:work` で取込 |
| `articles/briefs/`（20件の生成物） | — | 削除。同じ内容をプレビューの研究詳細ページで表示する |
| `README` `AGENTS` `INTEGRATION` `proposals/` `templates/` | `docs/work/` | 経緯の記録として保管 |

### 共通仕様の変更（移行 0003）
1. **信頼区間**：`outcomes.ci_sided`・`ci_lower_unbounded`・`ci_upper_unbounded` を追加。片側区間・無限境界を構造で持ち、代用値を DB が拒否する。表示は水準を丸めない。
2. **検証の対**：`outcomes` の `verified_by` と `verified_at` を対で必須にし、スナップショットも両方を要求する。
3. **既存書誌の保護**：`RawRecord` の書誌項目を任意にし、未取得の項目は更新しない。`records.primary_source_id` 以外の情報源は空欄だけを埋める。
4. **訂正・撤回・懸念表明は候補の段階で保留**：依存資産を `needs_recheck` にし、後から作られた資産も保留する。通知が未裁定または確定の研究に依存する版は、人の再承認があっても公開できない。人が通知を `dismissed` / `resolved` にしてから公開する。自動では再公開しない。
5. **通知の重複防止**：`integrity_events.notice_key`。通知そのもの（訂正文の PMID・DOI）を鍵に含め、解決済みの訂正のあとに出た別の訂正は新しい候補になる。
6. **抄録の取得**：PubMed EFetch の XML には抄録が含まれる。保存しなくても取得に当たるため、`source_permissions` の DB-PUBMED/abstract が allowed または conditional と記録されるまで、EFetch も検索も送らない。

## 結果
- 依存は `fast-xml-parser` 1件の追加のみ（exact 版指定）。TypeScript・テストは既存の版に統一した。Work のテストは vitest でそのまま通る。
- 単なる書誌更新（`source_version_change`）は保留しない（従来どおり確認候補）。訂正・撤回系だけを候補段階で止める。
- 同じ論文を ESummary（手動取得）と EFetch（定期取得）の両方で入れると、項目の差で一度だけ書誌更新の候補が出る。
- Work が今後コネクタを直す場合は `pipeline/collect/` に対して PR を出す（`docs/work-requests.md`）。
