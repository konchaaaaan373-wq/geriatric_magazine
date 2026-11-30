# データ仕様と接続仕様（ChatGPT Work など外部の作業者向け）

版：スナップショット形式 `schema_version = 1`（`pipeline/snapshot-types.ts` が正本）。破壊的変更時は版を上げ、この文書を更新する。

## 1. 基本方針
- **正本はPostgreSQL**。外部の作業者は正本DBに直接書き込まない。受け渡しはファイル（JSON）と、CLIを通した操作に限る。
- 研究結果、出典、数値、監修者を推測で作らない。値が原文にない場合は `not_reported`、確認していない場合は `not_verified`。
- AIが作った内容は必ずAI作成として受け渡す。人の確認済みと偽らない。

## 2. 主な識別子
| 名前 | 形式 | 不変か |
|---|---|---|
| `evidence_id` | `GME-` ＋6桁 | 不変・再利用しない。URL `/evidence/{id}/` |
| `asset_id` | 英小文字とハイフン（例 `article-cga-what-happens`） | 不変 |
| `slug` | 記事URL用 | 原則不変。変更時は旧URLの扱いを決める |
| `topic_id` | 例 `cga` `frailty` `polypharmacy` | 不変 |
| `source_id` | 情報源台帳のID（例 `DB-PUBMED`） | 不変 |

## 3. 研究の構造化項目（study_fields.field_key）
`study_design, question, population, intervention, comparison, setting, country_of_study, sample_size, age_distribution, frailty, adl_function, cognition, comorbidity, followup, limitations, applicability_older_adults, academic_significance, funding_coi`

各項目は次を持つ：

| 列 | 意味 |
|---|---|
| `value` | JSON。原文に記載がある場合のみ |
| `data_status` | `reported` / `not_reported` / `not_applicable` / `not_verified` / `not_accessible` |
| `statement_kind` | `fact`（原文の事実）/ `interpretation`（編集部の解釈）。学術的意義・適用可能性は原則 interpretation |
| `locator` | 原文中の位置（例 `{"section":"Results","table":2}`） |
| `derived_from` | 規則による派生のときの根拠（例 PubMed publication type） |
| `verified_by` / `verified_at` | 人が原文と照合した記録。両方そろって初めて公開対象 |

照合の規則（移行 `20261130000100`、ADR-0011。DB が強制。照合・訂正は監修作業台で行い `verification_events` に記録）：
- 照合できるのは有効な人のレビュアーだけ。照合済みの値は `not_verified` を持たない（結果は `reported` / `not_reported` / `not_applicable` / `not_accessible`）。
- `reported` の事実（`fact`）を照合済みにするには、空でない `locator` が必要。
- 照合した値・状態・`locator` を、照合し直さずに書き換えると照合は失効し `not_verified` に戻る（失効は `audit_events` に記録）。
- 値を訂正して照合した場合は `extracted_by_kind='human'` とし、AI・規則の由来（`ai_run_id` / `derived_from`）を外す。作業台で入力した位置は `locator` の `section` / `source_url` に入る。取込は照合済みと人が入力・訂正した値を上書きしない。

## 4. 結果（outcomes）
`name, comparison, population, timepoint, measure（RR/OR/HR/RD/MD/SMD/IRR/NNT/proportion/other）, value, ci_low, ci_high, ci_level, ci_sided, ci_lower_unbounded, ci_upper_unbounded, unit, absolute_effect, adjusted, data_status, locator, extracted_by_kind, import_key, verified_by/at`

| 列 | 規則 |
|---|---|
| `ci_level` | 0〜1 の小数（0.95、0.975）。表示は丸めない（0.975 → 「97.5%」） |
| `ci_sided` | `two_sided` / `lower_one_sided`（下限のみ。非劣性試験など）/ `upper_one_sided` |
| `ci_lower_unbounded` / `ci_upper_unbounded` | 片側区間の無限側。true のとき、その側の値は NULL（999 や "Infinity" の代用値は DB が拒否） |
| `verified_by` / `verified_at` | 両方そろって初めて「人が照合済み」。片方だけは DB が拒否 |
| `import_key` | 外部の受渡しファイルから取り込んだ行の冪等キー。人の入力では NULL |

- 信頼区間は原文の値をそのまま。丸め直さない。両側95%以外を両側95%として入れない。
- 照合の規則は §3 と同じ（locator 必須・内容を変えると失効）。照合では数値・信頼区間を一緒に確かめ、訂正の前後の値は `verification_events` に残す。片側区間の反対側に値を入れる・水準を百分率で入れる訂正は作業台が拒否する。
- 表示例：`RR 1.06（95%CI 1.01〜1.1）`、`RR 0.98（97.5%片側CI 0.92〜∞）`。
- 共通の指標にない種類（例：部分分布ハザード比 sHR）は `measure='other'` とし、`name` に原表記を残す。
- 絶対効果は原文に記載があるときだけ。換算した場合は `interpretation` として明記する。

## 5. 編集資産と状態
`asset_kind`：`evidence_summary`（研究要約）/ `topic_page`（テーマ解説）/ `article`（一般向け記事）

状態遷移：
```
candidate → draft → in_review → approved → published
                     ↘ changes_requested ↗        ↘ needs_recheck（訂正・撤回時、自動）
```
- `approved` と `published` は**人のレビュー記録**からのみ生じる（DBトリガ）。
- 新しい版を作ると `draft` に戻り、旧版が公開中ならそのまま公開を続ける。

本文の形式（`asset_versions.body`）：
```json
{
  "sections": [
    { "heading": "見出し", "blocks": [
      { "type": "paragraphs", "text": ["段落1", "段落2"] },
      { "type": "list", "items": ["項目"] },
      { "type": "questions", "items": ["問い"] }
    ]}
  ],
  "extra": { "consult": ["医師や薬剤師に相談したほうがよい場面"] }
}
```

## 6. Work から受け取るデータ

### 6.1 書誌（コネクタ出力 work-metadata/1）
収集コネクタは `pipeline/collect/`（PubMed EFetch・Crossref・Europe PMC、共通の HTTP 制御と利用条件の確認）。
出力 `MetadataRecord` は `pipeline/collect/to-raw.ts` で共通の `RawRecord` に変換し、`runIngestion` で取り込む。

- **取得した項目だけを渡す**：取得元が返さない項目（著者・巻号・頁など）は `undefined`。既存の値を消さない。
- **主情報源**（`records.primary_source_id`、最初に書誌を作った情報源）だけが書誌を上書きできる。他の情報源は空欄を埋めるだけ。
- 訂正・撤回・懸念表明・新版の関係（PubMed CommentsCorrections、Crossref update-to）は `integrity_events` の候補になる。
  対象の研究がDBにない場合（旧版など）は記録せず、別の研究に推測で付けない。同じ通知は `notice_key`（通知そのものの識別子を含む）で一度だけ記録し、別の訂正文は別の候補にする。
- PubMed EFetch は応答に抄録を含むため、抄録の取得許可が記録されるまで送信しない（保存しないことは取得許可の代わりにならない）。
- 統合済み（PubMed＋Crossref）のレコードからは、指定した取得元の語彙だけを取り出す（PubMed の分類に Crossref の `journal-article` を混ぜない）。

### 6.2 臨床データの下書き（work-clinical/1）
`data/work-import/clinical-evidence.json` と `curated-metadata.json`。`npm run validate:work` で検証、`npm run import:work` で取り込む。

| work-clinical/1 | 共通DB |
|---|---|
| 書誌（curated-metadata の PubMed 由来分） | `records` ほか（6.1 の経路。`manual_import`） |
| `research_question` / `pico.*` / `population.*` | `study_fields`（`not_verified`、`extracted_by_kind='ai'`、根拠位置を `locator` に） |
| `bias_and_limitations` / `applicability_to_older_adults` / `scientific_importance` | `study_fields`（`statement_kind='interpretation'`） |
| `metrics[]` | `outcomes`（`not_verified`。`reported_interval` を優先し、`ci95` は 95% 両側） |
| `title_ja`・解釈・実践との境界 | `evidence_summary` の AI 下書き（`draft`）。`title_ja` は見出しで、論文名の訳ではないため訳題には入れない |
| `topics` | `record_topics`（規則による割当） |
| `verification.human_*` | **取り込まない**。値が入っていたら取込を拒否する。承認は本システムの人の操作だけ |
| `study_design`（日本語の説明） | 取り込まない。研究デザインは publication type からの規則判定と人の照合で決める |
| `study_country` | 空なら入れない（出版社・所属から補完しない） |
| `related_evidence_ids` | 取り込まない（編集上の関連。試験の同一性 `record_relations` とは別） |

- 再取込は冪等。人が照合した値（`verified_by` あり）と人が作った版は上書きしない。
- 訂正・撤回の候補がある研究の要約・記事は作成順にかかわらず保留され、通知を人が裁定するまで公開できない（DB が拒否）。
- 通知の裁定（`integrity_events`）：`dismissed`（この研究に当たらない）と `resolved`（内容を確認し反映した）には、
  人のレビュアー・日時・理由（`adjudicated_by` / `adjudicated_at` / `adjudication_note`）が必要。通知の対象・種類は変更できない。
  裁定しても自動では再公開しない（保留より後の人の再承認が必要）。撤回は解決後も公開版に入らない。

### 6.3 基本概念・版別基準の下書き（work-reference/1、ADR-0012）
`pipeline/reference/types.ts` が受渡し形式の正本（Work PR #8）。未監修の本文・実際の基準値は非公開の受渡し資料に置き、公開リポジトリには入れない。
手元の正本DBへ `npm run import:reference -- <file.json>` で取り込み、監修作業台で照合・承認する。

- 出典の書誌は取得元 `ED-REFERENCE`（編集部による書誌の転記）として `records` に入る。PMID・DOI（なければ URL）が既存の書誌と一致すれば同じ研究IDを使う。
- 概念（`concepts`）：`page.id` が概念ID・URL のスラッグ。任意で `name_ja` / `name_en` / `aliases`（検索用の別名・略語）/ `topic_id` をページに付けられる（なければ題名の「：」の前を概念名にする）。
- 基準行（`concept_criteria`、研究の `outcomes` とは別）：役割・版・対象・年齢・性別・測定法・補正・不等号・値・単位・出典・原文中の位置。
  不明な境界は `null` のまま。`ai_check` は取込時の確認範囲として `check_scope`（primary / official_summary / not_accessible）に入り、人の照合ではない。
- 基準ページ（`asset_kind = 'reference_page'`、asset_id は `reference-<page.id>`）：本文（定義・節・概念の変遷・出典）を AI 下書きの版として作る。基準行は本文に複製せず表から描画する。
- 利用条件（`record_rights`）：取込元の `rights` は `proposal`（見立て）に入る。判断（`link_only` / `cc_by` / `cc_by_nc` / `permission_granted`）は人が作業台で行う。
- `review_questions` は重大な未確認事項になり、人が理由を付けて閉じるまで承認できない。
- 基準ページの承認・公開には、全基準行の人の照合（記載あり・位置・境界）、引用文献の利用条件の人の判断、訂正・撤回の未裁定がないことが必要（DB が拒否）。
  承認後に基準行・利用条件が変わる、出典に訂正・撤回・新版が来ると、ページは保留になり再承認まで公開されない。
- 再取込は冪等。人が照合・修正した行、人の版、人の判断は上書きしない。受渡しから消えた未照合の AI 行は削除する。

### 6.4 記事の下書き（今後）
`data/work-import/articles/` の Markdown 6本は未取込。段落ごとの主張と根拠の割付を人が確認してから、
次の形で `draft` の版として取り込む：

```json
{
  "asset_id": "article-example",
  "asset_kind": "article",
  "audience": "public",
  "topic_id": "frailty",
  "title": "…",
  "dek": "…",
  "body": { "sections": [], "extra": {} },
  "evidence": [{ "evidence_id": "GME-000008", "role": "primary" }],
  "created_by": { "kind": "ai", "provider": "chatgpt-work", "model": "…", "inputs": ["書誌のみ" ] },
  "claims": [{ "text": "本文中の医学的主張", "evidence_id": "GME-000008", "locator": {"section": "Results"} }]
}
```
- 本文に数値を書く場合、`claims` に出典と位置を必ず付ける。付いていない数値は差し戻す。

## 7. 公開用スナップショット（読み取り専用）
公開用は `data/published/public/snapshot.json`（Git管理、`npm run snapshot:publish` で更新）、試作用は `data/snapshots/preview/snapshot.json`（Git管理外）。主な形：
```
meta: { schema_version, channel, generated_at, content_hash, counts, source? }   source は公開用だけ（fixture | database）
evidence[]: EvidenceView（書誌・識別子・テーマ・fields・outcomes・assessments・summary・integrity・retracted・notice_open）
topics[]:   TopicView（page と evidence_ids / article_ids）
articles[]: AssetView
concepts[]: ConceptView（概念・別名・基準ページ page・基準行 criteria[]）。概念がない時期のファイルにはキーがない
internal:   preview のみ（レビュー待ち・取込記録・情報源・AI利用）
```
- `concepts` は public には、公開中の基準ページを持ち、全基準行が人の照合済みで境界が揃っている概念だけが入る。`content_hash` は `concepts` が空でないときだけ含める（概念のない時期のハッシュを変えない）。
- `public` には、人の承認を経た版、人が照合した項目・数値・訳題だけが入る。訂正・撤回・懸念表明が未裁定または確定の研究（`notice_open`）は入らない。
- `content_hash` は `generated_at` を含まない。同じ内容なら同じ値。

## 8. 操作（CLI）
```
npm run db:migrate
npm run db:seed
npm run snapshot -- public|preview
npm run validate:work                               # work-clinical/1 の検証のみ
npm run import:work                                 # 実研究20件の下書きを取込（未照合・AI下書き）
npm run import:reference -- <work-reference.json>   # 基本概念・版別基準の下書きを取込（未照合・AI下書き。ADR-0012）
npm run reference:build -- <in.json> <empty-dir>    # 受渡しの私的な閲覧資料だけを作る（DB には書かない。Work PR #8）
npm run build:specimen                              # 模式データで基本概念の縦断（取込→照合→承認→公開→訂正で保留→再承認）を組み込みDBで再現
npm run review -- add-reviewer <id> <表示名> [役割,…]  # 人のみ。AIは登録できない。役割は verifier / medical_reviewer / rights_reviewer / publisher / adjudicator（ADR-0013）
npm run review -- grant|revoke <id> <役割> […]
npm run review -- set-passphrase <id>               # 本人確認のパスフレーズ。承認・公開・裁定の CLI と作業台の起動で求める
npm run review -- submit <asset_id>
npm run review -- approve <asset_id> <reviewer_id> [メモ]
npm run review -- request-changes <asset_id> <reviewer_id> [メモ]
npm run review -- publish <asset_id> <reviewer_id>
npm run review -- emergency-unpublish <asset_id> <actor> <理由>
# 人による原文照合：照合・訂正・結果の追加・取り消しは監修作業台で行う（npm run review:serve -- --reviewer <id>）
npm run verify -- progress                          # 研究ごとの照合の進み具合（読み取り専用）
npm run verify -- list <evidence_id>                # 照合用の一覧（現在の値・根拠位置・状態。読み取り専用）
# 訂正・撤回・懸念表明の通知の裁定
npm run integrity -- list [--all]                   # 未裁定の通知と影響する資産
npm run integrity -- show <integrity_id>
npm run integrity -- record <evidence_id> <kind> <検出元> [詳細]
npm run integrity -- confirm <integrity_id> <reviewer_id>
npm run integrity -- dismiss <integrity_id> <reviewer_id> <理由>
npm run integrity -- resolve <integrity_id> <reviewer_id> <理由> [--keep-verifications]
npm run integrity -- reopen <integrity_id> <reviewer_id> <理由>
npx tsx pipeline/cli.ts backup <file> / restore <file>
```
