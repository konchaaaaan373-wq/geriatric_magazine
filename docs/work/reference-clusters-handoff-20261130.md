# 三本柱・Referenceクラスタの実装と、Work・監修への引継ぎ（2026-11-30）

Claude（session「老年医学マガジン開発戦略」）。統合PR #9（PR #6・#7・#8 の統合）の上に積んだ実装。設計の正本は [ADR-0013](../adr/0013-three-pillars-reference-clusters.md)、受け渡しの形式は [data-spec §7.1・§7.2](../data-spec.md)。

## バックログとの対応（GERIATRICS-BACKLOG-001 v1.1.0）

| ID | 内容 | 状態（コード） | 医学承認 |
|---|---|---|---|
| U01 / R24 | トップとナビを三本柱（Reference／Evidence／Perspective）に。調べものの入口を理念より先に | 実装（PR #10 の UI-01・UI-04 に対応。UI-02 は狭い画面のナビを3列×2段に） | — |
| R20 / U06 | 検索意図別ページと恒久URL、canonical、パンくず、構造化データ、サイトマップ | 実装。noindex は維持 | — |
| R03 / U04 | 同じ構造化データから HTML 表と SVG 図、版の比較表 | 実装（値は基準ページにだけ置き、比較・図は導出） | — |
| R02 | 版付き基準ページの標準テンプレート | 実装（冒頭の要点・基準の事実・新旧の版・比較・基準表・本文・変遷・原典・監修と更新履歴） | — |
| R22 | 著者・監修者・更新履歴の表示 | 実装（公開表示に同意した人だけ。架空の監修者を作らない） | — |
| R25 | 原典の変更を図表まで伝播 | 図は公開中の版からのみ生成するため、保留・差戻しで自動的に消える | — |
| Perspective | 論説の編集資産・文ごとの主張の種類・署名ゲート | 実装（DB で強制） | 論説の本文は未制作 |

## 非公開の受け渡し（このリポジトリには入れていない）

Work の `Reference_Bundle_20261130.json`（フレイル・サルコペニアの2ページ、26原典、59基準行）を、目録の17ページに分けた受け渡しを作った（`npm run reference:split`）。

- 段落・年表・基準行は**項目IDのまま移しただけ**で、文章・値は変えていない。
- 基準ページ・比較ページの冒頭は、書誌情報（基準名・発行主体・年）だけの定型文を新たに作った（項目照合の対象）。
- 比較表で版をまたいで並べるための `align_key` を規則で提案した（握力、身長補正のASM〔DXA/BIA〕、BMI補正のASM〔DXA/BIA〕、通常歩行速度、5回椅子立ち上がり、SPPB、下腿周囲長、SARC-F、SARC-CalF）。**AI の提案**であり、監修者の項目照合で確かめる。
- `criteria_coverage` はどのページにも付けていない（＝partial）。比較表は「追加・削除」を表示しない。
- 置き場所：非公開 Drive の `Reference_Concepts_20261130` に `Reference_Cluster_Bundle_20261130.json`（17ページ）と割付 `Reference_Cluster_SplitPlan_20261130.json` を保存した（2026-11-30、フォルダは非共有を確認）。リポジトリには含めない。取込は `npm run import:reference -- <手元に置いた非公開ファイル>`。

## Work にお願いしたいこと（重複しない分担）

1. **R06 AWGS 2025 原著の照合**：比較表で AWGS 2025 の行は不等号未確認・BMI補正の単位未確認が目立つ（AWGS 2025 の値は学会解説を出典にしている行がある）。原著の表で裁定し、受け渡しを更新する。男性50〜64歳のBIA身長補正の候補値の食い違い（バックログ §7.2）も同じ照合で。
2. **各版の構成要素の網羅**：AWGS 2025 の症例発見（スクリーニング）・身体機能の行が受け渡しにない。原著にある構成要素を基準行として足すか、ないことを確かめて監修者に `criteria_coverage: 'complete'` の判断を依頼する。
3. **空のページの本文**：`sarcopenia`（サルコペニアとは）は定義だけ、`sarcopenia-screening` は未制作、`sarcopenia-measurement-methods` は1段落。必要な節を受け渡しに足す。版表記は目録の `edition_labels` に合わせる。
4. **（保留：2026-12-01 本人の方針により、論説は事業化まで行わない）AWGS 2025 の批判的レビューの下書き**（`perspective-draft/1`、編集部の署名）：論点は `pipeline/perspective/plan.ts` の9問。事実・研究結果・基準の記載には出典を付け、編集部の解釈・仮説と分ける。執筆者名を入れない（Expert Opinion は実在の執筆者が自分の版を作って署名する）。
5. **R01 検索競合のベースライン**：目録の `intent`（検索意図の設計メモ）を、実際の SERP で検証して修正案を出す。

## 監修者（人）にお願いすること

- 監修者の登録（`npm run review -- add-reviewer`）。公開表示の同意（`public_credit_allowed`）は本人の確認後に。
- 作業台 `/concept/<id>` で、ページごとに項目照合・原典の利用判断・承認。基準ページが全構成要素を掲載しているかの判断（`criteria_coverage`）。
- 論説を Expert Opinion として出す場合の執筆者の決定。

## 将来構想（記録のみ）

老年医学（Geriatrics）に加え、老年学（Gerontology：生物学的老化・心理学・社会学・人口学・経済学・環境・社会政策）への拡張を視野に入れる。現段階では範囲を広げず、老年医学の基盤を優先する。目録のクラスタID・ページID・URL（`/reference/{cluster}/…`）は分野を増やしても衝突しない設計にしてあり、分野の区分が必要になったときは目録に分野の属性を足す。

## 追記（2026-12-01）
- 本人の方針：当面はエビデンス（研究紹介）と記事を淡々と出し、インタビュー・論説は事業化の後。論説（Perspective）の仕組みは試作のまま置き、追加の作業はしない。上の4は保留。
- 作業台の基本概念の一覧を目録の優先度の順にし、基準ページの「網羅」（`criteria_coverage`）を監修者が記録できるようにした（`docs/review-workbench.md`）。


## 追記（2026-12-01）：低栄養・嚥下・口腔機能・CGA の目録（本人の優先③）
目録（`pipeline/reference/catalog.ts`）に4クラスタのページと基準セットを入れた（`stage: 'active'`、医学的内容なし）。Work に、次の形式で非公開の受け渡し（`work-reference/1`）の制作をお願いしたい。ページ ID と基準の `edition` の表記は目録に合わせる。

| クラスタ | ページ（優先度1から） | 基準セットと `edition` の表記 |
|---|---|---|
| 低栄養 `malnutrition` | `malnutrition`（概念）・`malnutrition-glim`・`malnutrition-screening`／`malnutrition-criteria-comparison`・`malnutrition-mna-sf`／`malnutrition-espen-2015`・`malnutrition-mna-sf-2001`・`malnutrition-glim-history` | `glim-2019`：「GLIM 2019」「GLIM基準」、`espen-2015`：「ESPEN 2015」、`mna-sf-2009`：「MNA-SF 2009」、`mna-sf-2001`：「MNA-SF 2001」 |
| 嚥下障害 `dysphagia` | `dysphagia`・`dysphagia-screening`・`dysphagia-diet-2021`／`dysphagia-diet-classification`・`dysphagia-severity`・`dysphagia-instrumental`／`dysphagia-iddsi`・`dysphagia-diet-2013` | `jsdr-diet-2021`：「学会分類2021」、`jsdr-diet-2013`：「学会分類2013」、`iddsi`：「IDDSI」 |
| 口腔機能 `oral-function` | `oral-function`・`oral-hypofunction`・`oral-frailty`／`oral-frailty-vs-hypofunction`／`oral-ohat` | `oral-hypofunction-2016`：「日本老年歯科医学会 2016」、`oral-frailty-2024`：「OF-5」「3学会合同ステートメント 2024」 |
| CGA `cga` | `cga`・`cga-cga7`・`cga-adl-iadl`・`cga-cognition`／`cga-guideline-2024`・`cga-mood-motivation`／`cga-caregiver-burden` | なし（尺度のページ） |

**書誌の確認（Claude、2026-12-01）**：PubMed の書誌（E-utilities）と学会の公表ページで確かめた主な原典。値・定義は確かめていない（Work と監修者の照合の対象）。
- GLIM：Clin Nutr 2019;38(1):1-9（PMID 30181091）、JPEN 2019;43(1):32-40（PMID 30175461）。指針：筋肉量 2022（PMID 35450768・35437785）、炎症 2024（PMID 38238189・38221842）、5年の更新 2025（PMID 40222089・40223699）
- ESPEN 2015：Clin Nutr 2015;34(3):335-40（PMID 25799486）
- MNA-SF：2001（PMID 11382797）、2009年改訂（PMID 19812868）
- 学会分類2021：日摂食嚥下リハ会誌 2021;25(2):135-149、英語版 PMID 37859852。学会分類2013：同誌 2013;17(3):255-267
- IDDSI：Dysphagia 2017;32(2):293-314（PMID 27913916）。文書の版は iddsi.org の公表による
- EAT-10：PMID 19140539、FOIS：PMID 16084801、RSST：リハビリテーション医学 2000;37(6)
- 口腔機能低下症：老年歯科医学 2016;31(2):81-99、Gerodontology 2018（PMID 29882364）
- オーラルフレイル 3学会合同ステートメント（2024年4月1日）、英語版 Geriatr Gerontol Int 2024（PMID 39375858）。OFI-8：PMID 33529863
- CGA：Rubenstein 1984（PMID 6390207）、Cochrane 2017（PMID 28898390）。『高齢者総合機能評価（CGA）に基づく診療・ケアガイドライン2024』（日本老年医学会ほか）。旧ガイドライン 2003
- Barthel（PMID 14258950）、Katz（PMID 14044222）、Lawton（PMID 5349366）、MMSE（PMID 1202204）、MoCA（PMID 15817019）、MoCA-J（PMID 20141536）、DASC-21（PMID 27018290）、J-ZBI_8（PMID 14579721）
- **確かめられなかった点**：MWST・フードテスト・DSS の初出（1999年度の厚生科学研究の報告書。年・題の表記に揺れ）、JSPEN の GLIM の正式な支持声明と公式和訳、口腔機能低下症の診断基準の学会による改訂（2024年に改訂があったかは未確認）、オーラルフレイルという語の初出

**注意**：MNA-SF・EAT-10・OHAT・各種の ADL／認知尺度は、様式の転載をしない（独自の要約と原典へのリンク）。利用条件は原典ごとに「原典と利用判断」で記録する（バックログ R04）。日本老年医学会誌に CGA の尺度の著作権の解説がある（日老医誌 58(1)）。

## 追記（2026-12-01）：4クラスタの非公開の下書き（Claude が作成）

Work の負担を減らすため、Claude が PubMed の抄録（一部は PMC の全文）を確かめて、優先度の高いページの非公開の下書きを作った（19ページ）。**AI の下書きで、医学監修ではない**。中身はリポジトリに入れず、非公開 Drive の `Reference_Concepts_20261130` に保存した（2026-12-01）。

| ファイル | ページ | 原典 | 基準行 | 自動の論点 |
| --- | --- | --- | --- | --- |
| `Reference_Malnutrition_Bundle_20261201_v2.json`（旧版は説明欄に「置き換え済み」） | `malnutrition`・`malnutrition-glim`・`malnutrition-screening`・`malnutrition-espen-2015`・`malnutrition-mna-sf`・`malnutrition-mna-sf-2001`・`malnutrition-criteria-comparison` | 12 | 18 | 閾値未確認 6・原典照合待ち 6・利用条件 12 |
| `Reference_Dysphagia_Bundle_20261201.json` | `dysphagia`・`dysphagia-screening`・`dysphagia-diet-2021`・`dysphagia-severity`・`dysphagia-iddsi` | 5 | 3 | 利用条件 5 |
| `Reference_OralFunction_Bundle_20261201_v2.json`（旧版は説明欄に「置き換え済み」） | `oral-function`・`oral-hypofunction`・`oral-frailty`・`oral-frailty-vs-hypofunction`・`oral-ohat` | 4 | 12 | 閾値未確認 7・原典照合待ち 7・利用条件 4 |
| `Reference_CGA_Bundle_20261201.json` | `cga`・`cga-cognition` | 6 | 3 | 閾値未確認 3・原典照合待ち 3・利用条件 6 |

- 下書きの方針：抄録・全文で確かめた範囲だけを書き、確かめられない閾値は空欄（`not_accessible`）にして、監修の論点に回した。記憶から基準の値・コード名を補っていない
- MNA-SF 2009 の3区分は PMC の全文（CC BY-NC-ND 4.0 の記載）で確かめた。2001年の抄録と2009年の論文の表の注記で「正常」の区切りの書き方が食い違うことを監修の論点に入れた（値は非公開の下書きにだけ書く）
- **原典の本文が読めず、表を作れていないもの**（Work か本人の確認が必要）：学会分類2021 のコード表（PMC は PDF のみ）、GLIM の各閾値、口腔機能低下症の7項目の検査法と閾値、MoCA・MoCA-J・DASC-21 の区切りの点の向き
- **原典が未確認で作っていないページ**：`cga-cga7`・`cga-adl-iadl`（書誌のみ）・`cga-guideline-2024`、RSST・聖隷式・藤島グレード・FILS・DSS・HDS-R・Mini-Cog・OHAT-J（OHAT は原著の抄録で作成）
- 様式（MNA-SF・EAT-10・OF-5 の質問文・MMSE・MoCA）は転載していない。OF-5 の原典（Geriatr Gerontol Int 2024）は PMC の記載で CC BY 4.0 だが、利用の判断は人が行う
- 取込：`npm run import:reference -- <手元に置いた非公開ファイル>`。開発用の DB で4本とも取り込めること、作業台の目録の順に並ぶことを確かめた
- Work に頼みたいこと：上の「表を作れていないもの」の原典の確認（日本語の原典を含む）。下書きの文の書き直しは不要

## 追記（2026-12-01）：せん妄を制作対象に

目録の `delirium` を planned から制作対象にした（7ページ）。書誌は PubMed の ESummary で確かめた。

| ページ | 基準セット・版の名称 |
| --- | --- |
| `delirium`・`delirium-assessment`・`delirium-cam`／`delirium-4at`・`delirium-cam-vs-4at`／`delirium-cam-icu`・`delirium-3d-cam` | `cam-1990`：「CAM 1990」「CAM」、`cam-icu-2001`：「CAM-ICU」、`cam-3d-2014`：「3D-CAM」、`four-at-2014`：「4AT」 |

- CAM：Ann Intern Med 1990;113:941-8（PMID 2240918）
- CAM-ICU：JAMA 2001;286:2703-10（PMID 11730446）。CAM を人工呼吸中の ICU の患者向けに改変した別の尺度
- 3D-CAM：Ann Intern Med 2014;161:554-61（PMID 25329203）。CAM の判定の手順に沿った構造化面接
- 4AT：Age Ageing 2014;43:496-502（PMID 24590568、最初の検証）、BMC Med 2019;17:138（PMID 31337404、多施設の診断精度研究。筆頭著者は Shenkin）
- **確かめられなかった点**：NICE のせん妄のガイドライン（CG103）の版と更新日（この環境から nice.org.uk に届かない）、国内の指針（日本総合病院精神医学会など）の版、各尺度の日本語版の原典と利用条件
- 注意：CAM・CAM-ICU・3D-CAM の様式と訓練用資料は転載しない（利用条件は R04）。4AT は公式サイトの利用条件を確かめる
- 非公開の下書き：`Reference_Delirium_Bundle_20261201.json`（7ページ・原典5・基準行3、自動の論点は利用条件5）を非公開 Drive の `Reference_Concepts_20261130` に保存し、開発用 DB への取込を確かめた（2026-12-01、Claude。AI の下書きで医学監修ではない）。4AT の項目と点数の区分は PMC の全文（CC BY 3.0 の記載）、ほかは抄録で確かめた。2019年の研究と最初の検証で CAM の感度が大きく違うことを監修の論点に入れた（値は非公開の下書きにだけ書く）

## 追記（2026-12-01）：身体機能を制作対象に

目録の `physical-function` を planned から制作対象にした（5ページ：`physical-function`・`physical-function-sppb`・`physical-function-gait-speed`／`physical-function-tug`・`physical-function-grip`）。基準セットは `sppb-1994`（「SPPB」）と `tug-1991`（「TUG」「Timed Up & Go」）。書誌は PubMed の ESummary で確かめた。

- SPPB：J Gerontol 1994;49:M85-94（PMID 8126356）、障害の予測と歩行速度だけとの比較 J Gerontol A 2000;55:M221-31（PMID 10811152）
- TUG：J Am Geriatr Soc 1991;39:142-8（PMID 1991946）
- 歩行速度と生存：JAMA 2011;305:50-8（PMID 21205966）
- 握力の測定法のレビュー：Age Ageing 2011;40:423-9（PMID 21624928）
- 非公開の下書き：`Reference_PhysicalFunction_Bundle_20261201.json`（5ページ・原典5・基準行3（検査の条件だけ）、自動の論点は利用条件5）を非公開 Drive に保存し、開発用 DB への取込を確かめた（Claude。AI の下書きで医学監修ではない）。SPPB の 2000年の研究の点数の群は研究の中の比較の群で、診断の区切りの値として書いていない
- **確かめられなかった点**：SPPB の各検査の配点（抄録に合計の範囲の明記がない）、歩行速度の測定条件（距離・助走）、TUG の区切りの秒数の出典、日本で多い握力計（スメドレー式）の扱い

## 追記（2026-12-01）：薬剤・ポリファーマシーを制作対象に

目録の `medication` を planned から制作対象にした（10ページ）。基準セットは AGS Beers 基準 2012・2015・2019・2023（`beers-2012`〜`beers-2023`）と STOPP/START 第1〜3版（`stopp-start-v1`〜`v3`）。書誌は PubMed の ESummary で確かめた。

- Beers：2012 J Am Geriatr Soc 60:616-31（PMID 22376048）、2015 63:2227-46（26446832）、2019 67:674-694（30693946）、2023 71:2052-2081（37139824）
- STOPP/START：第1版 Int J Clin Pharmacol Ther 2008;46:72-83（18218287）、第2版 Age Ageing 2015;44:213-8（25324330）、第3版 Eur Geriatr Med 2023;14:625-632（37256475）
- 非公開の下書き：`Reference_Medication_Bundle_20261201.json`（8ページ・原典5・基準行1、自動の論点は利用条件5）を非公開 Drive に保存し、開発用 DB への取込を確かめた（Claude。AI の下書きで医学監修ではない）。基準の一覧（薬の名前と理由）は転載せず、作り方・対象・基準の数・改訂の概要だけを書いた。Beers 2012・2015 のページは下書きを作っていない
- **確かめられなかった点**：国内の指針（高齢者の安全な薬物療法ガイドライン）の版と書誌、AGS の管理より前の Beers 基準の版、STOPP/START 第3版の対象年齢、Beers の表の種類の構成（原著本文）
- 注意：「AGS Beers Criteria」は登録商標。名称の表記と、基準の表の転載の可否は人が確かめる

## 追記（2026-12-01）：転倒を制作対象に

目録の `falls` を planned から制作対象にした（4ページ：`falls`・`falls-risk-stratification`／`falls-guidelines-comparison`／`falls-ags-bgs-2010`）。基準セットは `wfg-2022`（「World Falls Guidelines 2022」「WFG 2022」）と `ags-bgs-2010`（「AGS/BGS 2010」）。両者は版の前後ではない別の指針として扱う。

- 世界転倒ガイドライン：Age Ageing 2022;51(9):afac205（PMID 36178003）。PMC の全文（CC BY-NC 4.0 の記載）で、リスクの層別化と歩行の評価の区切りを確かめた（値は非公開の下書きにだけ書く）
- AGS/BGS 2010 の要約：J Am Geriatr Soc 2011;59:148-57（PMID 21226685）。抄録は要約論文の紹介だけで、推奨の中身は未確認
- 非公開の下書き：`Reference_Falls_Bundle_20261201.json`（3ページ・原典2・基準行4、自動の論点は利用条件2）を非公開 Drive に保存し、開発用 DB への取込を確かめた（Claude。AI の下書きで医学監修ではない）。アルゴリズムの図は転載しない
- **確かめられなかった点**：国内の転倒予防の指針、AGS/BGS 2010 の推奨の中身、中リスクの定義の細部（本文の図）

**記録の方針（2026-12-01 に修正）**：この受け渡しには、基準の値・研究の結果の数値を書かない（未監修の実基準値は非公開の環境だけで扱う）。以前この文書に書いた値は取り除いた。
