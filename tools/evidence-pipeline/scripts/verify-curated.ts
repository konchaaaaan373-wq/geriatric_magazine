import { readFile } from "node:fs/promises";
import { Pubmed } from "../src/pubmed.ts";
import { Crossref } from "../src/crossref.ts";
import { MetadataHttp } from "../src/http.ts";
import type { RequestObservation } from "../src/http.ts";
import type { ClinicalEvidence } from "../src/types.ts";
import { mergeRecords } from "../src/merge.ts";
import { atomicJson } from "../src/state.ts";
if (!process.argv.includes("--live"))
  throw new Error("Requires an explicit one-shot --live");
const evidence = JSON.parse(
  await readFile("data/clinical-evidence.json", "utf8"),
) as ClinicalEvidence[];
const observations: RequestObservation[] = [],
  http = new MetadataHttp({
    live: true,
    allowedSources: ["pubmed", "crossref"],
    maxRequests: 65,
    onObservation: (x) => observations.push(x),
  });
const r = await new Pubmed(http).fetchIds(
  evidence.map((e) => e.identifiers.pmid!),
);
const discrepancies: string[] = [],
  crossrefChecks: Record<string, unknown>[] = [];
const records = [...r.records];
for (const e of evidence) {
  const source = r.records.find(
    (x) => x.identifiers.pmid === e.identifiers.pmid,
  );
  if (!source || source.identifiers.doi !== e.identifiers.doi?.toLowerCase())
    discrepancies.push(e.evidence_id + ": PMID/DOI mismatch");
  try {
    const cr = await new Crossref(http).lookup(e.identifiers.doi!);
    records.push(cr);
    crossrefChecks.push({
      evidence_id: e.evidence_id,
      status: "passed",
      doi: cr.identifiers.doi,
      integrity_events: cr.integrity_events,
    });
  } catch (err) {
    crossrefChecks.push({
      evidence_id: e.evidence_id,
      status: "failed",
      error: err instanceof Error ? err.message : String(err),
    });
  }
  console.log(e.evidence_id, crossrefChecks.at(-1)?.status);
}
const merged = mergeRecords(records);
await atomicJson("data/curated-metadata.json", merged.records);
await atomicJson("runtime/curated-verification.json", {
  checked_at: new Date().toISOString(),
  papers: evidence.length,
  pubmed_records: r.records.length,
  crossref_checks: crossrefChecks,
  identifier_discrepancies: discrepancies,
  merge_conflicts: merged.conflicts,
  normalized_records: merged.records.length,
  observations,
  note: "Bibliographic and integrity checks only. Effect estimates are manually curated and require human review; full text and abstracts are not stored by connectors.",
});
if (discrepancies.length || merged.conflicts.length) process.exitCode = 1;
