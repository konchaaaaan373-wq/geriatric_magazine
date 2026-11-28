# Claude Codeへの統合提案

Workは情報源コネクター・検証データ・記事テンプレート・テスト・独立試作を担当する。サイト本体、共通データ仕様、アーキテクチャ、公開URL、統合はClaude Codeが担当する。このPRの実装は`tools/evidence-pipeline/`に閉じ（共有の`docs/status.md`には担当・検証結果のみ反映）、rootの依存・サイト・DB・Actions・ホスティングを変更しない。

## 提案形式

| 形式 | 目的 | 統合時の扱い |
|---|---|---|
| `work-metadata/1` | APIで取得した識別子・書誌・provenance・通知候補 | 共通スキーマへのadapterを作る。名前や型をそのまま採用する義務はない |
| `work-clinical/1` | AI補助の原文照合、PICO・数値・限界・外的妥当性 | 編集候補へ取り込む。人間のレビューを継承しない |
| `work-state/1` | ローカル単一writerの原子スナップショットとcheckpoint | GitHub Actionsの一時ディスクを永続DBと扱わない。永続先と同時実行制御は統合側で確定 |
| `work-publication/1` | 承認済み公開コンテンツのhashと停止理由 | 承認API・権限・現行データに結びつけ、hashが変わる時だけサイトを再生成 |

`evidence_id=ev-PMID`と`metadata.record_id=pubmed:PMID`は今回の写像であり、サイトの永続IDを確定するものではない。記事manifestは両方を明示する。DOI/PMID/PMCIDのaliasと経路別出典を保持する。同じ試験の別論文は別レコードとしてtrial familyで結ぶ。出版社・所属から研究国を補完しない。

`null`のCIを生成しない。`reported_interval`で95%両側以外を区別し、無限上限をJSONのInfinity文字列にせず構造で保持する。日本語ラベルと機械値を分ける。欠損の理由（未報告/未確認/非該当）の完全な型分離は共通スキーマで改善する余地がある。

## 受入条件

1. `npm ci --ignore-scripts`後、型検査・テスト・20件データ検証・ビルドが成功する。
2. 通常CIはネットワークを使わず、fixtureは実研究と区別される。
3. `--live`なしの接続、期限切れの許諾、APIの上限・欠落・重複・不進行を成功扱いにしない。
4. 本文・根拠変更は承認を失効し、訂正/撤回候補を持つ記事は再確認まで公開しない。全20件・全6記事の人間承認はゼロ。
5. AIモデルや記事本文が人間の監修者を指定しても、認証済み外部レジストリなしで承認しない。
6. 公開スナップショットと検索索引の元データhashを一致させ、無変更ならデプロイを省略する。
7. スケジュール・デプロイ・有料API・破壊的DB変更はこのPRに追加しない。

## 統合側に残る作業

- 収集の永続保管先、認証済み編集・承認サービス、追記型監査と人間の通知裁定。
- 日次1回の収集と公開を分離したジョブ。本稼働の承認後にのみ有効化。最終成功監視、未取得期間追補、失敗通知、広い期間の再検索。
- 採用済みPMID/DOIの再照合と出版社/Retraction Watch等の追加経路。Crossref原DOIの照会だけで全通知を保証しない。
- 訂正・懸念・撤回の人間による裁定。今のコードはゲートを保守的に閉じるため、裁定機能なしでは通知後に自動再公開しない。
- metadataの応答から抄録を捨てる前のネットワーク受信と、本文の保管・外部AI送信・公開許諾を区別する。所属機関の閲覧権を転用しない。
- PC/SP/320幅・200%拡大・キーボード・読み上げ・本体のSEO・性能・アクセシビリティを実画面で確認する。
- Workが書いた箇所は自己検証。Claude Codeまたは別担当のレビューを必要とする。

## 医学・権利上の保留

OPERAMとSENATORに訂正通知がある。OPERAM訂正はMMAS計算と一部の表・補足を修正し著者は結論不変と記載するが、今回の人間による確認は未完。SENATOR訂正文本文を確認し、図1の追跡不能56→40、表3の死亡評価30日→12週を記録した。著者は統計・結論不変と記すが、人間による裁定は未完。公開へ進めない。CochraneのUpdateOf/new_versionは旧版との関係で、現行版の撤回とは異なる。

初回は19件抄録・1件本文指定部分だった。品質改善では全20件の記録を再確認し、11件は本文の選択した方法・結果等の節にも照合した。研究別の範囲は`data/quality-review.json`を参照し、全文全体・補足/登録原票の確認済みとはしない。RoB・GRADEは全件未実施。WHO ICOPE、日本のCGAガイドライン、NICE、Beersの参照は文脈であり、正式な推奨評価や表の利用権を移譲しない。

## ソースの現在地

3 APIの小規模書誌取得だけを実証。J-STAGEには保存制限があり、医中誌・SinoMedは本用途の契約条件が未確定。これらを未確認のまま有効にしない。地域・言語の捕捉率は未測定。API件数を公開記事数や世界の全研究数と表示しない。


## 共同仕様 PR #1 との照合（追加）

2026-11-28、Claude Code PR #1 `a10c367577439bb5a7e33c4740570a4da8e77a28` の AGENTS.md、README、docs/status.md、docs/data-spec.md、pipeline/types.ts と snapshot-types.ts を確認した。正本DBはPostgreSQL、IDはGME-6桁、医療者audienceはprofessionalである。Workのev-PMIDをそのまま投入しない。

`src/claude-adapter.ts` と `scripts/export-inbox.ts` は §6 のInboxDraftを生成するファイル出力専用の受渡しで、DB・schema・owned pipeline・サイトを編集しない。実DBからエクスポートしたPMID→GME mappingを引数に要求し、未解決・重複・DOI不整合なら生成を止める。`data/canonical-mapping.template.json` のGMEは全件nullで、IDを捏造していない。本文の段落・数値ごとにclaimsと出典位置を付け、created_by.kind=aiを保持する。モデルIDは取得できていないためnot_recordedとする。

既存OutcomeViewには片側・無限境界がないため、OPTiMISEは本文とbody.extra.work.original_metricsに保持し、警告を返す。共通outcomesへの変換は合意待ちで行わない。6本の編集記事はMarkdown＋manifestで渡し、段落別の主張・根拠割付を人間が確認するまで自動Inbox変換しない。

収集RawRecordへの直結もまだ行わない。Workの省略したauthors等を空配列/nullの完全レコードとして既存upsertに渡すと、既存書誌を消すおそれがある。取得項目の拡張またはfield-presence-awareな補完の設計を統合側と合意する。


## 統合済みmainと品質改善（2026-11-28）

Claude PR #1はmain `51e7a4a8d04471e88010f54b751ce20a518550fa`へmerge済み。このWorkブランチにmainを取り込み、所有コードを変更せず契約を維持した。研究20・数値32・記事6・根拠段落47をhash付きで照合する`work-quality/1`と監修資料生成コマンド`npm run review:pack`を追加。記事は全6本version2、人間監修なし。原著のCI/適格基準の不一致は保留で残し、数値を推測修正しない。

独立確認はClaudeの未修正コードを対象に47既存テスト・型検査、追加2件の失敗再現まで。提案patch適用後の追加2件・既存47件・型検査はWorkによる自己検証。新規SQL制約のDB試験、非公開プレビューでの実ブラウザ独立監査は未実施。既存GitHub CI run46101089402ではNode22/24、DB20件、Node24のe2e25件と公開build検査成功をログ確認したが、新patchの結果ではない。

`proposals/common-regression.test.ts`は任意実行であり、通常Workテストへ混ぜない。未修正mainでは2件失敗するのが再現条件。Claude担当者が両patchを別ブランチで取り込み、新SQL試験・build・preview/e2eを実施する。監修者IDの指定のみで本人確認を代替しない。RawRecord直結、片側区間、Inbox受け口・実GME対応・通知候補の裁定は引き続き統合側の設計合意が必要。
