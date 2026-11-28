import type { ClinicalEvidence } from "./types.ts";
import { formatMetric } from "./brief.ts";
import { validateEvidence } from "./validate.ts";
import { doi } from "./util.ts";
/** Matches PR #1 docs/data-spec.md §6 at a10c367. Does not write to its database. */
export interface CanonicalMapping {
  pmid: string;
  evidence_id: string;
  doi: string | null;
}
export interface InboxDraft {
  asset_id: string;
  asset_kind: "evidence_summary";
  audience: "professional";
  topic_id: string;
  title: string;
  dek: string;
  body: {
    sections: {
      heading: string;
      blocks: { type: "paragraphs"; text: string[] }[];
    }[];
    extra: Record<string, unknown>;
  };
  evidence: { evidence_id: string; role: "primary" }[];
  created_by: {
    kind: "ai";
    provider: "chatgpt-work";
    model: "not_recorded";
    inputs: string[];
  };
  claims: {
    text: string;
    evidence_id: string;
    locator: Record<string, unknown>;
  }[];
}
export function validateMapping(rows: CanonicalMapping[]) {
  if (!Array.isArray(rows))
    throw new Error("Canonical mapping must be an array");
  const pmids = new Set<string>(),
    ids = new Set<string>();
  for (const row of rows) {
    if (!/^\d+$/.test(row.pmid) || !/^GME-\d{6}$/.test(row.evidence_id))
      throw new Error(
        "Actual DB-exported PMID / GME identity mapping required",
      );
    if (pmids.has(row.pmid) || ids.has(row.evidence_id))
      throw new Error("Duplicate or contradictory canonical identity");
    pmids.add(row.pmid);
    ids.add(row.evidence_id);
  }
}
export function toClaudeInbox(
  e: ClinicalEvidence,
  mapping: CanonicalMapping[],
) {
  const errors = validateEvidence(e);
  if (errors.length) throw new Error(errors.join("; "));
  validateMapping(mapping);
  const row = mapping.find((x) => x.pmid === e.identifiers.pmid);
  if (!row)
    throw new Error(
      "Canonical GME ID is unresolved for PMID " +
        e.identifiers.pmid +
        "; no ID will be invented",
    );
  if (row.doi && doi(row.doi) !== doi(e.identifiers.doi))
    throw new Error("Canonical DOI conflicts with curated PMID");
  const claims: InboxDraft["claims"] = [];
  function section(
    heading: string,
    paragraphs: string[],
    locator: Record<string, unknown>,
  ) {
    for (const text of paragraphs)
      claims.push({
        text,
        evidence_id: row!.evidence_id,
        locator: { source_url: e.verification.source_url, ...locator },
      });
    return {
      heading,
      blocks: [{ type: "paragraphs" as const, text: paragraphs }],
    };
  }
  const sections = [
    section("研究の問い", [e.research_question, e.scientific_importance], {
      section: "Background / Objectives",
      statement_kind: "interpretation",
    }),
    section(
      "対象と比較",
      [
        e.study_design +
          "。" +
          e.population.sample_size +
          "人。" +
          e.population.age +
          "。" +
          e.population.frailty +
          "。" +
          e.population.comorbidities +
          "。" +
          e.population.setting,
        e.pico.intervention,
        e.pico.comparator,
      ],
      { section: "Methods / Participants" },
    ),
    ...e.metrics.map((m) =>
      section(
        m.label,
        [
          formatMetric(m) +
            "。" +
            m.comparison +
            "。" +
            m.population +
            "。" +
            m.timepoint +
            "。" +
            m.note,
        ],
        { section: m.source_locator },
      ),
    ),
    section(
      "どう読むか",
      [
        e.interpretation,
        ...e.bias_and_limitations,
        e.applicability_to_older_adults,
        e.practice_boundary,
      ],
      {
        section: "Methods / Results / Discussion",
        statement_kind: "interpretation",
      },
    ),
    section(
      "確認範囲",
      [
        e.verification.source_locator,
        e.integrity_check?.note ?? "Integrity not assessed",
        "AI補助による編集候補。人間の医学監修・公開権利の確認は未完。",
      ],
      { section: "Verification log", statement_kind: "interpretation" },
    ),
  ];
  const asset: InboxDraft = {
    asset_id: "work-summary-" + e.identifiers.pmid,
    asset_kind: "evidence_summary",
    audience: "professional",
    topic_id: e.topics[0]!,
    title: e.title_ja,
    dek: e.interpretation,
    body: {
      sections,
      extra: {
        work: {
          origin_evidence_id: e.evidence_id,
          canonical_spec_commit: "a10c367577439bb5a7e33c4740570a4da8e77a28",
          verification: e.verification,
          rights: e.rights,
          original_metrics: e.metrics,
          integrity: e.integrity_check,
          related_guideline_ids: e.related_guideline_ids ?? [],
        },
      },
    },
    evidence: [{ evidence_id: row.evidence_id, role: "primary" }],
    created_by: {
      kind: "ai",
      provider: "chatgpt-work",
      model: "not_recorded",
      inputs: [e.verification.scope, e.verification.source_url],
    },
    claims,
  };
  const warnings = e.metrics.flatMap((m, i) =>
    m.reported_interval
      ? [
          {
            code: "NONSTANDARD_INTERVAL_REQUIRES_SCHEMA_AGREEMENT",
            metric_index: i,
            detail:
              "Preserved as text and original_metrics; not coerced into OutcomeView 95% two-sided bounds.",
          },
        ]
      : [],
  );
  return { asset, warnings, publication_state: "draft_only" as const };
}
