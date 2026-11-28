import type { ClinicalEvidence } from "./types.ts";
export interface SearchOptions {
  query?: string;
  topic?: string;
  fromYear?: number;
  limit?: number;
}
export const searchText = (s: string) =>
  s.normalize("NFKC").toLocaleLowerCase("ja").replace(/\s+/g, " ").trim();
export function evidenceIndex(records: ClinicalEvidence[]) {
  return records.map((record) => ({
    record,
    text: searchText(
      [
        record.title_original,
        record.title_ja,
        record.interpretation,
        ...record.topics,
        record.study_design,
        record.identifiers.pmid,
        record.identifiers.doi,
      ].join(" "),
    ),
  }));
}
export function searchEvidence(
  index: ReturnType<typeof evidenceIndex>,
  options: SearchOptions = {},
) {
  const terms = searchText(options.query ?? "")
    .split(" ")
    .filter(Boolean);
  const matches = index
    .filter(
      ({ record: r, text }) =>
        (!options.topic || r.topics.includes(options.topic)) &&
        (!options.fromYear || r.publication_year >= options.fromYear) &&
        terms.every((t) => text.includes(t)),
    )
    .map((x) => x.record)
    .sort(
      (a, b) =>
        b.publication_year - a.publication_year ||
        a.evidence_id.localeCompare(b.evidence_id),
    );
  return {
    total: matches.length,
    records: matches.slice(0, options.limit ?? matches.length),
  };
}
