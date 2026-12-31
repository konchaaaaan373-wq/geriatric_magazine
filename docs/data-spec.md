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
`asset_kind`：`evidence_summary`（研究要約）/ `topic_page`（テーマ解説）/ `article`（一般向け記事）/ `concept`（基本概念）/ `perspective`（論説）/ `evidence_card`（書誌カード、ADR-0015）

書誌カード：1研究に1枚、書誌から機械的に作る版（`created_by_kind = 'system'`、本文の節なし、`extra.card` に原題・文書の種類・雑誌・巻号・頁・著者・出版日・言語・出版種別・識別子・テーマ）。作るとそのまま `in_review` に置く。承認・公開は人（ADR-0014 の役割）。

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

研究要約（`evidence_summary`）の `extra` には、研究ページの冒頭の「30秒サマリー」（2026-12-11）を置ける。どちらも任意で、一言（`bottom_line`）がなければ枠を出さない（職種だけでは出さない）。撤回された論文には出さない。公開版では人の承認済みの版の値だけを表示する（`src/lib/evidence-brief.ts`）。
- `bottom_line`：現場への一言。2〜3行の文字列の配列（1つの文字列も可）。表示では切らない。4行以上の要約は公開ゲート（`verifyPublicSnapshot` の `snapshot-brief-too-long`）で止め、試作版では直す箇所を示す（承認した文の一部だけを公開しない）
- `professions`：関係する職種のコードの配列。`physician`（医師）/ `nursing`（看護）/ `pharmacy`（薬剤）/ `rehabilitation`（リハ）/ `care`（介護）。表示はこの順に並べ、知らないコードは無視する

取込（work-clinical/1）と監修作業台からの入力は未実装（`docs/status.md` の未検証・未実装の一覧）。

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
受け渡しフォルダの `clinical-evidence.json` と `curated-metadata.json`。実研究の下書きは公開リポジトリに置かず、Git 管理外の `private-work-import/` か非公開の Drive で受け渡す（ADR-0016）。`npm run validate:work` で検証、`npm run import:work`（既定は `private-work-import/`、`-- <フォルダ>` で指定）で取り込む。試験用の模式データは `data/specimen/work-import/`（架空の PMID 99,000,000 以上・DOI 10.5555）で、`-- --specimen` で明示する。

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

- 参加者数が原著（抄録）に書かれていないときだけ `population.sample_size` を `null` にし、`population.sample_size_note` に理由を書く（例：「抄録に参加者数の記載なし（17研究）」）。研究数などで代用しない。取込では理由の文を `sample_size` の値として残す。
- 効果量の数値が原著にないとき（ガイドライン・合意声明、「有意」との記述だけ等）だけ `metrics` を `[]` にし、`metrics_note` に理由を書く。理由は要約の「結果の読み方」に入る。
- 受け渡しのフォルダに `import-manifest.json`（`{ "producer": "…", "note": "…", "input_source_kinds": ["metadata","abstract"] }`）があれば、下書きの作り手を AI 実行の記録（`ai_runs`）に残す。ない場合は Work の協力者の下書きとして記録する。モデル名は記録しない。
- `input_source_kinds` は AI に渡した入力の種類で、臨床データと記事（`articles/`）の両方の AI 実行の記録に同じものを残す（`metadata`・`abstract`・`fulltext` のみ。書誌は常に入力なので `metadata` を足して正規の順に並べる）。知らない種類・空・壊れた JSON は取込の前に拒む。manifest がない・種類の記載がない従来の受け渡しは `metadata`・`abstract` と記録し、本文を読んだ記録に格上げしない（`full_text_checked` の研究があれば警告だけ出す）。種類を明記しているのに `fulltext` がなく、`full_text_checked` の研究がある受け渡しは誤りとして拒む。
- AI 実行の記録は、内容のハッシュ・説明（note）・入力の種類が同じときだけ使い回す（同じ本文でも確認範囲が違えば別の実行）。本文が現行版と同じで入力の種類だけが違う記事は、版を作らず `inputHistoryOnly` として報告する（承認・監修の状態と過去の版の記録は動かさない）。
- 取込の前に `npm run import:work -- <フォルダ> --check`（読み取り専用）で、研究ごとの項目・結果の追加・更新・変更なし・人の照合済みで飛ばす件数、取込元から消えた未照合の結果（削除候補）、別の経路で入った結果（触らない）、要約・記事の版の扱い（新規・新しい版・変更なし・人の版で飛ばす・入力の種類だけ違う）、AI 実行の記録の使い回しを確かめる。削除候補があるときは、残す（`--keep-stale`）か消す（`--remove-stale`）かを付けるまで取り込まない。
- 下書きの数値が抄録に実在するかは `npx tsx scripts/check-draft-provenance.ts <clinical-evidence.json> <abstracts.json>` で自己検査できる（合格は内容の正しさを意味しない。照合は人）。抄録の作業ファイルは非公開に置く。
- `integrity_check.status` は `no_notice_found_in_checked_metadata` / `notice_requires_human_review` / `not_checked`（通知を確かめていない）。
- 再取込は冪等。人が照合した値（`verified_by` あり）と人が作った版は上書きしない。
- 訂正・撤回の候補がある研究の要約・記事は作成順にかかわらず保留され、通知を人が裁定するまで公開できない（DB が拒否）。
- 通知の裁定（`integrity_events`）：`dismissed`（この研究に当たらない）と `resolved`（内容を確認し反映した）には、
  人のレビュアー・日時・理由（`adjudicated_by` / `adjudicated_at` / `adjudication_note`）が必要。通知の対象・種類は変更できない。
  裁定しても自動では再公開しない（保留より後の人の再承認が必要）。撤回は解決後も公開版に入らない。
  裁定のやり直し（候補に戻す）は、戻した人と日時（`reopened_by` / `reopened_at`）を残し、その人に「訂正・撤回の裁定」の役割を求める（ADR-0014）。

### 6.3 記事の下書き（今後）
受け渡しフォルダの `articles/` の Markdown（非公開。ADR-0016）。以下は当初の設計で、現在は `article-manifest.json` で取り込む。段落ごとの主張と根拠の割付を人が確認してから、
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
evidence[]: EvidenceView（書誌・識別子・テーマ・fields・outcomes・assessments・summary・card?・integrity・retracted・notice_open）
topics[]:   TopicView（page と evidence_ids / article_ids）
articles[]: AssetView
concepts[]: AssetView（asset_kind='concept'。本文は extra.concept：definition / sections[].paragraphs / timeline / criteria / criteria_coverage?、ADR-0012・0013）
concept_sources[]: concepts と perspectives が引用する原典（source_key・title・url・doi・pmid・kind・edition・scope・rights_decision）
perspectives[]: AssetView（asset_kind='perspective'。本文は extra.perspective、ADR-0013）
AssetView.credits?:   公開中の版だけ。公開表示に同意した人の名前（role：author / co_author / reviewer）
AssetView.revisions?: 公開中の版だけ。公開の履歴（version_no・published_at）
EvidenceView.listed_at?: 掲載日。要約・書誌カードの最初の公開日時（ISO）。公開の履歴がなければ null、旧いスナップショットにはない（2026-12-04 追加）
internal:   preview のみ（レビュー待ち・取込記録・情報源・AI利用）
```
- `public` には、人の承認を経た版、人が照合した項目・数値・訳題だけが入る。訂正・撤回・懸念表明が未裁定または確定の研究（`notice_open`）は入らない。
- 研究は、承認済みの要約があるか、承認・公開した書誌カードの中身がいまの書誌と一致するとき（`card.human_approved`）だけ public に入る（ADR-0015）。書誌が変わると承認し直すまで外れる。
- `content_hash` は `generated_at` を含まない。同じ内容なら同じ値。
- 基本概念は、すべての項目を人が原典で照合し、引用する原典の利用を人が判断し、承認・公開した版だけが public に入る。`concept_sources` の `rights_decision` は public では常に `approved_for_summary`。
- 論説は、承認・公開した版だけが public に入る。実在の執筆者（`named_authors`）の論説には、署名し公開表示に同意した執筆者の `credits` が必ずある。

## 7.1 Reference のクラスタと恒久URL（ADR-0013）
- 恒久URLの正本は `pipeline/reference/catalog.ts`（目次と書誌の情報だけ。医学的内容は置かない）。`/reference/{cluster}/`（概要）と `/reference/{cluster}/{segment}/`。
- ページID（目録の `pages[].id`）＝ concept 資産の slug ＝受け渡し（work-reference/1）の `pages[].id`。資産ID は `concept-{id}`。
- 基準ページは基準セット（例 `awgs-2025`）を1つ持つ。受け渡しの `criteria[].edition` は、目録の `edition_labels` に挙げた表記と一致させる（例 `AWGS 2025`、`EWGSOP2 訂正版`）。
- 基準の値は基準ページにだけ置く。比較ページは基準行を持たない（表は公開中の基準ページから導出）。

### work-reference/1 の任意項目（後方互換の追加）
| 項目 | 場所 | 意味 |
|---|---|---|
| `align_key` | `criteria[]` | 版をまたいで同じ測定項目の行を比較表で横に並べる鍵（英小文字とハイフン。例 `grip-strength`、`asm-height-dxa`）。表記が違う行を人が対応付けるときだけ。基準行の内容なので人の項目照合の対象 |
| `criteria_coverage` | `pages[]` | `complete`：その版の基準の構成要素をすべて掲載していると監修者が確かめた。`partial`（既定）。比較表は両方の版が complete のときだけ「追加・削除」を出す |

### 取込の記録（AI 実行の入力の種類）
取込は AI 実行の記録（`ai_runs.input_source_kinds`、`source_permissions` の data_kind）に、受け渡しの原典の確認範囲（`sources[].scope`）から導いた種類を残す：`metadata_only`→`metadata`、`abstract`・`official_summary`→`abstract`、`selected_full_text`・`official_document`→`fulltext`（`metadata` は常に含む）。2026-12-05 までは固定値 `["metadata","abstract"]` だったため、それ以前に取り込んだ受け渡しの記録は実際の範囲と食い違うことがある（同じファイルを取り込み直しても既存の記録を使い、書き換えない）。

### 1概念のページを目録のページへ分ける
`npm run reference:split -- <入力.json> <割付.json> <出力.json>`（すべて非公開の場所）。割付の形：
```json
{ "clusters": { "<受け渡しのページID>": "<クラスタID>" },
  "sections": { "<節ID>": "<目録のページID>" },
  "timeline": { "<ページID>-timeline-<n>": "<目録のページID>" },
  "align": [ { "key": "grip-strength", "component": ["握力"], "method": ["…"], "normalization": ["…"] } ] }
```
段落・年表・基準行は項目IDのまま移す（内容は変えない）。基準行は edition から基準ページへ。基準・比較ページの冒頭は書誌情報（基準名・発行主体・年）だけの定型文を作る。

## 7.2 論説の下書き（perspective-draft/1、ADR-0013）
```json
{ "schema_version": "perspective-draft/1", "visibility": "private_review", "not_human_medical_approval": true,
  "created_by": { "kind": "ai", "provider": "…", "model": "…" },
  "perspectives": [ { "id": "awgs-2025-critical-review", "title": "…", "dek": "…", "topic_id": null,
    "content": {
      "format": "critical_review | editorial | expert_opinion | hot_topic",
      "byline": { "kind": "editorial_board", "authors": [] },
      "subject": { "reference_pages": ["sarcopenia-awgs-2025"], "criteria_sets": ["awgs-2025"], "evidence_ids": [] },
      "questions": ["論点（問いの形）"],
      "sections": [ { "id": "s1", "heading": "…", "statements": [
        { "id": "s1-1", "kind": "guideline_statement", "text": "…", "citations": [ { "kind": "reference_source", "ref": "awgs-2025", "locator": "Table 1" } ] },
        { "id": "s1-2", "kind": "editorial_interpretation", "text": "…", "citations": [] } ] } ],
      "counterpoint_sections": ["s2"],
      "coi_statement": "…" } } ] }
```
- `kind`：`established_fact`（確立した事実）/ `study_finding`（研究結果）/ `guideline_statement`（基準・指針の記載）は出典必須。`editorial_interpretation` / `hypothesis` は出典任意。`expert_opinion` は実在の執筆者の版だけ。
- AI の下書きは `editorial_board` だけ。`named_authors` の版は執筆者本人が人の版として作り、`npm run review -- sign-perspective` で署名する。承認・署名・公開の記録を受け渡しに含めない（含めると取込を拒否）。
- 引用する原典は `reference_sources` に登録済みで、人の利用判断（利用可）が必要。研究は既存の `evidence_id` だけ（なければ取込時に警告し、関連付けない）。

## 7.3 公開データの書き出し（/data/、2026-12-04 追加）

画面と同じ範囲のデータを、版つきの JSON・CSV で配る（`src/lib/data-export.ts`、`src/pages/data/[file].ts`、[site-definition.md](design/site-definition.md) §7）。

- ファイル：`/data/index.json`（目録）、`/data/evidence.json`、`/data/evidence.csv`（UTF-8・BOM つき・CRLF、配列は「; 」でつなぐ。表計算ソフトが数式として実行しないよう、`=` `+` `-` `@` タブ・CR で始まる値は先頭に `'` を付ける。値をそのまま使うときは JSON を使う）、`/data/topics.json`。
- どのファイルにも `meta`（`schema: geriatrics-magazine/data@1`、`channel`、`generated_at`、`content_hash`、`license`、`attribution`）を付ける。CSV は `index.json` の `meta` で版を確かめる。
- 研究の範囲：公開版では、承認済みの要約か書誌カードがあり、撤回されていない研究だけ（`exportableEvidence`）。項目は書誌・研究デザイン・テーマ・掲載日・対象者数と追跡期間（人が照合した値だけ。`*_verified`）。画面に出さない項目は足さない。
- 利用条件：`data/site/data-policy.json` の `license`。決めるのは運営者で、2026-12-05 に CC BY 4.0（`CC-BY-4.0`、名義は老年医学マガジン編集部）に決まった。`null` に戻すと公開版に `/data/` を作らない（試作版だけで形式を確かめる）。読者向けの説明は `/about/#data`（`/data/` を作るときだけ表示）。
- 漏えい検査（`scripts/verify-public-build.ts`）：`license` が `null` なのに `/data/` がある、JSON（`index.json` `evidence.json` `topics.json`）の版がスナップショットと違うか `channel` が public でない、未承認の研究・未照合の値が入っている（`evidence.json` `topics.json` `evidence.csv`）、CSV の研究が `evidence.json` と一致しない、のどれでも失敗する。CSV は書き出しの実装とは別の読み取り（`parseCsv`）で確かめる。
- 項目を足すときは、`EvidenceRecord` と `EVIDENCE_COLUMNS`、この節、漏えい検査を同時に直す。列の削除・改名は `schema` の版を上げる。

## 8. 操作（CLI）
```
npm run db:migrate
npm run db:seed
npm run snapshot -- public|preview
npm run validate:work                               # work-clinical/1 の検証のみ
npm run import:work                                 # 非公開の private-work-import/ の下書きを取込（未照合・AI下書き。模式データは -- --specimen）
npm run import:work -- <フォルダ> --check            # 取込前の確認（読み取り専用）：追加・更新・飛ばす・削除候補・版の扱い・入力の種類
npm run import:reference -- <非公開ファイル>        # 基本概念（work-reference/1）を AI の版として取込。リポジトリ外のファイルのみ（ADR-0012）
npm run import:reference -- <非公開ファイル> --check  # 取込前の確認（読み取り専用）：共有原典の変更・保留されるページ・失効する照合・現行版との差分（docs/runbook-reference.md）
npm run reference:split -- <入力> <割付> <出力>     # 1概念のページを目録（クラスタ）のページへ分ける。すべて非公開ファイル（ADR-0013）
npm run import:perspective -- <非公開ファイル>      # 論説の下書き（perspective-draft/1）を編集部署名の AI の版として取込（ADR-0013）
npm run review -- sign-perspective <asset_id> <reviewer_id> <文言>   # 実在の執筆者本人が現行版に署名（公開表示の同意が前提）
npm run review -- add-reviewer <id> <表示名> [役割,…]  # 人のみ。AIは登録できない。役割は verifier / medical_reviewer / rights_reviewer / publisher / adjudicator（ADR-0014）
npm run review -- grant|revoke <id> <役割> […]
npm run review -- set-passphrase <id>               # 本人確認のパスフレーズ。承認・公開・裁定の CLI と作業台の起動で求める
npm run verify -- metrics                           # 監修作業の実測（照合1件の所要時間・残りの量・見積り）
npx tsx pipeline/cli.ts daily --dry-run             # 日次処理の dry run（取得・書き出しなしで、公開用スナップショットとの差分だけを見る）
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
