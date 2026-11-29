# ADR-0006 配信先：静的ホスティング＋実際に機能するアクセス制限

- 状態：**採用方針：Netlify（本人が契約済み、2026-11-28 確認）。プラン種別とアクセス制限の実機確認は未了**（2026-11-29 時点、サイト `geriatrics-magazine.netlify.app` は作成済み・未配信。未配信のため保護は未確認）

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

## Netlify 上での再現可能なビルド（2026-11-29）
- `netlify.toml` の入口は `npm run netlify:build`（`scripts/netlify-build.ts`）。出力は `netlify-dist/`。
- **DB 接続なし**でビルドできる。スナップショットは、リポジトリ内の入力（`db/migrations`・`data/seed`・`data/work-import`）を組み込み PostgreSQL（PGlite）に流して作る（`pipeline/fixture-snapshot.ts`）。実DB（PostgreSQL 16）で同じ手順を流した結果と、実行時刻以外が一致することを DB 試験で確認している。
- 公開版と試作版はサイトごとの環境変数で分ける。
  - 公開版：`GM_DEPLOY_CHANNEL` なし（既定 public）。承認済みのみ。漏えい検査（`verify-public-build`）に通らなければ失敗。
  - 試作版：`GM_DEPLOY_CHANNEL=preview`。`GM_PREVIEW_ACCESS_PROTECTED=true`（人がサイト保護を有効にした記録）がなければ失敗。`verify-preview-build`（全ページ noindex、試作版の帯、robots 全拒否、サイトマップ空）に通らなければ失敗。
- 入力に人の承認は含まれない（含まれていたら失敗）。そのため Netlify 上の公開版は常に「承認済みなし」になる。本番DBができたら、DB からのスナップショットに切り替える。
- CI（Node 22・24）で、DB 接続なしの同じ入口を公開版・試作版の両方について実行する。

### 試作版の配信手順
1. Netlify の対象サイトで、サイト保護（Password、対象「Production and previews」）を有効にする。
2. 監修前データを含まない**確認用ページ**だけを配信する（手動アップロード）。
3. 未認証のアクセスが拒否される（401 またはパスワード画面）ことを、パスワードを持たない環境から確認する。全ページ・存在しないパス・`/robots.txt` を含む。
4. 確認後に、サイトの環境変数へ `GM_DEPLOY_CHANNEL=preview` と `GM_PREVIEW_ACCESS_PROTECTED=true` を設定し、リポジトリ連携または手動で試作版を配信する。
5. 配信後にもう一度、未認証で拒否されることを確認する。
- リポジトリは Public のため、外部の人が PR を作れる。試作版のサイトでは、フォークからの PR のデプロイプレビューを無効にする（Build & deploy → Deploy Previews）。保護の対象を「Production and previews」にしておく。
- 保護を外す・プランを変える場合は、先に試作版のサイトを停止する（Netlify の「Stop builds」と配信の取り下げ）。

### 以前の決定
- 承認が出るまで3を採る。`netlify.toml` は用意するが、デプロイしない。
- public ビルドは公開承認まで常に noindex・robots 全拒否（ビルド検査で強制）。
