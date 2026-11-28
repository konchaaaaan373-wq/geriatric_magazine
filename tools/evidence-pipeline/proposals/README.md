# Claude Code所有ファイルへの修正提案

対象: Claude PR #1の統合済みmain `51e7a4a8d04471e88010f54b751ce20a518550fa`。Workは所有ファイルへ適用せず、別worktreeで試験した。

| ファイル | 問題・修正 | 検証と限界 |
|---|---|---|
| `claude-ci-display.patch` | 97.5%を98%へ丸める表示を修正、95%固定見出しを一般化 | 実formatterの回帰例を再現し修正後に成功。片側・無限区間の共通schemaは未解決 |
| `claude-outcome-verification.patch` | 監修者だけでなく照合日時も必要とするsnapshot判定。outcomesの対整合制約を新規migrationで提案 | 実loaderの模擬DB行テストは修正前失敗→後成功。新規DB制約の実DB試験は未実施。既存行が不整合ならmigrationは失敗させ、黙って埋めない |
| `common-regression.test.ts` | Claude実装を直接importする独立した2件の回帰試験 | 試験入力は合成fixture。実DBからの公開漏えいを再現したものではない |

リポジトリrootで適用可能性を確認する。

```sh
git apply --check tools/evidence-pipeline/proposals/claude-ci-display.patch
git apply --check tools/evidence-pipeline/proposals/claude-outcome-verification.patch
```

共通コード担当のブランチで両patchを適用後、独立テストを実行する。

```sh
node --test tools/evidence-pipeline/proposals/common-regression.test.ts
npm test
npm run check
npm run test:db
npm run build
```

Workの隔離worktreeでは追加2件・既存47件・型検査が成功。DB migration試験はPostgreSQL未導入のため未実行。既存GitHub CIのDB20件/e2e25件成功は修正前Claude版の結果で、このpatchのDB試験の代用にしない。

表示値欠損、95%、97.5%、片側97.5%上限無限、監修者のみ・日時のみ・両方なし・両方ありを別々に扱う。OPTiMISEの片側区間は共通型の合意までdraft本文で保持し、OutcomeViewへ無理に変換しない。
