# 研究の要約の AI 下書きの規則（work-clinical/1）

`npm run drafts:prepare` が作った `input.json` から、研究ごとの下書きを作るときの規則です。下書きは**人が原著と照合して承認するまで公開されません**。正確さと正直さを、網羅より優先します。

## 流れ
```sh
npm run add:pmid -- --topic frailty --live <PMID …>          # 必要なら研究を追加（書誌カードも確認待ちに）
npm run drafts:prepare -- ~/private/drafts-YYYYMMDD --live   # 要約の下書きがない研究の抄録と書誌を集める（非公開）
#   → input.json を読み、下の規則で clinical-evidence.json（配列）を同じフォルダに書く（AI。Claude Code のセッションなど）
npx tsx scripts/check-draft-provenance.ts ~/private/drafts-YYYYMMDD/clinical-evidence.json ~/private/drafts-YYYYMMDD/abstracts.json
npm run validate:work -- ~/private/drafts-YYYYMMDD/
npm run import:work -- ~/private/drafts-YYYYMMDD/            # 作業台に「下書き（未監修）」として並ぶ
```
フォルダは公開リポジトリに入れません（リポジトリの外か `private-reference/`）。

## 使ってよい情報
- `input.json` の題と抄録だけ。数・対象・場面・設計・結論に、外部の知識を使わない。
- 全文・補足資料は読んでいない前提で書く（`verification.scope = "abstract_checked"`）。

## 項目（形式の詳細は `pipeline/import/work-types.ts`、検査は `pipeline/import/work-clinical-validate.ts`）
- `evidence_id`：`"ev-" + pmid`。`identifiers`：pmid・doi（小文字）・pmcid（なければ省く）。`title_original`・`journal`・`publication_year`・`topics` は入力のまま。
- `title_ja`：自然な日本語の題（主張を足さない）。`study_design`：抄録に基づく短い日本語。
- `research_question`・`scientific_importance`：抄録に基づく1文ずつ。
- `pico`：population / intervention（観察研究では曝露）/ comparator / outcomes（配列）。
- `population`：sample_size（抄録の参加者数。記載がなければ **null** にして `sample_size_note` に理由。例「抄録に参加者数の記載なし（17研究）」。研究数で代用しない）、age・frailty・comorbidities・setting（記載がなければ「抄録に記載なし」）。
- `metrics`：抄録に数がある効果量。label・comparison・population（何人・何研究に基づくか）・timepoint・measure（RR / HR / OR / IRR / rate_ratio / sHR / MD / SMD / RD / proportion / other）・estimate・ci95（95% 信頼区間だけ。他の区間は ci95 にしない。なければ null）・unit・source_ref（`https://pubmed.ncbi.nlm.nih.gov/<pmid>/`）・source_locator（`Abstract / <抄録の見出し>`。見出しがなければ `Abstract`）・note。効果量の数が抄録にない（ガイドライン・合意声明・「有意」との記述だけ）ときは **[]** にして `metrics_note` に理由。
- `interpretation`：著者の結果を、抄録の結論より強くしない慎重な日本語で。
- `bias_and_limitations`：抄録に書かれている・抄録から明らかな限界だけ。「抄録のみに基づく下書きで、全文・補足資料は未確認」は常に入れてよい。
- `applicability_to_older_adults`・`practice_boundary`：抄録の対象に基づき、日本の診療で確かめるべき点を断定せずに。
- `related_evidence_ids: []`、`related_guideline_ids: []`、`study_country`（抄録が国名を挙げたときだけ）、`trial_ids`（抄録にある登録番号）。
- `verification`：scope `abstract_checked`、source_url（PubMed）、source_locator「PubMed収載の原著抄録（AI 下書き。全文・補足資料は未確認）」、checked_at、ai_checked true、human_reviewer_id null、human_approved_at null、formal_rob_status・grade_status `not_performed`。
- `integrity_check.status`：`not_checked`（通知を確かめていない）。`rights`：abstract_reproduced false・original_summary true・figure_reproduced false・publication_permission `needs_review`。`editorial_state`：`needs_human_review`。

## 守ること
1. 効果量・信頼区間の上下限・参加者数は、抄録に**数として現れるもの**だけ。計算・丸め・換算・件数からの割合の算出をしない（`check-draft-provenance` が検査する）。
2. 抄録の文を写さない。独自の日本語で要約する（短い専門用語はよい）。
3. 抄録の誤植が疑われる箇所（区間が点推定を含まない・P 値と区間が合わない・割合が人数と合わない など）は、数を直さず note か限界に「全文で確認」と書く。
4. 医学的な助言を足さない。迷う箇所は書かずに、確かめる点として残す。
