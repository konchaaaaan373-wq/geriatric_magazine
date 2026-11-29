# ADR-0010 人の原文照合と、訂正・撤回通知の裁定を DB で記録・強制する

- 状態：提案（2026-11-29、本人の確認待ち）
- 関連：ADR-0002（DB）、ADR-0005（AI の境界）、ADR-0008（同一性と版）、移行 `20261129000100_verification_and_adjudication.sql`

## 背景
実研究20件の構造化項目・結果は AI 下書き（未照合）として取り込まれている。公開版に載るのは人が照合した値だけだが、
これまで照合（`verified_by` / `verified_at`）と通知の裁定（`integrity_events.status`）を記録する手段は SQL の直接操作しかなかった。
DB 側にも次の穴があった。

- 照合済みの値を後から書き換えても、照合記録が残ったまま公開版に出る。
- 照合済みなのに `data_status='not_verified'` のまま、原文中の位置（locator）がないまま照合済みにできる。
- 訂正・撤回の通知を `dismissed` / `resolved` にするのに、誰が・なぜを記録しなくてよい（裁定者なしで公開ゲートが開く）。
- 通知の種類（`kind`）を `source_version_change` に書き換えると、公開を止める種類から外れる。

## 決定
ゲートを強める方向だけの移行を追加し、人の作業は CLI（`npm run verify` / `npm run integrity`）で行う。画面は今後。

### 照合（study_fields / outcomes）
- 照合は有効な人のレビュアーだけ（トリガ `require_active_reviewer`。reviewers は CHECK で人のみ）。
- 照合済みの値は `not_verified` の状態を持たない。照合の結果は `reported` / `not_reported` / `not_applicable` / `not_accessible`。
- 原文に記載がある事実（`statement_kind='fact'`）と結果を照合済みにするには、空でない locator が必要。
- 照合した内容（値・状態・種類・locator、結果では数値・信頼区間・名前など）が、照合記録を変えずに書き換えられたら、
  トリガが照合を消して `not_verified` に戻し、`audit_events` に `verification_invalidated` を残す
  （承認が版のハッシュで失効するのと同じ考え方）。照合し直す更新（新しい `verified_at`）は失効させない。
- 値を訂正して照合した場合は `extracted_by_kind='human'` とし、`ai_run_id` と `derived_from` を外す。
  現在の値を確かめただけなら由来を残す。Work の再取込は、照合済みと人が入力・訂正した値を上書きしない（結果も項目と同じ条件にした）。
- 人が原文から追加した結果は未照合で入り、別の操作で照合する。

### 通知の裁定（integrity_events）
- `candidate → confirmed → resolved`、`candidate / confirmed → dismissed`、`dismissed / resolved → candidate（やり直し）`。
- `dismissed` / `resolved` には、有効な人のレビュアー・日時・空でない理由（`adjudicated_by` / `adjudicated_at` / `adjudication_note`）が必要。
  未裁定の行には裁定記録を残さない。`confirmed_by` / `confirmed_at` は対で記録する。
- 通知の対象研究・種類・識別子・検出元・検出日時は変更できない。別の通知は新しい行にする。
- 訂正・撤回・懸念表明を `resolve` するとき、通知の記録より前に照合された値が残っていれば止める。
  照合し直すか、変更がないことを確かめて `--keep-verifications` を付ける（残した項目は監査記録に入る）。
- 裁定しても編集資産は自動では再公開しない（既存の 0002/0003 のまま。保留より後の人の再承認が必要）。
  やり直し（`reopen`）で候補に戻ると、依存資産は再び保留され、それまでの承認は無効になる。
- 撤回は `resolved` でも撤回のまま（`retracted_evidence`）で、公開版に入らない。

## 採らなかった案
- 照合・裁定の履歴専用の表：当面は `audit_events`（誰が・何を・理由・訂正前後の数値）で足りる。画面を作るときに再検討する。
- 照合済みの値の書き換えをエラーにする：取込や移行の更新を止めてしまう。失効させる方が安全側で、承認の扱いとも揃う。
- 入力者と照合者を別の人に強制する（二重チェック）：現在は照合者が一人。監修体制が決まってから決める（`docs/status.md` の未実装）。

## 影響
- 既存のテストのうち、直接の SQL で `data_status` を変えずに照合していた箇所・裁定者なしで解決していた箇所は、新しい規則に合わせて書き換えた。
- 移行時点で `dismissed` / `resolved` の行があると、裁定記録がないため移行が失敗する。本番DBはまだなく、試作の DB では該当なし。
- 承認者の本人確認はまだない（CLI でレビュアーIDを指定するだけ）。本番前の要件として残る。
