import test from "node:test";
import assert from "node:assert/strict";
import { planWindow } from "../src/planning.ts";
test("Missed days are caught up with an overlap, not skipped after a failed day", () => {
  assert.deepEqual(
    planWindow(
      "2026-01-01",
      "2026-11-27",
      "q",
      { query_hash: "q", successful_through: "2026-11-20" },
      7,
    ),
    { from: "2026-11-14", to: "2026-11-27" },
  );
});
test("Changed query requires backfill from the explicit baseline", () => {
  assert.deepEqual(
    planWindow("2026-11-01", "2026-11-27", "new", {
      query_hash: "old",
      successful_through: "2026-11-26",
    }),
    { from: "2026-11-01", to: "2026-11-27" },
  );
  assert.throws(
    () => planWindow("2026-11-01", "2026-11-27", "q", undefined, 0),
    /Overlap/,
  );
});
