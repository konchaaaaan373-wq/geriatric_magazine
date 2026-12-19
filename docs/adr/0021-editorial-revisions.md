# ADR-0021 編集初版への改訂（基準値の表）の承認と公開

日付：2026-12-18　状態：採用（最初の改訂 AWGS 2025 の基準値の表は 2026-12-18 に運営者が公開を指示）　関連：ADR-0019、ADR-0020

## 背景

編集初版100本（ADR-0019）は、運営者が承認した ZIP のファイルをそのまま `data/published/editorial/*.json` に置き、`release.json` のハッシュで照合している。
基準のページ（最初は `/reference/sarcopenia/awgs-2025/`）には基準値の表がなく、臨床家がカットオフ値を引けない。原典で確かめた値を足したいが、初版のファイルを書き換えるとハッシュが合わなくなり、承認された版との対応が崩れる。
また、AWGS 2025 の計算ツールは、基準値を構造化したデータから計算の決まりを作りたい（ADR-0020 の「ツールの中に閾値を持たない」）。

## 決定

1. **初版のファイルは変えない**。改訂は別のファイル `data/published/editorial/revisions/<slug>.json` に置く。形は `{ slug, thresholds: { title, groups, lines } }`。
   - `groups` の1つは `{ id, label, condition, unit, comparator, method, adjustment, rows: [{ age, male, female }], citations }`。値は原典の表記のままの文字列（数に直さない）。
   - `comparator` は `'lt'`（未満）か `null`。原典が向きを示さず「カットオフ値」とだけ書く値は `null` とし、画面にも「未満」「以下」を足さない。
   - 出典は、初版の出典の一覧（`sources.json`）にある `source_id` だけ。未知のキー、行のないまとまり、出典のない行は読み込みで誤りにする（`pipeline/editorial-revision.ts`）。
2. **承認の記録**は `data/published/editorial/revisions.json`（schema `owner-editorial-revision/1`）。1件は `{ slug, sha256, base_sha256, approved_on }`。
   - `sha256`：内容ファイルの文字列そのもののハッシュ。1文字でも変えれば承認は合わない。
   - `base_sha256`：改訂のもとになった初版の記事（`release.json` で照合した記事のオブジェクト）の指紋（`revisionBase`）。初版が差し替わると合わなくなり、その改訂は公開版から外れる（承認を取り直す）。
   - ファイルがない、または `revisions` が空なら、改訂は1件も読まない。
3. **読み込み**：承認の記録があるのに内容ファイルがない・ハッシュが違う・形が違う・ページがないときは、ビルドを止める。初版の指紋だけが違うときは、読まずに警告を出す。承認された改訂のページは「基準値」の節（`id="thresholds"`、`data-revision="<sha256>"`）を出し、状態の行に「YYYY-MM-DD 改訂」を添える。
4. **確認用のビルド**：`npm run build:revision-preview`（`EDITORIAL_REVISION_PREVIEW=true`、出力は Git 管理外の `dist-revision-preview`）は、Git 管理外の `private-reference/editorial-revisions/` にある承認前の内容も読み、状態の行に「公開前の確認用」と出す。そのページは検索エンジンに載せない指定を付ける。配信には使わない。
5. **漏えい検査**（`scripts/verify-public-build.ts`）：
   - `unapproved-editorial-revision`：公開版の `data-revision` が、いまの初版に対して有効な承認の記録の `sha256` と一致しない。
   - `editorial-revision-missing`：有効な承認の記録があるのに、そのページに基準値の節がない。
   - `editorial-revision-preview`：編集初版のページに「公開前の確認用」が出ている。
6. **承認するのは運営者だけ**。AI は承認の記録を作らない。運営者が原典と照らして公開を承認したときに、その日付で記録を書く。医学監修の記録とは別で、ページの「編集初版（医学監修前）」の表示は変えない。

## 承認と取り下げの手順

- 承認：運営者が確かめた内容ファイルを、1バイトも変えずに `data/published/editorial/revisions/<slug>.json` に置く。`sha256sum` の値を `sha256` に、`revisionBase`（初版の記事の指紋）を `base_sha256` に、承認の日付を `approved_on` に書き、`npm run build` の漏えい検査が通ることを確かめて PR にする。
- 内容を直す：内容ファイルを直すとハッシュが変わり、ビルドが止まる。運営者の承認を取り直し、記録の `sha256` と日付を書き換える。
- 取り下げ：記録から該当の行を消す（内容ファイルも消してよい）。改訂の節と「改訂」の表示は公開版から外れる。

## 検討して採らなかったもの

- 初版の JSON に表を書き足す：`release.json` のハッシュが合わなくなり、承認された ZIP との対応が崩れる。
- 表を本文の文章として足す：計算ツールが値を読めない。
- 承認の記録に初版の指紋を持たない：初版が差し替わっても古い表が残り、本文と表が食い違う。

## 残り

- 承認された改訂はまだない（2026-12-18 時点）。AWGS 2025 の値は非公開の置き場にあり、運営者の確認待ち。
- AWGS 2025 の計算ツールが、この構造化データから計算の決まりを作る（ADR-0020 の続き）。
- 検索の索引・サイトマップには、改訂の有無を載せていない（URL は変わらない）。

## 公開の指示の記録

- 2026-12-18：運営者が、AWGS 2025 の解説ページ（`/reference/sarcopenia/awgs-2025/`）に基準値の表を公開するよう指示した。対象は `data/published/editorial/revisions/sarcopenia-awgs-2025.json`（ハッシュは `revisions.json` に記録）。数値は出典 JASSO（学会の公式解説）の1ページの原文で確かめた。原著（Nature Aging）本文の表との突き合わせは未了。医学監修は未了で、ページの表示は「編集初版（医学監修前）」のまま。
- 2026-12-19：運営者が訂正版の公開を指示した。原著（出典 AWGS25）の本文 Table 2 と突き合わせ、BIA・身長の二乗で補正した50〜64歳男性の値を原著の値に改めた（学会の公式解説の値と原著の値が違っていた）。筋量の基準値がすべて「未満」であること、補正の計算式（四肢骨格筋量を身長の二乗またはBMIで割る）も原著で確かめて追記した。ページに訂正の注記を載せる。初版の出典一覧では原著の確認範囲が「抄録」のまま表示される（未対応）。
