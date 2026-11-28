import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { validateEvidence, validateMetric } from "../src/validate.ts";
import { evidenceIndex, searchEvidence } from "../src/search.ts";
import type { ClinicalEvidence } from "../src/types.ts";
import { formatMetric } from "../src/brief.ts";
const data = JSON.parse(
  await readFile(
    new URL("../data/clinical-evidence.json", import.meta.url),
    "utf8",
  ),
) as ClinicalEvidence[];
test("All 20 real drafts retain numeric provenance and pending human review", () => {
  assert.equal(data.length, 20);
  for (const r of data)
    assert.deepEqual(validateEvidence(r), [], r.evidence_id);
  assert.equal(
    data.filter((r) => r.verification.scope === "full_text_checked").length,
    1,
  );
});
test("OPTiMISE noninferiority interval cannot silently become a two-sided 95% CI", () => {
  const m = data.find((r) => r.identifiers.pmid === "32453368")!.metrics[0]!;
  assert.equal(m.ci95, null);
  assert.equal(m.reported_interval!.confidence_level, 97.5);
  assert.equal(m.reported_interval!.upper_unbounded, true);
  assert.ok(
    validateMetric({ ...m, ci95: [0.92, 1.05] }).some((s) =>
      s.includes("relabelled"),
    ),
  );
  assert.match(formatMetric(m), /97.5% 片側CI 0.92–∞/);
  assert.doesNotMatch(formatMetric(m), /95%CI/);
});
test("Known correction notices remain explicit and unreleased", () => {
  for (const pmid of ["34257088", "32484850"]) {
    const e = data.find((r) => r.identifiers.pmid === pmid)!;
    assert.equal(e.integrity_check?.status, "notice_requires_human_review");
    assert.ok(e.integrity_check?.notice_urls.length);
    assert.equal(e.verification.human_approved_at, null);
  }
});
test("Search combines Japanese terms, topic, year, zero results, and stable limits", () => {
  const index = evidenceIndex(data);
  assert.equal(searchEvidence(index, { topic: "cga" }).total, 5);
  assert.equal(
    searchEvidence(index, { query: "ＯＰＴｉＭＩＳＥ", topic: "polypharmacy" })
      .total,
    2,
  );
  assert.equal(
    searchEvidence(index, { topic: "frailty", fromYear: 2026 }).total,
    2,
  );
  assert.equal(searchEvidence(index, { query: "存在しない語XYZ" }).total, 0);
  assert.equal(searchEvidence(index, { limit: 3 }).records.length, 3);
  assert.equal(searchEvidence(index, {}).total, 20);
});
test("Malformed numbers and inconsistent intervals are rejected", () => {
  const m = data[0]!.metrics[0]!;
  assert.ok(validateMetric({ ...m, estimate: NaN }).length);
  assert.ok(validateMetric({ ...m, ci95: [2, 1] }).length);
  assert.ok(validateMetric(null as any).length);
});
