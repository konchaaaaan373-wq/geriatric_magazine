# 基本概念リファレンス：制作・受渡しの提案

フレイル・サルコペニアの定義・基準を、原典と版に戻れる形で制作するための変更。main `b705ea8`（PR #5統合後）を起点とする。既存20研究・6記事と80情報源を変更しない。共有DB・公開スナップショット・公開ゲート・恒久URL・監修作業台の状態遷移は変更しない。

## 所有と保存

- 公開repo：`pipeline/reference/`、生成CLI、原典ではない模式fixtureと試験、手順。
- 未監修本文・基準値・原典照合資料：プロジェクトの非公開Drive `Reference_Concepts_20261130`。これらをPublic GitHubへ追加しない。
- 出力は閲覧スナップショット。医学内容の編集原本はDriveの受渡しJSON（DB取込後は共通DBに移し、二重の承認正本を作らない）。人の医学的承認は既存DBだけで記録する。

## 使い方

```sh
npm run reference:build -- /private/reference.json /private/empty-output
# 前回以降の変更だけを抽出する場合
npm run reference:build -- /private/reference.json /private/new-output /private/old/Reference_Checkpoint.json
# 正本由来のpreview snapshotで、実在識別子が一致した書誌だけを対応付ける場合
REFERENCE_SNAPSHOT_FILE=data/snapshots/preview/snapshot.json npm run reference:build -- /private/reference.json /private/new-output
```

ネットワーク取得もDB書込もしない。出力先は空の私的フォルダ。checkout内は`private-reference/`か`reference-review-output/`だけに限定し、公開ビルドへ接続しない。生成物は`index.html`、ページ別HTML、基準確認CSV、Checkpoint/Delta、未確認事項、`Workbench_Draft_Plan.json`。

## 提案形式：work-reference/1

`pipeline/reference/types.ts`がこの独立した受渡し形式の正本。**共通SnapshotやDBの新しいschema_versionではない。** 原典ごとの識別子・版・確認範囲・権利、定義、段落と出典位置、基準、概念の変遷、監修で確認する問いを持つ。

基準は、役割（定義/症例発見/診断の構成要素/重症度/評価尺度/転帰）、版、対象、年齢、性別、測定法、補正、値、不等号、単位、原典位置を一組で扱う。欠けた不等号や単位を一般知識で埋めない。原著指定箇所と公式解説を区別し、AIによる照合を人の照合と表示しない。

源資料の版・確認範囲・利用条件が変わった場合も、関連した段落/基準のhashが変わり、Deltaに現れる。Checkpointは変更検出であり、承認証明ではない。転載権限のpendingや未確認の境界は自動的な公開合格にならない。

## 既存監修作業台との接続：要合意

PR #5の`pipeline/import/work-review.ts`と`pipeline/review/`を再利用する。新しい監修サーバー・承認CLI・DBは作らない。

`Workbench_Draft_Plan.json`は本文を既存`BodySection`のparagraphs/listへ変換し、`topic_page`/`professional`の**候補**を作る。正本由来スナップショットのDOI/PMID/URLに厳密一致した場合だけ、既存GMEを参照する。未割当と識別子矛盾を止め、恒久IDを捏造しない。Asset/TopicのIDは提案に留め、共通CLIで取込実装を合意するまでDBへ投入しない。

診断の閾値をRCT等の`outcomes`へ入れない。現行作業台の数値照合は研究結果/構造化項目との一致に基づくため、基準値がunmatchedとなり得る。**この警告を弱めず**、規範的主張の出典・版・測定条件を確認する導線を追加する設計をClaudeへ提案する。DB変更が必要なら別ADR/PRとする。

取り込み時には、既存の`ai_runs`、AI作成の版、解消までblockingな`review_issues`を使う。人が修正した版を上書きしない。閾値の数値が一致するだけでは医学的承認にも権利の承認にもならない。

確認中にClaudeのPR #7（`9463802`、未統合）を確認した。照合の書き込みを既存作業台の`verification_events`に一本化し、原文位置と値の変更による失効を強める変更である。取り込み時はこの方針に従い、別の照合・承認CLIを追加しない。本PRは当該DB/作業台ファイルを変更しない。

## PR #6との差分

PR #6は旧mainを基準にした画面改善と監修資料移植の候補で、まだ未統合。最新mainのPR #5はWork記事と品質指摘を既に取り込んだ。PR #6の医学データ移植と監修機構を一括で戻さない。本PRはPR #6へ依存せず、共有作業台の複製やデータ再投入を行わない。PR #6の画面改善は統合担当が採否と衝突を別確認する。

## 検証の境界

Workのコード/本文/図/表の確認は自己検証。テスト・CIを人の医学監修や独立した人の監査としない。今回の概念図は独自の説明用構成で、原著の診断図・尺度の図やレベル文・質問票を複製しない。未監修の実内容入りHTMLはローカルのみ、CIは医学的意味を持たない模式データだけを使用する。

既存CIのe2e実行後に、reference模式試験のJPEGだけを7日保持する。テストや定期処理を重複起動する新規workflowは作らない。私的な本文・原典の画面・traceはCI artifactへ含めない。

共通の公開0件/noindexを維持し、merge・本番配信・課金・定期ジョブ・アクセス変更をしない。正式な恒久URL、公開前の運営者/監修情報、権利の裁定、原典アクセスが必要な箇所は非公開の監修資料へ残す。
