import { test } from "vitest";
import assert from "node:assert/strict";
import {
  MetadataHttp,
  DeferredRetryError,
  retryAfterMs,
  safeUrl,
} from "../../pipeline/collect/http.ts";
import { FakeClock, json } from "./collect-helpers.ts";
import { assertPermission } from "../../pipeline/collect/sources.ts";
const u = () =>
  new URL(
    "https://api.crossref.org/works?mailto=secret%40example.test&api_key=PRIVATE",
  );
test("Network defaults fail closed and do not call fetch", async () => {
  let called = false;
  const h = new MetadataHttp({
    live: false,
    allowedSources: ["crossref"],
    fetcher: async () => {
      called = true;
      return json({});
    },
  });
  await assert.rejects(h.json("crossref", u()), /Network disabled/);
  assert.equal(called, false);
});
test("Only an enabled source and its exact origin are reachable", async () => {
  const h = new MetadataHttp({
    live: true,
    allowedSources: ["crossref"],
    clock: new FakeClock(),
  });
  await assert.rejects(
    h.text("pubmed", new URL("https://eutils.ncbi.nlm.nih.gov/x")),
    /Source is disabled/,
  );
  await assert.rejects(
    h.text("crossref", new URL("https://unapproved.example/")),
    /Unapproved/,
  );
});
test("Expired permission blocks the request", () => {
  assert.throws(
    () => assertPermission("pubmed", "2027-01-01T00:00:00Z"),
    /due for review/,
  );
});
test("429 respects Retry-After and retries a bounded number of times", async () => {
  const clock = new FakeClock();
  let n = 0;
  const observations: unknown[] = [];
  const h = new MetadataHttp({
    live: true,
    allowedSources: ["crossref"],
    clock,
    onObservation: (x) => observations.push(x),
    fetcher: async () =>
      ++n === 1 ? json({}, 429, { "Retry-After": "2" }) : json({ ok: true }),
  });
  assert.deepEqual(await h.json("crossref", u()), { ok: true });
  assert.equal(n, 2);
  assert.ok(clock.delays.includes(2000));
  assert.ok(!JSON.stringify(observations).includes("PRIVATE"));
  assert.ok(!JSON.stringify(observations).includes("secret%40"));
});
test("Long Retry-After defers rather than sleeping or retrying early", async () => {
  let n = 0;
  const h = new MetadataHttp({
    live: true,
    allowedSources: ["crossref"],
    clock: new FakeClock(),
    fetcher: async () => {
      n++;
      return json({}, 429, { "retry-after": "3600" });
    },
  });
  await assert.rejects(h.json("crossref", u()), DeferredRetryError);
  assert.equal(n, 1);
});
test("403 is not retried or bypassed", async () => {
  let n = 0;
  const h = new MetadataHttp({
    live: true,
    allowedSources: ["crossref"],
    clock: new FakeClock(),
    fetcher: async () => {
      n++;
      return json({}, 403);
    },
  });
  await assert.rejects(h.json("crossref", u()), /403/);
  assert.equal(n, 1);
});
test("Malformed JSON cannot be accepted as an empty successful page", async () => {
  const h = new MetadataHttp({
    live: true,
    allowedSources: ["crossref"],
    clock: new FakeClock(),
    fetcher: async () => new Response("not-json"),
  });
  await assert.rejects(h.json("crossref", u()), /Malformed JSON/);
});
test("Requests to one origin are serialized and rate limited", async () => {
  const clock = new FakeClock(),
    starts: number[] = [];
  const h = new MetadataHttp({
    live: true,
    allowedSources: ["crossref"],
    clock,
    fetcher: async () => {
      starts.push(clock.now());
      return json({});
    },
  });
  await Promise.all([
    h.json("crossref", u()),
    h.json("crossref", u()),
    h.json("crossref", u()),
  ]);
  assert.ok(starts[1]! - starts[0]! >= 1100);
  assert.ok(starts[2]! - starts[1]! >= 1100);
});
test("Request budget stops excessive work", async () => {
  const h = new MetadataHttp({
    live: true,
    allowedSources: ["crossref"],
    clock: new FakeClock(),
    maxRequests: 1,
    fetcher: async () => json({}),
  });
  await h.json("crossref", u());
  await assert.rejects(h.json("crossref", u()), /budget/);
});
test("Retry date and secret redaction are deterministic", () => {
  assert.equal(
    retryAfterMs(
      "Sat, 28 Nov 2026 01:00:03 GMT",
      Date.parse("2026-11-28T01:00:00Z"),
    ),
    3000,
  );
  assert.ok(!safeUrl(u().toString()).includes("PRIVATE"));
});
test("Oversized body is rejected before JSON parsing", async () => {
  const h = new MetadataHttp({
    live: true,
    allowedSources: ["crossref"],
    clock: new FakeClock(),
    fetcher: async () => new Response("x".repeat(12 * 1024 * 1024 + 1)),
  });
  await assert.rejects(h.text("crossref", u()), /byte budget/);
});
