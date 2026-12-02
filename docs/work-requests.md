# ChatGPT Work への依頼事項（案）

前提：`AGENTS.md` と `docs/data-spec.md` を読み、`docs/status.md` の担当表に自分の範囲を書いてから作業する。正本DBには直接書き込まない。

1. **情報源台帳の利用条件の確認**（優先）
   `data/seed/sources.json` の候補80件のうち P0 の情報源について、利用規約の一次ページを読み、メタデータ・抄録・本文それぞれの「取得・保存・公開・AI処理」の可否と根拠URL・確認日を表にする。推測で「可」にしない。不明は「未確認」。
2. **一般向け記事の下書き**
   既存の3テーマ（CGA・フレイル・ポリファーマシー）で、`docs/editorial-guide.md` に従い1本ずつ。本文中の医学的主張には `claims` で研究ID（GME-…）と原文の位置を付ける。数値は原文で確認できたものだけ。
3. **研究の構造化の下書き**
   試作の21件から3件を選び、原文（オープンアクセスのもの）を読んで `study_fields` と `outcomes` の下書きを作る。各値に `locator` を付ける。人の照合前として `data_status` は記載どおり、`verified_by` は空のまま。
4. **ベンチマークの再調査**
   `docs/design-system.md` の表（Quanta、OWID、AIDB、スポーツ栄養Web、昭和医大、McMaster、PaperLens、健康長寿ネット）を、実際のページを見て更新する。画面の構成要素と、取り入れる／取り入れない理由を具体的に。

しないでほしいこと：レビュアーとしての承認、公開操作、移行ファイルの変更、有料サービスの登録、個人名の記載。

## 統合後の置き場所（2026-11-28、ADR-0009）

`tools/evidence-pipeline/` は廃止し、次へ移しました。今後の修正はこちらへの PR でお願いします。

| 以前 | 現在 |
|---|---|
| `src/{http,sources,util,pubmed,crossref,europepmc,merge,queries}.ts` | `pipeline/collect/` |
| `src/validate.ts` / 臨床の型 | `pipeline/import/work-clinical-validate.ts` / `work-types.ts` |
| `data/` と `articles/{clinician,public}` | 非公開の受け渡し（Git 管理外の `private-work-import/`・Drive）。試験用は模式データ `data/specimen/work-import/`（ADR-0016） |
| `tests/{connectors,http,clinical}.test.ts` | `tests/unit/collect-*.test.ts` / `work-clinical.test.ts`（vitest） |
| `npm run validate:data` | `npm run validate:work` |
| 状態ファイル・公開判定・Inbox 出力・試作サイト・ブリーフ生成 | 削除（DB と共通パイプラインで代替。対応表は ADR-0009） |

実研究の臨床データ・記事の下書きは PR にせず、非公開の受け渡しで渡してください（公開リポジトリに入ると CI の境界検査で止まります。ADR-0016）。受け渡す前に `npm run validate:work -- <フォルダ>` を通してください。取込（`npm run import:work`）は人の照合前の下書きとして入り、人が照合した値は上書きされません。
