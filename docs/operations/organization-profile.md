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
| `corrections.form_status` | `preparing`（準備中）のあいだは `/corrections/` にフォームを出さず「準備中」と表示し、窓口の欄は「受付フォーム（準備中）」。`accepting` でフォームを出す。未記入は準備中として扱う | — |
| `privacy_policy_url` `terms_url` | 各ページへのリンク | — |

未定（`null`）の項目は、運営情報の「未定の項目」に全項目名を表示し、決まり次第このページに掲載する旨を明記する（2026-12-21 表示整理。未定自体を隠したり、決定済みに変えたりしない）。URL は `https://` だけ。監修者個人の氏名は、このファイルではなく、正本DBで公開表示に同意した人（`public_credit_allowed`）だけが各ページの監修欄に出る。

## 2026-12-02 の本人の決定
- 運営者：「老年医学マガジン編集部」だけを表示する（個人名・住所は出さない）。事業化したら法人名に差し替える。
- 誤りのご指摘：サイト内のフォーム `/corrections/`（`src/pages/corrections/`）。Netlify のフォーム機能で受け、編集部が Netlify の管理画面とメール通知で読む。
  受け付けるには、Netlify の Site configuration → Forms で「Enable form detection」を有効にし、Form notifications で通知先のメールを追加する（本人の操作）。
  無料枠は月100件。送信内容は Netlify に保存される旨と、患者さんを特定できる情報を書かないことをフォームに明記している。
- 2026-12-08 の再評価（REV-02）：配信中の Netlify は Forms の検出が未設定で、登録フォームは0件だった。画面と受付の実状態を一致させるため `corrections.form_status` を設け、現在は `preparing`。

- 2026-12-23：本人が Netlify のフォーム検出を有効にした（管理画面の表示で確認）。`corrections.form_status` を `accepting` にする。通知先は未設定。合成の1件の保存はまだ確かめていない。マージの前に PR の確認用配信で確かめる。

## 誤りのご指摘の受付を始める手順
1. Netlify の Site configuration → Forms で「Enable form detection」を有効にする（本人の操作。料金・無料枠はその時点の Netlify の表示で確かめる）。
2. `data/site/organization.json` の `corrections.form_status` を `accepting` にして PR を出し、マージして配信する（検出の有効化の後の配信で、フォームが登録される）。
3. Netlify の Forms に `corrections` が出ることを確かめ、試験用と分かる合成の1件（個人情報・実在の患者情報を含まない）を送って保存されることを確かめ、確認後に削除する。
4. 通知を使うなら Form notifications に通知先を加える。保存を確かめるまでは「受付中」と書かない。受付を止めるときは `preparing` に戻す。
- 利益相反・資金・広告：未定のまま。

## 決まったときの手順
1. `data/site/organization.json` の該当項目を書き、`decided_at` に日付を入れる。
2. ブランチを作って PR を出す（main へ直接 push しない）。CI（公開ビルドと漏えい検査）の合格後にマージ。
3. `npm run doctor` で未定の項目の数を確かめられる。

誤りのご指摘の窓口（`corrections`）は、書誌カードなどを最初に公開する前に決めるのが望ましい（ADR-0015 は誤りの発見を訂正の受付に頼るため）。

### 2026-12-22 一次独立監査への対応

- フッターから利益相反・資金・広告の専用節と、`/privacy/`・`/terms/` に直接到達できるようにする。プライバシー情報は現状の配信・訂正受付に限定し、利用規約は医学情報の参照と引用・転載、公開データ（CC BY 4.0）の範囲を区別する。
- COI・資金・広告の実態は本人の確認を受けるまで値を推定しない。2026-12-22 本人確認：現時点で外部資金、広告掲載、記事の編集に関係するCOIはいずれもなし。今後、編集判断に関係する利害関係が生じた場合には該当ページと開示欄に記載する。フォームの受付を始める前には送信・保存・運用条件を確かめ、情報の取扱いを更新する。今回、フォームを有効にしたとの表明はしない。
