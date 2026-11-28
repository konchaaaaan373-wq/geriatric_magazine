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

## 4. 結果（outcomes）
`name, comparison, population, timepoint, measure（RR/OR/HR/MD/SMD など）, value, ci_low, ci_high, ci_level（既定0.95）, unit, absolute_effect, adjusted, data_status, locator, verified_by/at`

- 信頼区間は原文の値をそのまま。丸め直さない。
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

## 6. Work から受け取る下書きの形式
`data/inbox/`（未作成。次段階で受け口を作る）に、1ファイル1資産で置く想定：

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
- 取り込むと必ず `draft` の新しい版になる。レビューと承認はこのシステムの人の操作だけで行う。
- 本文に数値を書く場合、`claims` に出典と位置を必ず付ける。付いていない数値は差し戻す。

## 7. 公開用スナップショット（読み取り専用）
`data/snapshots/{channel}/snapshot.json`。主な形：
```
meta: { schema_version, channel, generated_at, content_hash, counts }
evidence[]: EvidenceView（書誌・識別子・テーマ・fields・outcomes・assessments・summary・integrity・retracted）
topics[]:   TopicView（page と evidence_ids / article_ids）
articles[]: AssetView
internal:   preview のみ（レビュー待ち・取込記録・情報源・AI利用）
```
- `public` には、人の承認を経た版、人が照合した項目・数値・訳題だけが入る。
- `content_hash` は `generated_at` を含まない。同じ内容なら同じ値。

## 8. 操作（CLI）
```
npm run db:migrate
npm run db:seed
npm run snapshot -- public|preview
npm run review -- add-reviewer <id> <表示名>        # 人のみ。AIは登録できない
npm run review -- submit <asset_id>
npm run review -- approve <asset_id> <reviewer_id> [メモ]
npm run review -- request-changes <asset_id> <reviewer_id> [メモ]
npm run review -- publish <asset_id> <reviewer_id>
npm run review -- emergency-unpublish <asset_id> <actor> <理由>
npx tsx pipeline/cli.ts integrity record <evidence_id> <kind> <検出元>
npx tsx pipeline/cli.ts integrity confirm <integrity_id> <reviewer_id>
npx tsx pipeline/cli.ts backup <file> / restore <file>
```
