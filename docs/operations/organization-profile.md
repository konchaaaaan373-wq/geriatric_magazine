# 運営・編集・医学監修・訂正窓口の公開情報（data/site/organization.json）

2026-12-01 の本人の決定：将来の事業化に対応できる形を整え、実在の氏名・連絡先は本人が決めるまで入れない。

## どこに出るか
| 項目（JSON） | 表示 | 構造化データ |
|---|---|---|
| `operator.name` `operator.kind` `operator.url` | `/about/` の「運営者」 | 決まれば発行者（publisher）の名前と URL。未定のあいだはサイト名 |
| `editor_in_chief.display_name` `credentials` | 「編集責任者」 | — |
| `medical_review.structure` | 「医学監修の体制」（例：監修の手順、監修者の分野） | — |
| `conflicts_of_interest.policy` `funding` `advertising` | 「利益相反の方針」「資金」「広告」 | — |
| `corrections.contact` `form_url` `response_target_days` | 「誤りのご指摘の窓口」「対応の目安」、訂正の方針の最後の行 | — |
| `privacy_policy_url` `terms_url` | 各ページへのリンク | — |

未定（`null`）の項目は「未定（決まり次第、このページに掲載します）」と表示する。URL は `https://` だけ。監修者個人の氏名は、このファイルではなく、正本DBで公開表示に同意した人（`public_credit_allowed`）だけが各ページの監修欄に出る。

## 2026-12-02 の本人の決定
- 運営者：「老年医学マガジン編集部」だけを表示する（個人名・住所は出さない）。事業化したら法人名に差し替える。
- 誤りのご指摘：サイト内のフォーム `/corrections/`（`src/pages/corrections/`）。Netlify のフォーム機能で受け、編集部が Netlify の管理画面とメール通知で読む。
  受け付けるには、Netlify の Site configuration → Forms で「Enable form detection」を有効にし、Form notifications で通知先のメールを追加する（本人の操作）。
  無料枠は月100件。送信内容は Netlify に保存される旨と、患者さんを特定できる情報を書かないことをフォームに明記している。
- 利益相反・資金・広告：未定のまま。

## 決まったときの手順
1. `data/site/organization.json` の該当項目を書き、`decided_at` に日付を入れる。
2. ブランチを作って PR を出す（main へ直接 push しない）。CI（公開ビルドと漏えい検査）の合格後にマージ。
3. `npm run doctor` で未定の項目の数を確かめられる。

誤りのご指摘の窓口（`corrections`）は、書誌カードなどを最初に公開する前に決めるのが望ましい（ADR-0015 は誤りの発見を訂正の受付に頼るため）。
