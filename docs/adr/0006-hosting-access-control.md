# ADR-0006 配信先：静的ホスティング＋実際に機能するアクセス制限

- 状態：**採用：Netlify に公開版（承認済みのみ・noindex）を Public で配信**（2026-11-29 本人の方針）。未監修を含む試作版は配信しない。サイト保護は未設定（2026-11-29、PR のデプロイプレビューが未認証で閲覧できることを確認）。

## 文脈
本人の指示：「Netlifyの試作環境は実際にアクセス制限できることを確認する。noindexやURLの秘匿だけを非公開とみなさない。」

## 確認した事実（2026-11-28、Netlify公式ドキュメントと料金ページ）
- サイト全体のパスワード保護は Pro 以上。「Password protection isn't available on Credit-based Free and Personal plans.」（docs.netlify.com, Password protection）
- `_headers` による Basic 認証ヘッダも、料金表で Free・Personal は「Not included」、Pro は「Included」。
- Pro は月額 $20（料金ページ記載、クレジット量により上がる）。
- 実機での動作（未認証で 401 になること）は**未検証**。アカウント・サイトを作成していないため。

## 選択肢
1. Netlify Pro（$20/月〜）でサイト保護を有効化。設定が単純。有料契約の承認が必要。
2. Cloudflare Pages ＋ Cloudflare Access（Zero Trust）。少人数なら無料枠の可能性があるが、料金・条件は未確認。新しいアカウント作成の承認が必要。
3. preview は配信せず、ローカル（`npm run dev`）と画面キャプチャで確認する。費用ゼロ。共同確認はしにくい。

## 当面の決定（2026-11-28 更新）
- 本人は Netlify を既に有料契約している。試作版は、新しいサイトで**先にサイト保護（パスワード、対象は本番とプレビューの両方）を有効にしてから**配信する。
- 配信後、未認証のアクセスが 401 で拒否されることを確認してから「アクセス制限あり」とする。
- ~~試作版はDBなしではビルドできないため、当面は手元でビルドした `dist-preview` を手動でアップロードする。~~ 2026-11-29 に下記へ変更。

## 公開用スナップショットの供給（2026-11-29 改定）
初回の本番デプロイが `snapshot not found: data/snapshots/public/snapshot.json` で失敗した。旧設定は、Git 管理外の生成物がある前提で `npm run build` を実行していた。

本人の方針：
- 当面は GitHub・Netlify とも Public。noindex は維持する（2026-12-11 本人の承認で、本番の公開版だけ解除）。
- クリーンな checkout から、DB 接続なしでビルドできること。
- Netlify のビルドのためだけに DB や追加のクラウドサービスを入れない。
- 将来の日次更新でも、人の手作業がいらないこと。

決定：**公開用スナップショットを、公開の成果物としてリポジトリで管理する**（`data/published/public/snapshot.json`）。
- 公開ビルド（`npm run build`）はこのファイルだけを読む。ビルド中にスナップショットを作らないので、ビルド環境に DB も PGlite も要らない。
- 更新は `npm run snapshot:publish`。承認済みだけを選び（`selectForChannel`）、公開ゲートの検査（`verifyPublicSnapshot`）に通らなければ書かない。内容ハッシュが同じなら書き換えない。
- 生成元は `meta.source` に記録する。本番DBができるまでは `fixture`（リポジトリ内の入力を組み込み PostgreSQL に流す。人の承認を含まないので、常に承認済み 0 件）。本番DBができたら `--source db` に切り替える。
- 公開ゲートは3段。① `selectForChannel` が承認済みだけを選ぶ。② `verifyPublicSnapshot` が、書き出す前と、コミット済みのファイルを CI で検査する（チャネル、内部データなし、要約の承認、撤回・裁定待ちなし、未検証の値なし、内容ハッシュの一致で手編集を検出）。③ `verify-public-build` がビルド結果を検査する。
- CI はクリーンな checkout のまま、DB 接続なしで `snapshot:publish --check`（コミット済みが最新か）と `npm run build` を実行する。
- 正本DB由来に切り替えた後も CI は妨げにならない（2026-11-29 検証、`tests/db/published-from-db.test.ts`）。`--check` はコミット済みファイルの `meta.source` を見て、`database` なら公開ゲートの検査だけを行い、fixture とは比べない。`database` 由来のファイルを fixture で上書きしようとすると拒否する（承認済みの内容を消さないため。意図的な切替は `--allow-source-change`）。承認済みの研究を含むスナップショットで、公開ビルドと漏えい検査が通ることも確かめた。

将来の日次更新（承認後に有効化。いまは作らない）：
1. 定期ジョブが `npm run daily`（取込）の後に `npm run snapshot:publish -- --source db` を実行する。
2. 内容が変わったときだけ `data/published/public/snapshot.json` をコミットし、main にプッシュする。
3. Netlify はそのプッシュで自動的に再ビルドする。漏えい検査に通らなければデプロイは失敗し、前の版が残る。
- 差分がコミット履歴に残るので、いつ何が公開されたかを追える。承認済みの書誌と要約だけなので、Public のリポジトリに置いてよい。
- 検討して採らなかった案：ビルド時に DB から作る（Netlify に DB 接続が要る）。ビルド時にリポジトリ内の入力から作る（本番DBの承認を反映できない）。外部ストレージから取得する（追加のサービスが要る）。

## Netlify 上での再現可能なビルド（2026-11-29）
- `netlify.toml` の入口は `npm run netlify:build`（`scripts/netlify-build.ts`）。出力は `netlify-dist/`。
- **DB 接続なし**でビルドできる。公開版はコミット済みの公開用スナップショットを読む（上記）。試作版のスナップショットは、リポジトリ内の入力（`db/migrations`・`data/seed`・`data/work-import`）を組み込み PostgreSQL（PGlite）に流して作る（`pipeline/fixture-snapshot.ts`）。実DB（PostgreSQL 16）で同じ手順を流した結果と、実行時刻以外が一致することを DB 試験で確認している。
- 公開版と試作版はサイトごとの環境変数で分ける。
  - 公開版：`GM_DEPLOY_CHANNEL` なし（既定 public）。承認済みのみ。漏えい検査（`verify-public-build`）に通らなければ失敗。
  - 試作版：`GM_DEPLOY_CHANNEL=preview`。`GM_PREVIEW_ACCESS_PROTECTED=true`（人がサイト保護を有効にした記録）がなければ失敗。`verify-preview-build`（全ページ noindex、試作版の帯、robots 全拒否、サイトマップ空）に通らなければ失敗。
- 試作用の入力に人の承認は含まれない（含まれていたら失敗）。
- CI（Node 22・24）で、DB 接続なしの同じ入口を公開版・試作版の両方について実行する。

### 試作版の配信手順（当面は使わない。保護つきのサイトを別に用意する場合の手順）
1. Netlify の対象サイトで、サイト保護（Password、対象「Production and previews」）を有効にする。
2. 監修前データを含まない**確認用ページ**だけを配信する（手動アップロード）。
3. 未認証のアクセスが拒否される（401 またはパスワード画面）ことを、パスワードを持たない環境から確認する。全ページ・存在しないパス・`/robots.txt` を含む。
4. 確認後に、サイトの環境変数へ `GM_DEPLOY_CHANNEL=preview` と `GM_PREVIEW_ACCESS_PROTECTED=true` を設定し、リポジトリ連携または手動で試作版を配信する。
5. 配信後にもう一度、未認証で拒否されることを確認する。
- リポジトリは Public のため、外部の人が PR を作れる。試作版のサイトでは、フォークからの PR のデプロイプレビューを無効にする（Build & deploy → Deploy Previews）。保護の対象を「Production and previews」にしておく。
- 保護を外す・プランを変える場合は、先に試作版のサイトを停止する（Netlify の「Stop builds」と配信の取り下げ）。

### 以前の決定
- 承認が出るまで3を採る。`netlify.toml` は用意するが、デプロイしない。
- public ビルドは公開承認まで常に noindex・robots 全拒否（ビルド検査で強制）。2026-12-11 に承認：本番（`CONTEXT=production`）の公開版だけ索引を許可し、PR の確認用配信・ブランチ配信・試作版は `scripts/netlify-build.ts` が noindex（meta・robots・`_headers` の X-Robots-Tag）にする。承認後は robots が開いていること、全体の noindex がないことをビルド検査で確かめる。
