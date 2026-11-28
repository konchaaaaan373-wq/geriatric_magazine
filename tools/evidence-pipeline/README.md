# 老年医学マガジン｜収集・検証パッケージ

PubMed、Crossref、Europe PMCの**書誌情報**を正規APIから取得する、独立した統合候補です。サイト本体・共通スキーマ・公開URLを変更しません。全コンテンツは人間の監修待ちで、本番公開・定期ジョブは含みません。

## ローカル検証

Node 24.22.3で検証しました。Node LTSを使用してください。

```sh
cd tools/evidence-pipeline
npm ci --ignore-scripts
npm run check
npm test
npm run validate:data
npm run build
```

通常テストは外部ネットワークを使いません。実在研究と合成fixtureを分離しています。

## 既存20研究・6記事の品質確認

`data/quality-review.json` は原著の確認範囲、32数値、研究方法・限界、論文単位の権利根拠、6記事47段落の根拠対応を記録します。元データ・数値・段落のhashが変わると検証に失敗します。全件がAI補助の自己検証で、人間の医学的承認はありません。

```sh
npm run review:pack -- /absolute/output/directory
```

HTML/Markdownと研究・数値・段落別CSVを生成します。HTMLは検索・重点確認の絞込み・記事の段落対照を備えます。承認操作や公開操作はありません。原著側の不一致（OPTiMISEのCI下限、BWITの適格基準と表1）は未解決のまま表示します。本文を一部確認した記録を、全文・補足の完読へ格上げしません。

Claude実装の独立確認用テストと修正案は `proposals/README.md`。Workのコード・記事・修正案の確認は自己検証として区別します。


## 一度だけ取得する

```sh
npm run collect -- --live --source pubmed --command count --topic cga --from 2026-11-21 --to 2026-11-27 --date-mode created
npm run collect -- --live --source pubmed --command collect --topic cga --from 2026-11-21 --to 2026-11-27 --date-mode both --page-size 100
npm run collect -- --live --source europepmc --command collect --topic cga --from 2026-11-21 --to 2026-11-27 --date-mode both
npm run collect -- --live --source crossref --command lookup --doi 10.1001/jama.2020.4871
```

`--live`がなければ接続しません。`src/sources.ts`の権利確認は2026-11-28の小規模書誌パイロット向けで、2026-12-28に再確認が必要です。抄録・本文・図表・訳文の保存/再配布許諾を含みません。本稼働時はtoolと連絡先の登録、予算、監視、保管先、公開権限を確認してください。

`runtime/`はローカルの出力と状態です。公開サイトの入力やgitの永続DBとして使わないでください。失敗時はcheckpointを維持します。ロックが残ったら実行中プロセスと前回終了状況を確認し、機械的に削除しません。`planWindow()`は重複窓と欠測日の追補を計画しますが、スケジューラーを起動しません。

## データと記事

- `data/clinical-evidence.json`：実在研究20件。CGA 5、frailty/生活機能6、薬剤関連9。2026年7件。抄録確認19件、本文の指定範囲確認1件。全件 `needs_human_review`。
- `data/curated-metadata.json`：20件のPubMed/Crossref書誌照合と統合済みメタデータ。原文抄録は保存していません。
- `data/guideline-context.json`：参照先4件。推奨・尺度・薬剤リストは転載していません。
- `articles/briefs/`：同じデータから生成した20件の構造化ブリーフ。
- `articles/clinician/`、`articles/public/`：各3本の独立編集記事。`data/article-manifest.json`で根拠IDと接続。
- `templates/`：医療者/一般向けの編集テンプレート。

`npm run briefs`でブリーフと記事manifestを再生成します。数値を変更する場合は原文位置を確認し、本文・数値監査・manifest・レビューをまとめて更新します。OPTiMISEの片側97.5%CI、異なる解析集団、多重検定、訂正通知を保持してください。

## 公開境界

`publicationPlan()`は認証済み人間の外部レジストリ、本文hash、根拠hash、公開権利を必要とする純粋関数です。AIの名前や記事側の自己申告を人間の承認と扱いません。訂正・撤回候補は関連する記事をブロックし、ロールバック時も現時点のゲートを再適用します。公開データhashに変更がなければ `should_build=false` です。

このパッケージ自体はログイン、署名付き監修API、裁定管理画面、デプロイ、緊急非公開化操作を提供しません。ゲートは統合契約であり、関数に任意の「trusted」配列を渡すだけで人間の実在・本人認証が保証されるわけではありません。統合側が認証・権限・監査履歴を実装してください。

`DraftPort`はAIプロバイダーの交換点だけを定義します。許諾不明・期限切れの本文を外部モデルへ送らず、実プロバイダー・課金は未接続です。

## 試作と性能実験

```sh
npm run prototype
npm run benchmark
```

`runtime/prototype/`は実データを使うローカル閲覧試作です。候補記事を含むため**本番ビルドから除外**してください。UIのDOM単体試験はありますが、実ブラウザのレイアウト・実機・WCAG適合検査は未完です。試作はサイト本体のデザインを確定しません。性能測定の合成データは医学コンテンツではなく、結果を実世界の捕捉率・検索品質と誤認しないでください。

## 統合前に読む

[INTEGRATION.md](INTEGRATION.md) に、スキーマの写像、担当境界、未実装部分、受入条件を記載しました。調査報告・72枚の参考サイト画像はプロジェクト資料で管理し、参照先の画像や個人用の運用文書を公開コードへ含めません。この実装の自己検証は独立監査ではありません。

## Claude Code PR #1 への受け渡し

正本PostgreSQLのPMID→GME IDの実エクスポートを受け取ってから、次を実行します。`data/canonical-mapping.template.json` は未割当の確認用で、そのまま投入するものではありません。

```sh
npm run export:inbox -- /absolute/path/canonical-mapping.json runtime/inbox-new
```

生成先は新規または空ディレクトリに限ります。未解決IDはmanifestにblockedを記録し終了コード1を返します。出力はAI下書きのみでDBへ書き込みません。共通スキーマにない片側信頼区間等は警告と原型を保持します。6本の編集記事の自動変換は、段落別の根拠対応を確認するまで保留です。詳しくはINTEGRATION.mdを参照してください。
