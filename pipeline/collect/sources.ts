import type { SourceId, SourcePermission } from "./types.ts";

// Reviewed for small, metadata-only API experiments; not blanket content licences.
export const permissions: Record<SourceId, SourcePermission> = {
  pubmed: {
    source: "pubmed",
    checked_on: "2026-11-28",
    recheck_after: "2026-12-28",
    documentation: [
      "https://www.ncbi.nlm.nih.gov/sites/books/NBK25497/",
      "https://pubmed.ncbi.nlm.nih.gov/help/",
      "https://www.ncbi.nlm.nih.gov/home/about/policies/",
    ],
    metadata: "allowed",
    abstracts: "disabled",
    full_text: "disabled",
    public_content: "disabled",
  },
  crossref: {
    source: "crossref",
    checked_on: "2026-11-28",
    recheck_after: "2026-12-28",
    documentation: [
      "https://www.crossref.org/documentation/retrieve-metadata/",
      "https://www.crossref.org/documentation/retrieve-metadata/rest-api/access-and-authentication/",
    ],
    metadata: "allowed",
    abstracts: "disabled",
    full_text: "disabled",
    public_content: "disabled",
  },
  europepmc: {
    source: "europepmc",
    checked_on: "2026-11-28",
    recheck_after: "2026-12-28",
    documentation: [
      "https://europepmc.org/RestfulWebService",
      "https://dev.europepmc.org/Copyright",
      "https://groups.google.com/a/ebi.ac.uk/g/epmc-webservices/c/JShd-dbIIBE",
    ],
    metadata: "allowed",
    abstracts: "disabled",
    full_text: "disabled",
    public_content: "disabled",
  },
};
export const origins: Record<SourceId, string> = {
  pubmed: "https://eutils.ncbi.nlm.nih.gov",
  crossref: "https://api.crossref.org",
  europepmc: "https://www.ebi.ac.uk",
};
export const minimumInterval: Record<SourceId, number> = {
  pubmed: 450,
  crossref: 1100,
  europepmc: 600,
};
export function assertPermission(
  source: SourceId,
  now: string,
  permission = permissions[source],
): void {
  if (
    !permission ||
    permission.source !== source ||
    permission.metadata !== "allowed" ||
    now.slice(0, 10) < permission.checked_on ||
    now.slice(0, 10) >= permission.recheck_after
  ) {
    throw new Error("Metadata permission absent or due for review: " + source);
  }
}
