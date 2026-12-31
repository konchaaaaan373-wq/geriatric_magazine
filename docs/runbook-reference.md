# 基本概念・診断基準を公開するまでの手順（本人の PC の正本DBで行う）

2026-12-01 の本人の方針（当面は本人ひとりが照合・監修・公開を担い、正本DBは本人の PC の PostgreSQL）に合わせた、Reference（ADR-0012・0013）の公開手順。各操作の詳しい画面は [review-workbench.md](review-workbench.md)、受け渡しの形式は [data-spec.md](data-spec.md) §7.1。

**公開の範囲**：2026-12-11 の本人の承認で、本番の公開版は検索エンジン・AI クローラーに索引を許可している（`netlify.toml` の `[context.production.environment]` で `ALLOW_INDEXING=true`）。公開したページは検索結果に載る。

## 0. 一度だけの準備
正本DBの用意と自分の登録は、研究・記事と共通の手順 [operations/local-canonical-db.md](operations/local-canonical-db.md) の §1〜4 で行う（`npm ci` → `cp .env.example .env` → `npm run setup:local` → `review -- add-reviewer`（全役割）→ `review -- set-passphrase`）。`npm run …` のコマンドは `.env` を自動で読む（すでに設定されている環境変数が優先）。
- 準備ができたかは `npm run doctor` で確かめる（読み取り専用。Node・.env・PostgreSQL への接続・移行・監修者の登録と役割・パスフレーズ・抄録の利用許可・取り込んだ研究と基本概念を点検し、足りないものを準備の順に示す）。困ったときもまずこれを実行する。
- 名前を公開表示してよい場合だけ、後で `public_credit_allowed` を有効にする（既定は無効。無効のあいだ、ページには監修者名を出さない）。専用の CLI はまだないため、正本DBで `UPDATE reviewers SET public_credit_allowed = true WHERE reviewer_id = '<自分のID>';` を実行する。

## 1. 下書きを取り込む（非公開ファイル）
1. 非公開 Drive の `Reference_Concepts_20261130` から `Reference_Cluster_Bundle_20261130.json` を、リポジトリの `private-reference/`（Git 管理外）に置く。
2. 取り込む：
```sh
npm run import:reference -- private-reference/Reference_Cluster_Bundle_20261130.json
```
- サルコペニア11ページのうち9・フレイル8ページが AI の下書き（第1版）として入る。受け渡しの未確認事項（境界の欠けなど）は未確認事項として起票される。
- 同じファイルを取り込み直しても版は増えない。人が直した版は上書きしない。

### 既にあるページを更新する受け渡しのとき（例：L1-001「フレイルとは」）
原典は全ページで共有され、取込は人の版を飛ばす判定より**先に**原典を更新する。原典の識別子・版・確認範囲（scope）が変わると、DB はその原典を引用するすべてのページを保留（要再確認）にし、人の利用判断を「判断待ち」に戻し、照合を失効させる（公開中のページも公開版から外れる）。取り込む前に、読み取り専用の確認を行う：
```sh
npm run import:reference -- private-reference/<受け渡し>.json --check
```
- 何も書かない（読み取り専用のトランザクション）。出力は ID・列名・件数だけで、本文は出さない。
- `sources[]`：原典ごとの `status`（new / unchanged / update）、変わる列 `changed`、同一性の変更 `identity_change`、戻される利用判断 `rights_reset`、保留になるページ `holds`、失効する照合の件数 `expiring_checks`。
- `pages[]`：`action`（create / new_version / unchanged / skip_human）と、**現在のDBの現行版との差分** `diff_vs_current`（受け渡しに付いている旧稿との差分とは別）。`skip_human` のときは取り込んでも候補はDBに入らない（人の版はそのまま、原典の更新だけが起きる）。
- `errors`：PMID・DOI が既存の研究と食い違うなど、取込が拒否される理由。1件でもあれば終了コードは 1。
- `holds` に他のページ、`rights_reset` が true、`skip_human` のどれかがあれば、取り込む前に扱いを決める（受け渡し側に原典の修正の分離を頼む、人の版に手で反映する、など）。

## 2. 作業台で照合する
```sh
npm run review:serve -- --reviewer <自分のID>     # http://127.0.0.1:4330/（手元専用）
```
一覧の「基本概念」は優先度の順に並ぶ。**優先度1から**、1ページずつ次を行う。
1. 項目（定義・段落・年表・基準）を原典の位置で確かめ、「照合済み」にする。違えば直す（人の新しい版）。確かめられない境界は空欄のまま「原典を確認できない」にする。
2. 「原典と利用判断」で、引用する原典ごとに利用条件を確かめ、「独自の要約とリンクとして使ってよい」を根拠とともに記録する。
3. 基準ページは「基準の網羅」で、その版の構成要素をすべて掲載しているかを記録する（比較表の「追加・削除」の前提）。
4. 重大な未確認事項を解決する。
5. 「監修に提出する」→ チェックリストを確認して「この版を承認する」。

承認できないとき（未照合・利用判断待ち・重大な未確認事項）は、画面に理由と件数が出る。DB でも拒否される。

**順番の注意**：比較ページ（例：AWGS 2025・2019・2014の比較）の表は、公開中の基準ページの値から作る。比較する版の基準ページを先に承認・公開する。

## 3. 公開する
承認した版を作業台で開き、「公開」の「第N版を公開する」を押す（公開先の URL を確かめてチェックを入れる）。端末で行うなら `npm run review -- publish <asset_id> <自分のID>`（例 concept-sarcopenia-awgs-2025。パスフレーズを求められる）。どちらも公開の記録だけで、公開版のサイトにはまだ出ない。続けて、作業台の上部の「公開版のデータを更新」（`/publish`）で「承認済みデータから公開用 PR を作る」を押す（公開担当の役割）。前提の確認（未コミットの変更がない・main が最新）→ 下の `snapshot:publish` と `build`（漏えい検査）→ `publish/<日時>` ブランチへのコミットと push → PR の作成（`gh` があれば自動、なければ GitHub の比較ページへのリンク）までを行い、main に戻る。端末なら `npm run publish:pr` で同じことができる。main へは push しない（本人の決定・AGENTS.md）。PR の CI が合格したら本人がマージする。手順を分けて行うなら：
```sh
npm run snapshot:publish -- --source db             # 公開用スナップショットを正本DBから作り直す（承認済みだけを選び、公開ゲートを検査）
npm run build                                       # 公開ビルドと漏えい検査（未承認のページ・図・リンクが混ざれば失敗）
git switch -c publish/<日付>                       # main へ直接 push しない（AGENTS.md）。公開用のブランチを作る
git add data/published/public/snapshot.json && git commit -m "公開：<ページ名>"
git push -u origin HEAD                            # GitHub で PR を作り、CI（公開ビルドと漏えい検査）の合格後にマージ → Netlify が再ビルドする
```
- `snapshot:publish -- --source db` は、生成元を「正本DB」として記録する。以後、リポジトリ内の入力（fixture）で上書きされない。
- 公開ページの URL は目録で決まる（例 `/reference/sarcopenia/awgs-2025/`）。基準表の図は `/figures/sarcopenia-awgs-2025-criteria.svg`。

## 4. 公開した後
- 原典リンクが切れていないかは `npm run links:check -- --db` で確かめる（読み取り専用。HEAD だけを送り本文は取得しない。到達できないリンクと、HEAD を受け付けず確かめられなかったリンク〔ブラウザで開いて確かめる〕を一覧にする。公開の前に一度、その後は月に一度が目安）。
- 直すときは作業台で新しい版を作る（公開中の版は、新しい版が承認・公開されるまでそのまま）。
- 原典の版・確認範囲が変わる、利用判断を取り消す、公開中の項目を「原典と不一致」にする、のいずれでも DB が保留にし、次の `snapshot:publish` で公開から外れる。
- 緊急に止める：作業台の「公開」→「緊急に公開を止める」（理由が必須）、または `npm run review -- emergency-unpublish <asset_id> <自分のID> <理由>` → `snapshot:publish -- --source db` → ビルド・push。止めた後に公開し直すには、新たに承認が要る。
