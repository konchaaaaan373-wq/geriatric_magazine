import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { toClaudeInbox } from "../src/claude-adapter.ts";
import type { ClinicalEvidence } from "../src/types.ts";
const data = JSON.parse(
  await readFile(
    new URL("../data/clinical-evidence.json", import.meta.url),
    "utf8",
  ),
) as ClinicalEvidence[];
const e = data.find((x) => x.identifiers.pmid === "32453368")!;
// GME-999999 is a synthetic test ID, never a delivered canonical assignment.
const mapping = [
  {
    pmid: e.identifiers.pmid!,
    evidence_id: "GME-999999",
    doi: e.identifiers.doi,
  },
];
test("Adapter refuses missing, duplicate, or contradictory canonical IDs", () => {
  assert.throws(() => toClaudeInbox(e, []), /no ID will be invented/);
  assert.throws(() => toClaudeInbox(e, [...mapping, ...mapping]), /Duplicate/);
  assert.throws(
    () =>
      toClaudeInbox(e, [
        { ...mapping[0]!, doi: "10.5555/CONTRADICTORY-FIXTURE" },
      ]),
    /conflicts/,
  );
});
test("Adapter follows current inbox shape while preserving AI status and nonstandard CI", () => {
  const r = toClaudeInbox(e, mapping);
  assert.equal(r.asset.audience, "professional");
  assert.equal(r.asset.created_by.kind, "ai");
  assert.equal(r.publication_state, "draft_only");
  assert.equal(r.asset.evidence[0]!.evidence_id, "GME-999999");
  assert.match(JSON.stringify(r.asset.body.sections), /97.5% 片側CI 0.92–∞/);
  assert.equal(
    r.warnings[0]!.code,
    "NONSTANDARD_INTERVAL_REQUIRES_SCHEMA_AGREEMENT",
  );
  assert.ok(
    r.asset.claims.every(
      (c) => c.evidence_id === "GME-999999" && c.locator.source_url,
    ),
  );
  assert.equal("human_approved" in r.asset, false);
});
