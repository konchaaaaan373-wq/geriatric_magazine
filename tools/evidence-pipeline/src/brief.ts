import type { ClinicalEvidence, Metric } from "./types.ts";
export function formatMetric(m: Metric): string {
  let interval = m.ci95 ? " (95%CI " + m.ci95[0] + "–" + m.ci95[1] + ")" : "";
  if (m.reported_interval) {
    const i = m.reported_interval;
    interval =
      " (" +
      i.confidence_level +
      "% " +
      (i.side === "two_sided" ? "両側" : "片側") +
      "CI " +
      (i.lower_unbounded ? "−∞" : i.lower) +
      "–" +
      (i.upper_unbounded ? "∞" : i.upper) +
      ")";
  }
  return m.measure + " " + m.estimate + (m.unit ? " " + m.unit : "") + interval;
}
export function renderBrief(e: ClinicalEvidence): string {
  return (
    `---\nevidence_id: ${e.evidence_id}\nstatus: needs_human_review\nhuman_reviewer_id: null\n---\n# ${e.title_ja}\n\n**編集候補・人間の監修待ち。** ${e.verification.scope === "full_text_checked" ? "本文の指定範囲を確認" : "原著抄録のみ確認"}。\n\n${e.research_question}\n\n${e.scientific_importance}\n\n## 対象と方法\n\n${e.study_design}。${e.population.sample_size}人。${e.population.age}。${e.population.frailty}。${e.population.comorbidities}。${e.population.setting}。\n\n介入：${e.pico.intervention}\n\n比較：${e.pico.comparator}\n\n## 数値と出典位置\n\n` +
    e.metrics
      .map(
        (m) =>
          `- **${m.label}**：${formatMetric(m)}。比較 ${m.comparison}、対象 ${m.population}、時点 ${m.timepoint}。${m.note} [根拠](${m.source_ref})（${m.source_locator}）`,
      )
      .join("\n") +
    `\n\n## 解釈\n\n${e.interpretation}\n\n` +
    e.bias_and_limitations.map((x) => "- " + x).join("\n") +
    `\n\n外的妥当性：${e.applicability_to_older_adults}\n\n実践との境界：${e.practice_boundary}\n\n## 確認記録\n\n${e.verification.source_locator}\n\nAI補助による原文照合。人間の監修、正式なRoB評価・GRADE評価は未実施。原文抄録・図表は転載していない。\n\n訂正・版関係：${e.integrity_check?.note ?? "未確認"}\n\n[PubMed](https://pubmed.ncbi.nlm.nih.gov/${e.identifiers.pmid}/) / [DOI](https://doi.org/${e.identifiers.doi})\n`
  );
}
