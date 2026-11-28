import { digest } from "./util.ts";
import type { MetadataRecord } from "./types.ts";
import { semanticRecord } from "./merge.ts";
export interface EditorialAsset {
  asset_id: string;
  version: number;
  audience: "clinician" | "public";
  language: string;
  title: string;
  body_markdown: string;
  evidence_ids: string[];
  rights: "needs_review" | "allowed";
  review: {
    state: "needs_review" | "approved";
    reviewer_id: string | null;
    content_sha256: string | null;
    evidence_sha256: Record<string, string> | null;
  };
}
export interface TrustedReviewer {
  id: string;
  kind: "human";
  active: boolean;
}
export interface PublicAsset {
  asset_id: string;
  version: number;
  audience: string;
  language: string;
  title: string;
  body_markdown: string;
  evidence_ids: string[];
}
export interface PublicationManifest {
  schema_version: "work-publication/1";
  sha256: string;
  assets: PublicAsset[];
  blocked: string[];
}
export function assetContentHash(asset: EditorialAsset): string {
  return digest({
    asset_id: asset.asset_id,
    version: asset.version,
    audience: asset.audience,
    language: asset.language,
    title: asset.title,
    body_markdown: asset.body_markdown,
    evidence_ids: [...asset.evidence_ids].sort(),
  });
}
export function publicationPlan(
  assets: EditorialAsset[],
  records: MetadataRecord[],
  trusted: TrustedReviewer[],
  previousHash: string | null,
): {
  manifest: PublicationManifest;
  should_build: boolean;
  reasons: Record<string, string>;
} {
  const humanIds = new Set(
    trusted.filter((x) => x.active && x.kind === "human").map((x) => x.id),
  );
  const byId = new Map<string, MetadataRecord>();
  for (const r of records)
    for (const id of [r.record_id, ...r.aliases]) byId.set(id, r);
  const affected = new Set<string>();
  for (const r of records)
    for (const event of r.integrity_events) {
      const target = event.target;
      const candidates = records.filter(
        (x) =>
          (target.pmid && x.identifiers.pmid === target.pmid) ||
          (target.doi && x.identifiers.doi === target.doi) ||
          (target.pmcid && x.identifiers.pmcid === target.pmcid),
      );
      for (const x of candidates.length ? candidates : [r])
        for (const id of [x.record_id, ...x.aliases]) affected.add(id);
    }
  const published: PublicAsset[] = [],
    blocked: string[] = [],
    reasons: Record<string, string> = {};
  const ids = new Set<string>();
  for (const a of assets) {
    if (ids.has(a.asset_id)) throw new Error("Duplicate asset identity");
    ids.add(a.asset_id);
    let reason: string | null = null;
    if (
      a.review.state !== "approved" ||
      !a.review.reviewer_id ||
      !humanIds.has(a.review.reviewer_id)
    )
      reason =
        "Human approval is absent or reviewer is not in the trusted registry";
    else if (a.review.content_sha256 !== assetContentHash(a))
      reason = "Content changed after approval";
    else if (a.rights !== "allowed")
      reason = "Publication rights are not approved";
    else if (
      !a.evidence_ids.length ||
      a.evidence_ids.some((id) => !byId.has(id))
    )
      reason = "Missing evidence dependency";
    else if (a.evidence_ids.some((id) => affected.has(id)))
      reason = "Source integrity event requires recheck";
    else if (
      a.evidence_ids.some(
        (id) =>
          a.review.evidence_sha256?.[id] !==
          digest(semanticRecord(byId.get(id)!)),
      )
    )
      reason = "Evidence changed after approval";
    if (reason) {
      blocked.push(a.asset_id);
      reasons[a.asset_id] = reason;
      continue;
    }
    published.push({
      asset_id: a.asset_id,
      version: a.version,
      audience: a.audience,
      language: a.language,
      title: a.title,
      body_markdown: a.body_markdown,
      evidence_ids: [...a.evidence_ids].sort(),
    });
  }
  published.sort((a, b) => a.asset_id.localeCompare(b.asset_id));
  const hash = digest({
    schema_version: "work-publication/1",
    assets: published,
  });
  return {
    manifest: {
      schema_version: "work-publication/1",
      sha256: hash,
      assets: published,
      blocked: blocked.sort(),
    },
    should_build: hash !== previousHash,
    reasons,
  };
}
export function safeRollback(
  previousAssets: EditorialAsset[],
  currentRecords: MetadataRecord[],
  trusted: TrustedReviewer[],
  deployedHash: string | null,
) {
  // Always reapply CURRENT integrity gates, never blindly restore an old public snapshot.
  return publicationPlan(previousAssets, currentRecords, trusted, deployedHash);
}
