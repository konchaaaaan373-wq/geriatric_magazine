import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  validateReview,
  reviewDecision,
  type QualityReview,
} from "../src/review.ts";
import type { ClinicalEvidence } from "../src/types.ts";
const data = JSON.parse(
  await readFile(
    new URL("../data/clinical-evidence.json", import.meta.url),
    "utf8",
  ),
) as ClinicalEvidence[];
const q = JSON.parse(
  await readFile(
    new URL("../data/quality-review.json", import.meta.url),
    "utf8",
  ),
) as QualityReview;
const articles = new Map<string, string>();
for (const a of q.articles)
  articles.set(
    a.path,
    await readFile(new URL("../" + a.path, import.meta.url), "utf8"),
  );
test("The review packet covers every actual study, metric and six current draft articles", () => {
  assert.deepEqual(validateReview(q, data, articles), []);
  assert.equal(
    q.evidence.reduce((n, r) => n + r.metric_reviews.length, 0),
    32,
  );
  assert.equal(reviewDecision(q, data, articles).can_publish, false);
});
test("Changing a number or article invalidates its previous review evidence", () => {
  const d = structuredClone(data);
  d[0]!.metrics[0]!.estimate = 1.07;
  assert.ok(validateReview(q, d, articles).some((x) => /Stale/.test(x)));
  const a = new Map(articles);
  a.set(
    q.articles[0]!.path,
    a.get(q.articles[0]!.path)! + "\nUnreviewed claim",
  );
  assert.ok(validateReview(q, data, a).some((x) => /Stale article/.test(x)));
});
test("A citing papers licence or a fabricated human approval cannot be carried across", () => {
  const r = structuredClone(q);
  r.evidence[0]!.rights.source_doi = "10.5555/unrelated-synthetic";
  r.articles[0]!.human_review.reviewer_id = "synthetic" as never;
  assert.ok(
    validateReview(r, data, articles).some((x) => /identity mismatch/.test(x)),
  );
  assert.ok(
    validateReview(r, data, articles).some((x) => /pending human/.test(x)),
  );
});
test("Known source disagreement, ordinal OR uncertainty and a resolved correction retain their meaning", () => {
  const r = structuredClone(q);
  r.evidence.find((x) => x.pmid === "32453368")!.metric_reviews[1]!.status =
    "matched_at_recorded_scope";
  assert.ok(
    validateReview(r, data, articles).some((x) => /discrepancy/.test(x)),
  );
  const bw = data.find((x) => x.identifiers.pmid === "42584791")!;
  assert.deepEqual(bw.metrics[0]!.ci95, [2.17, 109.63]);
  assert.match(bw.metrics[0]!.population, /58/);
  assert.match(bw.bias_and_limitations.join(" "), /Methods.*Table 1/);
  const sen = data.find((x) => x.identifiers.pmid === "32484850")!;
  assert.match(sen.integrity_check!.note, /56→40/);
  assert.match(sen.integrity_check!.note, /30日→12週/);
  assert.equal(sen.integrity_check!.status, "notice_requires_human_review");
});
