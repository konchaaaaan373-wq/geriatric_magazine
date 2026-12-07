# 学術制作と制作前の点検（2026-12-01）

Workが学術調査・構造化・原典照合・記事/Reference制作を主担当とする。Claudeは共通データ仕様・監修作業台・サイト統合を担当する。今回の新規医学原稿・照合CSV・図・検索/選別プロトコルは[非公開Drive](https://drive.google.com/drive/folders/1OtQ6LYX3dOlj1CmVqnGLoumOGFcp17VO)。人の医学承認・公開承認は0。既存成果の変更・再制作、正本DBの操作はしていない。

## 今回追加したもの

- 非公開：研究3報、Reference新規3ページ＋既存GLIMへの13数値行の補足案、記事2本、原典位置と権利の台帳、独自の概念図、全領域の企画棚・制作プロトコル。Referenceの完全性はpartial。具体的な未確認事項はDriveの `Review_Start.md`。
- 公開コード：`pipeline/content-production/planner.ts`、`scripts/plan-content-batch.ts`、模式データだけのテスト。収集・取込・承認・公開を行わず、制作前に供給した書誌の重複・識別子競合・通知候補・テーマの不足を確認する。
- 既存の書誌入力42行は正規化・重複除去で39報。これは供給ファイルの同定済み報告の数で、正本DBの全件数・独立した試験・参加者数ではない。既存20研究と追加19研究等を単純加算しない。

## 制作前点検の使い方

```sh
node --import tsx scripts/plan-content-batch.ts /private/content-plan.json /private/plan-output
```

入力は `ContentPlanInput`（`content-plan/1`）。`existing` と `candidates` は `{metadata: work-metadata/1, topic_ids: string[]}`、候補には `reason`、既存制作済みのReference IDは `existing_reference_page_ids`、候補ページは `reference_page_ids`。日付は `checked_on`。テーマは推測せず呼出し側で付ける。Referenceの既存目録は読取専用で使用する。

出力は `production-plan.json`。新規候補/既存/バッチ内重複/識別子の要裁定/通知の要確認を区別する。`plan_valid` は入力の計画としての整合を示すだけで、医学・権利・公開の承認ではない。タイトルの類似では同一視しない。同じ試験の別報やレビューの患者重複は人が確認する。

既存の識別子正規化と `mergeRecords` を再利用。入力・出力はcheckout外に限定し、symlink先も確認、既存出力の上書きを拒否する。新規依存・DB・外部取得・定期実行・デプロイを追加しない。ローカル模式測定は1千件+100候補98.5ms、1万件+100候補791.3ms（Node24、単回）。本稼働の性能保証ではない。

## Claudeへの具体的な統合要件

1. **未知テーマを静かに落とさない**：`pipeline/ingest.ts` の `assignTopics` は登録済みテーマだけ付与する。現行seedにない領域の原稿が構造検査を通っても分類が付かない。取込前の未知IDの警告/拒否と、既存のテーマ登録手順を整える。今回seedや共通スキーマは変更していない。
2. **記事の原著locatorを保持**：Markdown取込は参照番号と段落を結ぶが、添付した原著の節・表・行のsidecarを読まない。14段落の対応を非公開で残した。本文ハッシュとPMID→canonical ID照合を使う提案。既存の人の照合を上書きせず、別の承認UIは作らない。
3. **研究デザインの人による確認**：索引のRCTが検査の割付を指す場合がある。今回のツールは診断精度の語とRCT索引の組合せを確認対象にするだけで、自動的にデザインを確定しない。
4. **DBなしでローカル検証**：`pipeline/cli.ts:48` のDB pool生成がコマンド分岐より先にあり、`validate-work` もDB設定なしでは起動できない。純粋な検証関数を再利用して、必要なコマンドだけDBを要求する構成へ。
5. **版別目録の提案**：新しい基準・運用指針を既存版へ一括混入しない。共有目録の版追加/恒久URLはClaudeが判断。今回変更していない。

2026-12-07 の確認（統合時、main で確認）：1は `pipeline/ingest.ts` の `assignTopics` が未登録のテーマを黙って落とすまま、4は `pipeline/cli.ts` がコマンドの分岐より前に DB の接続を作るままで、どちらも未対応。2・3・5は未確認。

詳細な再現条件・受入条件はDriveの `Integration_Requirements.md`。共有目録・サイト・監修UI・公開ゲート・既存収集/下書き準備はClaudeの担当を維持する。廃止済みの `review:pack`、独立した旧収集基盤は復活させない。

## 検証と限界

本コードと新規医学原稿はWorkの制作・自己検証であり、独立監査ではない。既存の医学監修を代行しない。

- ローカル（main44918d4）：型検査成功、全ユニット225件（新規14件）成功、公開ビルド12ページと漏えい検査成功。研究3報・効果量7行の既存検証、記事14段落の出典対応、新規Reference3ページと既存GLIM補足候補（元6行を保持・13行を追加）のHTML生成を確認。
- `tsx` CLIのIPCがこの環境ではEPERMとなり、同じスクリプトを `node --import tsx` で実行。DBなしの構造検証は既存純粋関数で確認した。
- `npm run test:db` はローカルPostgreSQLがないため失敗（DB接続不能）。実DBを伴う回帰検査はPRのCIを確認する。正本DBへの取込・本人の照合・検索需要/Google実SERP・監修時間の削減・独立評価は未実施。

提出前にmain44918d4を追従。Claudeの4クラスタ15ページを確認し、重複する全面改稿は除外した。既存32ページのIDと候補6ページを点検し、新規3・既存3を区別。GLIMは元6項目IDを保持した数値補足候補へ変更した。`reference_candidates` の `already_drafted` は新規作成を避け、必要な更新だけ提案するための印である。
