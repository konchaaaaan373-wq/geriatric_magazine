import type { ClinicalEvidence, Metric } from "./work-types.ts";
import { doi, numericId, asObject } from "../collect/util.ts";
export function validateMetric(m: Metric): string[] {
  const errors: string[] = [];
  if (!m || typeof m !== "object") return ["Malformed metric"];
  if (!Number.isFinite(m.estimate)) errors.push("Non-finite effect estimate");
  if (!m.source_ref || !m.source_locator)
    errors.push("Numeric provenance missing");
  if (!m.population || !m.comparison || !m.timepoint)
    errors.push("Numeric interpretation context missing");
  if (
    m.ci95 &&
    (!Array.isArray(m.ci95) ||
      m.ci95.length !== 2 ||
      !m.ci95.every(Number.isFinite) ||
      m.ci95[0] > m.ci95[1] ||
      m.estimate < m.ci95[0] ||
      m.estimate > m.ci95[1])
  )
    errors.push("Inconsistent 95% confidence interval");
  if (
    ["RR", "HR", "OR", "IRR", "rate_ratio", "sHR"].includes(m.measure) &&
    (m.estimate <= 0 || (m.ci95 && m.ci95[0] <= 0))
  )
    errors.push("Ratio measure must be positive");
  if (
    m.measure === "proportion" &&
    (m.estimate < 0 || m.estimate > (m.unit === "%" ? 100 : 1))
  )
    errors.push("Proportion outside its unit range");
  if (m.reported_interval) {
    const i = m.reported_interval;
    if (m.ci95 !== null)
      errors.push(
        "Nonstandard interval must not be relabelled as two-sided 95% CI",
      );
    if (
      !Number.isFinite(i.confidence_level) ||
      i.confidence_level <= 0 ||
      i.confidence_level >= 100
    )
      errors.push("Invalid reported confidence level");
    if (
      (i.lower === null) !== i.lower_unbounded ||
      (i.upper === null) !== i.upper_unbounded ||
      (i.lower !== null &&
        (!Number.isFinite(i.lower) || i.lower > m.estimate)) ||
      (i.upper !== null && (!Number.isFinite(i.upper) || i.upper < m.estimate))
    )
      errors.push("Invalid reported interval bounds");
  }
  return errors;
}
export function validateEvidence(input: unknown): string[] {
  const o = asObject(input),
    errors: string[] = [];
  if (o.schema_version !== "work-clinical/1")
    errors.push("Unknown clinical schema");
  const e = input as ClinicalEvidence;
  for (const k of [
    "evidence_id",
    "title_original",
    "title_ja",
    "journal",
    "study_design",
    "research_question",
    "scientific_importance",
    "interpretation",
    "applicability_to_older_adults",
    "practice_boundary",
  ] as const) {
    if (typeof e[k] !== "string" || !e[k].trim())
      errors.push("Required field: " + k);
  }
  if (
    !e.identifiers ||
    (!numericId(e.identifiers.pmid) && !doi(e.identifiers.doi))
  )
    errors.push("No valid PMID/DOI");
  if (e.identifiers?.doi && !doi(e.identifiers.doi)) errors.push("Invalid DOI");
  // 参加者数は 1 以上の整数。記載がないときだけ null とし、理由（sample_size_note）を必須にする（研究数などで代用しない）
  if (!e.population) errors.push("Invalid sample size");
  else if (e.population.sample_size === null) {
    if (typeof e.population.sample_size_note !== "string" || !e.population.sample_size_note.trim())
      errors.push("Sample size is null without sample_size_note");
  } else if (!Number.isInteger(e.population.sample_size) || e.population.sample_size < 1)
    errors.push("Invalid sample size");
  for (const k of ["age", "frailty", "comorbidities", "setting"] as const)
    if (typeof e.population?.[k] !== "string" || !e.population[k].trim())
      errors.push("Population field absent: " + k);
  for (const k of ["population", "intervention", "comparator"] as const)
    if (typeof e.pico?.[k] !== "string" || !e.pico[k].trim())
      errors.push("PICO field absent: " + k);
  if (!Array.isArray(e.pico?.outcomes) || !e.pico.outcomes.length)
    errors.push("PICO outcomes absent");
  if (!Array.isArray(e.topics) || !e.topics.length) errors.push("Topic absent");
  if (
    !Number.isInteger(e.publication_year) ||
    e.publication_year < 1900 ||
    e.publication_year > 2100
  )
    errors.push("Publication year absent/invalid");
  // 効果量は1つ以上。原著に数値がないときだけ [] とし、理由（metrics_note）を必須にする
  if (!Array.isArray(e.metrics)) errors.push("Missing outcome metric");
  else if (!e.metrics.length) {
    if (typeof e.metrics_note !== "string" || !e.metrics_note.trim())
      errors.push("Missing outcome metric");
  } else
    for (const m of e.metrics)
      errors.push(...validateMetric(m).map((s) => e.evidence_id + ": " + s));
  if (
    !e.verification?.source_url ||
    !e.verification.source_locator ||
    !e.verification.checked_at
  )
    errors.push("Source verification not traceable");
  for (const url of [
    e.verification?.source_url,
    ...(Array.isArray(e.metrics) ? e.metrics.map((x) => x?.source_ref) : []),
  ]) {
    try {
      if (new URL(url ?? "").protocol !== "https:")
        errors.push("Source URL must use HTTPS");
    } catch {
      errors.push("Invalid source URL");
    }
  }
  if (
    e.verification?.human_reviewer_id !== null ||
    e.verification?.human_approved_at !== null ||
    e.editorial_state !== "needs_human_review"
  )
    errors.push("Research drafts must remain pending human review");
  if (
    e.rights?.abstract_reproduced !== false ||
    e.rights?.figure_reproduced !== false
  )
    errors.push("Unapproved source reproduction");
  if (!Array.isArray(e.bias_and_limitations) || !e.bias_and_limitations.length)
    errors.push("Missing limitations");
  return errors;
}
