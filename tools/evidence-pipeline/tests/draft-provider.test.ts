import test from "node:test";
import assert from "node:assert/strict";
import { generateCandidate } from "../src/draft-provider.ts";
import type {
  DraftPort,
  PermittedSourcePacket,
} from "../src/draft-provider.ts";
test("Unlicensed/expired content cannot reach any interchangeable AI provider", async () => {
  let calls = 0;
  const provider: DraftPort = {
    generate: async () => {
      calls++;
      return {
        text: "SYNTHETIC DRAFT",
        model: "fixture",
        input_tokens: null,
        output_tokens: null,
      };
    },
  };
  const source: PermittedSourcePacket = {
    evidence_id: "synthetic",
    content_kind: "abstract",
    text: "SYNTHETIC ONLY",
    permission: {
      ai_processing: "not_assessed",
      basis_url: null,
      checked_on: "2026-11-01",
      valid_through: "2026-11-30",
    },
  };
  await assert.rejects(
    generateCandidate(provider, source, "clinician", "2026-11-28"),
    /permission/,
  );
  assert.equal(calls, 0);
  source.permission = {
    ...source.permission,
    ai_processing: "allowed",
    basis_url: "https://example.invalid/synthetic-permission",
  };
  await assert.rejects(
    generateCandidate(provider, source, "public", "2026-12-01"),
    /permission/,
  );
  assert.equal(calls, 0);
  const candidate = await generateCandidate(
    provider,
    source,
    "public",
    "2026-11-28",
  );
  assert.equal(candidate.state, "needs_human_review");
  assert.equal(candidate.human_reviewer_id, null);
  assert.equal(calls, 1);
});
