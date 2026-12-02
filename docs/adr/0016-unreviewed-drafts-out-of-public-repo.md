# ADR-0016：未監修の研究・記事の下書きを公開リポジトリから外し、模式データで試験する

- 状態：提案（2026-12-02、PR で本人の確認待ち）
- 関連：ADR-0006（公開・アクセス制限）、ADR-0009（Work の取込）、ADR-0012（基本概念の受け渡しは非公開）、ADR-0015（書誌カード・抄録の内部利用）
- 契機：配信版の監査（2026-12-02、課題台帳 PUB-01／P0）

## 背景

リポジトリは Public である。`data/work-import/` に、人の照合・承認を受けていない実研究20件の AI 下書き（対象・効果量・解釈・限界）、
自己検証の記録、一般向け・医療者向けの記事下書き6本が追跡されていた。公開サイトの承認ゲートと noindex は、GitHub 上のファイルを非公開にしない。
既存の境界検査（`scripts/verify-repo-boundary.ts`）は基本概念の受け渡し（work-reference/1）しか見ておらず、この状態でも違反0件だった。

試験・CI・試作版の画面（e2e）・検索評価がこの実データに依存していたため、単純に消すと検査が止まる。

## 決定

1. **実研究の下書き・自己検証・記事の下書きは公開リポジトリに置かない。** 置き場は Git 管理外の `private-work-import/`（本人の PC）か、非公開の Drive。
   `.gitignore` と境界検査の両方で `private-work-import/` と `data/work-import/` の追跡を拒否する。
2. **境界検査は、置き場の名前ではなく形式で判定する。** `work-clinical/1`・`work-quality/1` の JSON、`article-manifest.json`、記事の下書きの Markdown（6.）は、
   模式データの置き場（`data/specimen/` と `tests/`）以外では違反。模式データの置き場では、実在の PMID（99,000,000 未満）・DOI（試験用の接頭辞 10.5555 以外）を拒否し、
   `data/specimen/` の文書には【模式】の印を求める。
3. **試験・CI・試作版は模式データ（`data/specimen/work-import/`）を使う。** 架空の研究5件・記事3本・自己検証の指摘5件。
   元の試験が確かめていた性質（97.5% 片側の区間、訂正の候補と要約の保留、先に入った書誌の保護、記事の数値照合、指摘の承認停止）を同じ経路で再現する。
   架空の研究に実在の論文の識別子を付けない（実在の論文に架空の結果を結び付けない）。
4. **実在の論文の書誌は公開のまま残す。** 20件の題名・雑誌・識別子・訂正の候補とテーマの割当だけを `data/seed/curated-bibliography-20261128.json` に移し、
   既存の PubMed 書誌21件と同じく `seedAll` で収集経路（manual_import）から入れる。研究の結果・要約・記事は含まない。
5. **取込の既定。** `npm run import:work`（引数なし）は `private-work-import/` を読む。模式データは `-- --specimen` で明示する（CI の試作版ビルド）。
   `npm run setup:local` は `private-work-import/` があるときだけ取り込み、模式データを正本DBに入れない。
   取込の関数は、模式データ（架空の PMID）を試験・開発・試作用の名前の DB（test・dev・ci・preview など）と組み込み DB にしか入れない（`pipeline/specimen.ts`）。
6. **境界検査は記事の置き場に頼らない。** `articles/` 配下の Markdown はどこにあっても、受け渡しの front matter（根拠の研究 `evidence_ids` を持つもの）を持つ Markdown も違反とする
   （中身のない雛形は除く）。`drafts:prepare` の抄録（`abstracts.json`）も追跡を拒否する。模式データでは本文中の `PMID: …`・PMCID・試験登録番号も実在のものとして拒否する。
   模式データの研究は、サイト上で存在しない原典（PubMed・DOI）へリンクしない。

7. **Claude の AI 下書きも同じ扱い（2026-12-02 追補）。** `data/seed/editorial.json` の訳題21件・テーマ解説3本・記事3本（未監修）を外し、
   テーマの分類（名前と並び順）だけを残す。下書きは Git 管理外の `private-work-import/editorial-drafts.json` に置き、
   `npm run setup:local` と `npm run seed` はこのファイルがあるときだけ登録する。境界検査は `topic_pages`・`title_translations` を持つ JSON を拒否する。
   記事が要る DB 試験は、試験用の文言だけの記事を試験の中で作る（`addTestArticles`）。
8. **履歴への対処はリポジトリの非公開化を推す（2026-12-02 追補）。** 履歴の書き換えは、20本のブランチと48件の PR の参照（GitHub 側で書き換えられない）に同じファイルが残り、
   完全には消せない。非公開化なら全ブランチ・全 PR・履歴をまとめて閉じられ、元にも戻せる。開発の環境からはリポジトリの設定を変えられない（GitHub の接続が設定の書き込みを拒否）ため、本人が行う。

## 本人の判断として残すこと（この変更ではしない）

- **履歴。** HEAD から外しても、過去のコミット（例：`80f4350`・`74d9140`）には残る。推奨はリポジトリの非公開化（8.）。本人が GitHub の Settings で行う。
- 既存の非公開の受け渡し（Drive）への写しの作成。

## 結果

- 公開リポジトリの HEAD に未監修の研究・記事の下書きがなくなり、同じ形式のファイルが再び入ると CI の境界検査で止まる。
- 試作版（preview）の研究一覧は、書誌39件と【模式】の研究5件になる（実研究の AI 訳題・要約は出ない）。公開版は変わらない（承認済み0件）。
- 本人の PC の正本DBに既に取り込んだ下書きは消えない。新しい PC・作り直しのときは `private-work-import/` に置いてから `npm run setup:local` する
  （手順は `docs/operations/local-canonical-db.md` §8）。
- `data/seed/editorial.json` の AI 下書きは 7. で外した。
