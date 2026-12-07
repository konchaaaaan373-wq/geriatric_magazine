# ADR-0018：note への受け渡しは、公開済みのページからの Markdown の候補と台帳だけにする

- 状態：提案（2026-12-07、PR で本人の確認待ち）
- 関連：ADR-0006（公開・アクセス制限）、ADR-0013（Reference の恒久URL）、ADR-0016（未監修の下書きを公開リポジトリに置かない）、ADR-0017（月号）
- 契機：作業指示 GERIATRICS-TASK-CLAUDE-20261207 の優先4、バックログ M03

## 背景

note を読者への入口として使いたい。ただし、原典・版・訂正の履歴の正本はこのサイトに置き、note の記事がサイトとずれたときに直す先を追えるようにしたい。
専用の API や自動投稿は作らない。未公開の内容は公開しない。原著の権利をこのサイトの利用条件で上書きしない。

## 決定

1. **下書きは公開用スナップショットからだけ作る**（`npm run note -- draft <kind>:<id>`、`scripts/note.ts`・`pipeline/note.ts`）。
   人の承認を経た公開中の版だけが対象で、DB・試作版・未承認の下書きは読まない。公開していないページ、撤回された研究、承認済みの要約がない研究（書誌カードだけ）は拒み、何も書き出さない。
2. **書き出し先は Git 管理外**（既定 `private-note-drafts/`）。投稿前の文章は公開リポジトリに入れない。境界検査（`verify-repo-boundary`）はこのフォルダと、下書きの管理用の情報（`note-draft/1`）の追跡を違反にする。
3. **下書きの中身。** Markdown の本文（見出し・段落・箇条）に、元にしたページの題・版・サイトでの更新日・恒久URL、出典（原著の書誌と DOI／PMID へのリンク）、
   権利の表示（原著の本文・図表・基準の権利は権利者にあり、このサイトの利用条件は原著に及ばない）、医学的助言でない旨を付ける。
   利用条件の名前（CC BY 4.0 は公開データについての決定）を note の本文に付けない。対象の範囲は本人の判断で、ここでは原著を上書きしないことだけを示す。
   **基本概念・基準のページは本文を転載しない**（基準表・図は原典の権利。サイトへの案内と原典の一覧だけ）。
   隣に管理用の情報（`.meta.json`：資産の ID・版・サイトの URL・更新日・出典・台帳に写す行）を書く。
4. **台帳**（`data/note/ledger.json`、`note-ledger/1`）に、note の ID・資産の種類と ID・元にした版・サイトの恒久URL・出典・状態（draft／posted／withdrawn）・note の URL・下書き日・投稿日・note 側の更新日・訂正の記録を持つ。
   本文は持たない。投稿は人が note の編集画面で行い、台帳の行を posted にして PR で記録する。
5. **訂正の対象を追う**（`npm run note -- status`）。台帳と公開用スナップショットを突き合わせ、サイトの改訂（版が新しい）・URL の変更・出典の変更・研究の撤回・公開の取り下げがあった行に、note 側で必要な対応を出す。
   CI の単体試験は台帳の形と、公開していないページの下書き・投稿の行（取り下げの記録がないもの）を不合格にする。改訂は誤りではなく対応として扱う。
6. **既存の機能につなぐ。** 承認の判定は公開用スナップショット（公開ゲート）、版と更新日は公開の履歴（`revisions`）、URL は Reference の目録（`pathForSlug`）と研究・記事の恒久URL、撤回は研究の記録をそのまま使う。新しい DB・API・定期ジョブは作らない。

## 影響

- 新しいファイル：`pipeline/note.ts`、`scripts/note.ts`（`npm run note`）、`data/note/ledger.json`（行なし）、`tests/unit/note.test.ts`。
- 共通の変更：`.gitignore`（`private-note-drafts/`）、`scripts/verify-repo-boundary.ts`（note の下書きの追跡を違反に）。
- 公開済みのページが0件のあいだ、下書きは作れない（すべて拒否される）。これは意図どおり。

## 手順（本人）

1. サイトで公開した後に `npm run note -- draft article:<資産ID>`（研究は `evidence:<GME-…>`、基本概念は `concept:<資産ID>`）
2. `private-note-drafts/` の `.md` を確かめ、note に手で貼る。`.meta.json` の `ledger_entry` を台帳に写し、`status: posted`・`note_url`・`posted_at` を記録して PR
3. ときどき（サイトの改訂・訂正の後は必ず）`npm run note -- status`。対応が出た行は note を直し、台帳の `version_no`・`updated_at`・`corrections` を更新する。取り下げたら `withdrawn`
