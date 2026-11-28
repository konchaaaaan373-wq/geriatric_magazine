/** Synthetic fixtures for independent checks of Claude-owned code. No DB is connected. */
import test from "node:test";
import assert from "node:assert/strict";
import { formatEstimate } from "../../../src/lib/labels.ts";
import { loadModel } from "../../../pipeline/snapshot.ts";

test("Common formatter preserves a reported 97.5% level rather than rounding to 98%", () => {
  const s = formatEstimate({
    measure: "RR",
    value: 1,
    ci_low: 0.8,
    ci_high: 1.2,
    ci_level: 0.975,
    unit: null,
  });
  assert.match(s!, /97\.5%CI/);
  assert.doesNotMatch(s!, /98%CI/);
});

test("Common snapshot loader requires both verifier and verification time for a numeric outcome", async () => {
  const db = {
    query: async (sql: string) => {
      if (sql.includes("FROM records r"))
        return {
          rows: [
            {
              evidence_id: "GME-999999",
              title_original: "SYNTHETIC FIXTURE",
              ids: [],
              topics: [],
              pub_date: null,
              epub_date: null,
              authors: [],
              languages: [],
              publication_types: [],
              retracted: false,
              source_id: "DB-PUBMED",
              retrieved_at: "2026-11-28T00:00:00Z",
              content_hash: "synthetic",
            },
          ],
        };
      if (sql.includes("FROM outcomes"))
        return {
          rows: [
            {
              evidence_id: "GME-999999",
              name: "synthetic outcome",
              value: 1,
              ci_low: 0.8,
              ci_high: 1.2,
              ci_level: 0.95,
              verified_by: "synthetic-human-fixture",
              verified_at: null,
            },
          ],
        };
      if (sql.includes("count(*) AS n FROM identity_conflicts"))
        return { rows: [{ n: 0 }] };
      return { rows: [], rowCount: 0 };
    },
  } as unknown as Parameters<typeof loadModel>[0];
  const model = await loadModel(db);
  assert.equal(model.evidence[0]!.outcomes[0]!.human_verified, false);
});
