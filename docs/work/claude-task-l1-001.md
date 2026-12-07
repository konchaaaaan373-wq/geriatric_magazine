---
task_id: L1-001
project_id: GERIATRICS-SITE-001
checked_on: 2026-12-05
status: instruction_issued_awaiting_execution
research_owner: Work
integration_owner: Claude Code
source_main_commit: c94a4020e065adedc441b242a5e5024584fe1398
---

# Claude Codeへの第1指示：既存Reference 1ページの更新候補を検証する

[内容充実ラダー](content-ladder-20261205.md)の最初の制作単位。対象は既存Reference `frailty`、asset `concept-frailty` の1ページだけ。新しいスキーマ・URL・監修機構を作らず、既存の非公開受渡しを現行の作業台で確認できる形にする。医学監修・利用条件の裁定・公開は本人の別操作である。

指示は [Issue #53](https://github.com/konchaaaaan373-wq/geriatric_magazine/issues/53) に登録済み。Claudeの受領・着手・完了は、返答またはPRを観測するまで未確認とする。自動のモデル起動や定期ジョブは設定しない。

## 入力（医学本文は非公開）

- [非公開パケットのフォルダ](https://drive.google.com/drive/folders/1hW5V3mZCUP8jlInRvepKwr7F645Tdjmj)
- [ZIP](https://drive.google.com/file/d/166gnPjkzHClvHxZPbSogtcY0Xe1MzW8l/view)：`L1_001_Frailty_Overview_20261205.zip`
- [既存スキーマのJSON](https://drive.google.com/file/d/181OmZrbNwRlHBhtP7vbi5-wZVTZXByAT/view)：`Reference_Frailty_Overview_L1_001_20261205.json`
- 監修の入口は同フォルダの `Review_Start_L1_001.md`。原典位置、閲覧範囲、利用条件案、差分、未確認資料、再検証スクリプトをZIPに同梱。

| 検証対象 | SHA-256 |
|---|---|
| ZIPのファイルbytes | `eadca3d9be69f8a6ba74c13f78ae59dec01cead5dae8bb09c208b3d42344dada` |
| JSONのファイルbytes | `6ed221f3d9759ca72a58dfae453982928e1c002040432d3c8e1f34d96eac084f` |
| 既存 `referenceCheckpoint` のJSON正規化hash | `81c54671a76a589a29e4502b1ac60b829fa015aa51eb35b84a26c6411a3f3bb9` |

Driveの読取権限がない場合は公開共有に変えず、利用可能な正規の私的な受渡し経路があるか確認し、なければブロッカーを記録する。本文や監修資料をIssue・PR・CIログ・artifactへ転載しない。

## 実装・検証の順番

1. 最新main、AGENTS.md、`npm run brief`、`docs/status.md`、開いているPRを確認。担当を記録し、別ブランチで作業する。PR #52の文書は未統合の提案を含むため、mainへ入ったと仮定しない。既存20研究・6記事、既存Referenceの制作物を作り直さない。
2. パケットをrepo外へ置き、hashと `work-reference/1` を検証する。`pipeline/reference/{types,validate}.ts`、`pipeline/concept/content.ts`、`pipeline/import/reference.ts` を再利用する。対象ID、既存3本文項目のID、年表5項目の順序は保存する。
3. 現在の正本DBを**読み取りで**確認する。対象assetの現行版・人が編集した版・既存承認・原典利用判断を確認し、パケットの旧稿差分とは別に現在DBとの差分を作る。今回の比較元は11月30日の非公開分割bundleであり、本人PCの現在DBをWorkが確認したものではない。
4. **共有原典6件の更新影響を先に調べる。** `importReferenceBundle` は本人版のskip判定より前に `reference_sources` を更新する。sourceのscope修正を含むため、他ページや人の利用判断への影響、再確認が必要な版を列挙する。先に正本DBへ実行してから影響を調べる運用にしない。
5. 破棄可能な試験DBまたは既存の保護されたローカル環境で既存importを検証する。本人版を上書きしないこと、同一入力の再取込で新しい版を増やさないこと、ID/DOI/PMIDの衝突を拒否することを確認する。正本DBへの取込は、現在版と共有原典の影響が解消した後の既存運用で扱う。
6. 既存作業台で17項目（本文12・年表5）の原典位置と確認範囲、8原典の利用判断、変更3・追加9・削除0の差分を確認する。**旧稿も未承認なので、不変の年表を照合済みにしない。** 新資料の全文未確認や既存確認の継承を、本文確認済みへ格上げしない。
7. provenanceを点検する。現状の `ensureAiRun` は `input_source_kinds` を固定値で記録している。今回の実際の確認範囲と記録が食い違う場合は、既存仕様内で小さく修正し、失敗例を含む試験を追加する。共通仕様の変更が必要なら提案にとどめ、医学/権利のゲートを弱めない。
8. 表示変更が必要な場合だけ、既存の保護された試作/ローカル画面でPC1440×900、SP390×844、320幅、拡大、キーボード、原典への到達を確認する。医学本文を公開の見本に使わない。コード変更には `check`・単体・DB・build、画面変更にはpreview/e2e/axeを実施し、未実施を明記する。

新しい監修資料CLI、承認DB、収集処理、公開用スナップショットの実医学データ、定期実行は作らない。本番公開・deploy・承認操作・課金・アクセス変更・破壊的DB操作・権利者への連絡は行わない。

## 戻り成果と受入条件

- コードの修正が必要なら1つのPR。修正不要なら無理に実装を増やさず、検証記録と私的な作業台への入口を返す。未監修本文をPRへ含めない。
- 現在版との相違、共有原典の影響、取込結果（sources/updates/versions/skippedHuman）、再取込の結果、試験、保護された確認先、未解決を示す。秘密・医療本文・DB接続文字列をログへ残さない。
- AI制作、Workの自己検証、Claudeの実装検証、本人の医学監修を分けて記載する。AIによる技術検証の合格を医学承認と扱わない。
- **Workが戻りを照合し、技術的な受渡しが終わったら、次のL1-002を1件だけ発行する。** 医学的な未解決が次ページへ影響する場合は持ち越してから進む。本人の承認待ちと技術の進行を別に管理する。

Work側は既存の純粋関数を使ったパケット検証12件に合格。これはWork自身の原稿・データの自己検証であり、正本DB取込、本人版保全、実画面、医学監修、権利裁定を確認済みとするものではない。原典の詳細は非公開資料に記録した。
