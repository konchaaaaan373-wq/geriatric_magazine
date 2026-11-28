# ADR-0006 配信先：静的ホスティング＋実際に機能するアクセス制限

- 状態：**提案（本人の判断待ち）**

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

## 当面の決定
- 承認が出るまで3を採る。`netlify.toml` は用意するが、デプロイしない。
- public ビルドは公開承認まで常に noindex・robots 全拒否（ビルド検査で強制）。
