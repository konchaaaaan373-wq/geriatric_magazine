# 正本DBを自分の PC に置いて公開する手順（ADR-0015）

承認の記録を残す正本DBを、自分の PC の PostgreSQL に置きます。監修作業台で照合・承認し、承認済みだけの公開用スナップショットをコミットすると、Netlify が公開版を作ります。
費用はかかりません。外部への接続（PubMed の定期取得など）と定期実行は、この手順では有効にしません（ADR-0007）。
基本概念・診断基準（Reference）の照合と公開の詳しい手順は [runbook-reference.md](../runbook-reference.md) にあります（準備はこの手順と共通）。

```
自分の PC：正本DB（PostgreSQL）→ 監修作業台（http://127.0.0.1:4330/）で照合・承認・公開
        → npm run snapshot:publish -- --source db（承認済みだけの公開用スナップショットを作り、検査する）
        → git commit・push → Netlify が data/published/public/snapshot.json からビルド（漏えい検査つき）
```

## 1. 用意するもの（最初の1回）
- Node.js 22.23.4 以上、Git、このリポジトリの clone
- PostgreSQL 16
  - macOS（Homebrew）：`brew install postgresql@16`、`brew services start postgresql@16`
  - Windows：PostgreSQL の公式インストーラ（EDB）で 16 を入れ、インストール時に postgres ユーザーのパスワードを決める
- PC のディスク暗号化（macOS は FileVault、Windows は BitLocker）。正本DBには監修の記録と、許可した範囲の抄録が入ります

## 2. 設定（最初の1回）
リポジトリの直下で：

```sh
npm ci
cp .env.example .env
```

`.env` の `DATABASE_URL` を自分の PostgreSQL に合わせます（`.env` は Git に入りません）。DB 名に `test`・`restore`・`drill` を含めないでください（試験と復元訓練が作り直す名前です）。

```
DATABASE_URL=postgres://<macOSのユーザー名>@127.0.0.1:5432/gm_canonical        # Homebrew：パスワードなし、postgres ユーザーはない
DATABASE_URL=postgres://postgres:<パスワード>@127.0.0.1:5432/gm_canonical        # Windows の公式インストーラ
```
どちらか一方だけを書きます。ポートは多くの場合 5432 です（`.env.example` の 5433 は開発用の例）。macOS のユーザー名は端末で `whoami` と打つと分かります。`npm run doctor` で接続を確かめられます。

`npm run …` のコマンドは `.env` を自動で読みます。

## 3. 正本DBを用意する（何度実行してもよい）
```sh
npm run setup:local
```
DB がなければ作り、移行・種データ（書誌）・書誌カードの作成を行い、次にすることを表示します。研究の要約・記事の下書きは、Git 管理外の `private-work-import/` に置いてあるときだけ取り込みます（§8。試験用の模式データは正本DBに入れません）。

## 4. 自分を登録する（最初の1回）
当面は自分ひとりが全役割を持ちます（2026-12-01 の決定。体制が増えたら役割を分けられます。ADR-0014）。ID は英数字の短い名前にします（例：`owner`）。氏名はリポジトリに入りません。

```sh
npm run review -- add-reviewer owner "表示名" verifier,medical_reviewer,rights_reviewer,publisher,adjudicator
npm run review -- set-passphrase owner        # 12文字以上。入力は表示されません。5回続けて間違えると15分ロック
```

PubMed の抄録の利用を、決定どおりに記録します（内部DBにだけ保存し、AI の下書きに使う。公開しない）。パスフレーズを聞かれます。

```sh
npm run review -- permit-source DB-PUBMED abstract owner "抄録は内部DBにだけ保存し、AIの下書きに使う。公開しない（2026-12-01 本人の決定）" acquire=conditional store=conditional ai_process=conditional publish=denied evidence_url=https://www.ncbi.nlm.nih.gov/home/about/policies/
```

## 5. 監修する
```sh
npm run review:serve -- --reviewer owner      # パスフレーズを入力し、http://127.0.0.1:4330/ を開く
```
- **書誌カード**（`/cards`）：PubMed・DOI を開いて書誌を照合し、合っているものを選んで承認 → 承認済みから選んで公開。研究を先に出す近道です（`docs/review-workbench.md`）。
- **要約・記事**：一覧から開き、数値を原著で照合 → 未確認事項を解決 → 提出 → チェックリストを確認して承認 → 公開（`npm run review -- publish <asset_id> owner`、またはまとめて `npm run review -- publish-approved owner`）。

作業台はこの PC の中だけで動き、インターネットには出ません。
公開の前に `npm run doctor -- --asset <asset_id>` で、作業台が起動しているか・公開用 PR の前提・承認済みで公開待ちの内容・ページごとの状態を確かめられます（`docs/review-workbench.md` の「公開の前の点検」）。

## 5.1 重要な研究を追加する
候補を探すときは、テーマの検索式で PubMed の新しいガイドライン・系統的レビュー・メタ解析・ランダム化比較試験を一覧にします（PMID と書誌だけで、抄録は取りません。正本DBにある研究は除きます。DB は書き換えません）。

```sh
npm run find:pmid -- --topic frailty --topic cga --days 90 --limit 20 --live
```
順位は研究デザインと新しさだけで、重要性の判断ではありません。読む・載せる研究を選び、次の `add:pmid` で取り込みます。

読みたい・載せたい研究の PMID がわかっていれば、その場で追加できます（定期実行ではありません）。抄録の取得許可（4.）の記録が必要です。

```sh
npm run add:pmid -- --topic frailty --live 35521829 39964054   # テーマは cga / frailty / polypharmacy など（複数可）
```
書誌を取り込み、書誌カードを確認待ちに置きます（抄録は保存しません）。要約の下書きは別に作ります（8.）。

## 5.2 次に書く記事を選ぶ
```sh
npm run candidates            # テーマごとに、まだ記事に使われていない研究（要約の承認・数値の照合が進んだ順、新しい順）
```

## 6. サイトに出す
```sh
npm run snapshot:publish -- --source db       # 承認済みだけの公開用スナップショットを作り、検査する。中身が同じなら changed=false
git add data/published/public/snapshot.json
git commit -m "公開：書誌カード 12件"
git push                                      # main に入ると Netlify が公開版をビルドする（漏えい検査に通らなければ配信されない）
```
公開用スナップショットには、人が承認したものだけが入ります。未承認・AI の下書き・抄録は入りません（`scripts/verify-public-build.ts` と `pipeline/published-snapshot.ts` が検査します）。

## 7. バックアップ（作業のあとに毎回）
正本DBはこの PC にしかありません。

```sh
npm run backup                                # backups/ に保存（Git 管理外）
```
- `backups/` の写しを、PC の外（暗号化した外部ディスクなど）にも置きます。
- 月に1回、復元できるか確かめます（名前に drill を含む別の DB に復元して中身を比べます。元の DB は変えません）：
  ```sh
  npm run backup:drill -- --target postgres://<ユーザー>@127.0.0.1:5432/gm_restore_drill
  ```

### 7.1 本当に復元するとき（PC の故障・DB の破損）
元の DB を上書きせず、新しい DB に復元してから `.env` を切り替えます。
1. 新しい PC なら 1.〜2. を済ませる（`npm run setup:local` はまだ実行しない）。
2. 空の DB を作る：`createdb gm_canonical_restored`（Homebrew。Windows は pgAdmin などで作成）
3. 復元する（バックアップのファイルを指定）：
   ```sh
   DATABASE_URL=postgres://<ユーザー>@127.0.0.1:5432/gm_canonical_restored npx tsx pipeline/cli.ts restore backups/gm-….dump
   ```
   表示された件数（研究・記事・承認など）が、バックアップ時の件数と合うかを見る。
4. `.env` の `DATABASE_URL` を `gm_canonical_restored` に書き換える。
5. `npm run doctor` で点検し、`npm run snapshot:publish -- --source db` を実行して `changed=false`（公開中の内容と同じ）になることを確かめる。違えば、公開する前に開発の担当に知らせる。

## 8. AI の下書きを受け取る
新しい研究の下書きを作るときは、`npm run drafts:prepare -- <非公開フォルダ> --live` で抄録と書誌を集め、[drafting-brief.md](drafting-brief.md) の規則で下書きします。
要約・項目・結果の AI 下書きは、非公開の Google Drive で受け渡します（公開リポジトリに入れない。ADR-0016）。リポジトリの外のフォルダか、Git 管理外の `private-work-import/` に置いて取り込みます。
`private-work-import/` に置いた下書きは、引数なしの `npm run import:work` と `npm run setup:local` が読みます（ないときは取り込みを飛ばします。試験用の模式データは正本DBに入れません）。

以前リポジトリにあった Work の研究20件・記事6本（2026-12-02 に公開リポジトリから外した）を新しい PC で使うときは、履歴から `private-work-import/` に取り出せます。履歴を書き換える（公開リポジトリから消す）場合は、**その前に**このフォルダを非公開の Drive に写しておいてください。書き換えた後はこのコマンドが使えません。

```sh
mkdir -p private-work-import && git archive 80f4350 data/work-import | tar -x --strip-components=2 -C private-work-import
```
訳題・テーマ解説・記事の AI 下書き（以前の `data/seed/editorial.json`）も同じフォルダに取り出します。`npm run setup:local` と `npm run seed` は、このファイルがあるときだけ登録します。

```sh
git show 74d9140:data/seed/editorial.json > private-work-import/editorial-drafts.json
```

```sh
npm run import:work -- ~/private/work-import-YYYYMMDD/ --check
```
まず `--check` で、DB に何も書かずに取込の結果を確かめます（研究ごとの追加・更新・人の照合済みで飛ばす件数、取込元から消えた未照合の結果＝削除候補、要約・記事の版の扱い、AI 実行の入力の種類）。削除候補があるときは、名前を確かめて残す（`--keep-stale`）か消す（`--remove-stale`）かを付けないと取り込みません。

```sh
npm run import:work -- ~/private/work-import-YYYYMMDD/
```
取り込んだ下書きは「下書き（未監修）」として作業台に並びます。公開には人の照合と承認が必要です。同じフォルダをもう一度取り込んでも変わりません（`--check` がすべて「変更なし」になります）。

## 9. 困ったとき
- **PostgreSQL に接続できない**：PostgreSQL が起動しているか（macOS：`brew services list`）、`.env` のユーザー・パスワード・ポートを確かめる。
- **`migration … was modified after being applied`**：適用済みの移行ファイルが書き換えられています。自分で直さず、開発の担当に知らせてください。
- **パスフレーズでロックされた**：15分待つか、`npm run review -- set-passphrase owner` で設定し直す。
- **公開用スナップショットの検査に通らない**：表示された規則名（例：`snapshot-unapproved-evidence`）を開発の担当に知らせてください。配信はされません。
