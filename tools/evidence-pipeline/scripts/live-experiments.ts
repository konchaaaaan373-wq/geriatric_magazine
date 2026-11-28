import { MetadataHttp } from "../src/http.ts";
import type { RequestObservation } from "../src/http.ts";
import { Pubmed } from "../src/pubmed.ts";
import { EuropePmc } from "../src/europepmc.ts";
import { Crossref } from "../src/crossref.ts";
import { topicQueries } from "../src/queries.ts";
import type { Topic } from "../src/queries.ts";
import {
  atomicJson,
  withRunLock,
  commitCollection,
  loadState,
  backupState,
  restoreState,
} from "../src/state.ts";
import { mergeRecords } from "../src/merge.ts";
import { asObject } from "../src/util.ts";
import { resolve, join } from "node:path";
import { mkdir, rm } from "node:fs/promises";
if (!process.argv.includes("--live"))
  throw new Error("One-shot live API experiments require --live");
const observations: RequestObservation[] = [],
  http = new MetadataHttp({
    live: true,
    allowedSources: ["pubmed", "europepmc", "crossref"],
    maxRequests: 200,
    onObservation: (x) => observations.push(x),
  });
const pubmed = new Pubmed(http),
  epmc = new EuropePmc(http),
  crossref = new Crossref(http);
const output = resolve(
  process.argv.find((x) => x.startsWith("--out="))?.slice(6) ??
    "runtime/live-experiments.json",
);
const base = resolve("runtime/live-pilot");
await mkdir(base, { recursive: true });
const report: {
  ran_at: string;
  kind: string;
  cases: Record<string, unknown>[];
  observations: RequestObservation[];
  notes: string[];
} = {
  ran_at: new Date().toISOString(),
  kind: "one-shot,metadata-only,no-production-schedule",
  cases: [],
  observations,
  notes: [
    "Date windows are provider calendar-date fields, not measured JST publication days.",
    "Counts are search hits/newly indexed records; not all relevant studies or publishable articles.",
    "The two database searches differ in indexing and syntax. Do not sum counts.",
    "Crossref is primarily enrichment/integrity; relevance search totals are not a topic census.",
  ],
};
async function check(name: string, fn: () => Promise<unknown>) {
  const start = performance.now();
  try {
    const value = await fn();
    report.cases.push({
      name,
      status: "passed",
      elapsed_ms: performance.now() - start,
      value,
    });
    console.log(name + ": passed");
  } catch (e) {
    report.cases.push({
      name,
      status: "failed",
      elapsed_ms: performance.now() - start,
      error: e instanceof Error ? e.message : String(e),
    });
    console.log(name + ": failed");
  }
  await atomicJson(output, report);
}
for (const source of ["pubmed", "europepmc"] as const)
  for (const topic of Object.keys(topicQueries) as Topic[])
    for (const days of [1, 7]) {
      const window = {
        from: days === 1 ? "2026-11-27" : "2026-11-21",
        to: "2026-11-27",
      };
      await check(source + ":" + topic + ":new-indexed:" + days + "d", () =>
        source === "pubmed"
          ? pubmed.count(topicQueries[topic].pubmed, window, "created")
          : epmc.count(topicQueries[topic].europepmc, window, "created"),
      );
    }
await check("pubmed:late-index-plus-modification-window", () =>
  pubmed.count(
    topicQueries.cga.pubmed,
    { from: "2026-11-21", to: "2026-11-27" },
    "both",
  ),
);
await check("europepmc:late-index-plus-modification-window", () =>
  epmc.count(
    topicQueries.cga.europepmc,
    { from: "2026-11-21", to: "2026-11-27" },
    "both",
  ),
);
await check("pubmed:live-complete-batches-and-idempotent-state", async () => {
  const window = { from: "2026-11-21", to: "2026-11-27" };
  const r = await pubmed.collect(topicQueries.cga.pubmed, window, {
    dateMode: "created",
    batchSize: 10,
  });
  const statePath = join(base, "pubmed-state.json");
  // Reuse an already collected result to test persistence without redundant provider requests.
  return withRunLock(base, async () => {
    const first = await commitCollection(
      statePath,
      r,
      window.to,
      "cga-created-v1",
    );
    const second = await commitCollection(
      statePath,
      r,
      window.to,
      "cga-created-v1",
    );
    if (second.new_records !== 0) throw new Error("Idempotence failed");
    const backup = join(base, "backup.json"),
      restore = join(base, "restored-state.json");
    await backupState(statePath, backup);
    await rm(restore, { force: true });
    await restoreState(backup, restore);
    const restored = await loadState(restore);
    if (restored.records.length !== first.state.records.length)
      throw new Error("Restore mismatch");
    return {
      advertised: r.advertised_count,
      retrieved: r.records.length,
      pages: r.pages,
      second_new_records: second.new_records,
      restored_records: restored.records.length,
    };
  });
});
await check("europepmc:live-complete-cursor-pages", async () => {
  const r = await epmc.collect(
    topicQueries.cga.europepmc,
    { from: "2026-11-21", to: "2026-11-27" },
    { dateMode: "created", pageSize: 10, maxPages: 20 },
  );
  await atomicJson(join(base, "epmc-metadata.json"), r);
  return {
    advertised: r.advertised_count,
    retrieved: r.records.length,
    pages: r.pages,
  };
});
await check("crossref:live-doi-enrichment", async () => {
  const r = await crossref.lookup("10.1001/jama.2020.4871");
  await atomicJson(join(base, "crossref-metadata.json"), r);
  return {
    doi: r.identifiers.doi,
    title: r.title_original,
    date: r.publication_date,
  };
});
await check("pubmed:live-known-retraction-is-quarantinable", async () => {
  const r = await pubmed.fetchIds(["9500320"]);
  if (!r.records[0]?.integrity_events.some((x) => x.kind === "retraction"))
    throw new Error("Known retraction marker was not captured");
  await atomicJson(join(base, "retraction-metadata.json"), r);
  return {
    pmid: r.records[0].identifiers.pmid,
    events: r.records[0].integrity_events,
  };
});
await check("crossref:bounded-cursor-availability", async () => {
  const w = { from: "2026-11-27", to: "2026-11-27" };
  const u = new URL("https://api.crossref.org/works");
  for (const [k, v] of Object.entries({
    filter:
      "type:journal-article,from-index-date:" +
      w.from +
      ",until-index-date:" +
      w.to +
      ",issn:0002-8614",
    query: "frailty",
    rows: "1",
    cursor: "*",
  }))
    u.searchParams.set(k, v);
  const o = asObject(await http.json("crossref", u)),
    m = asObject(o.message),
    total = Number(m["total-results"]);
  if (!Number.isInteger(total)) throw new Error("Invalid Crossref preflight");
  if (total > 20)
    return {
      total,
      collection: "not_run",
      reason: "Small pilot cap; no truncation presented as complete",
    };
  const r = await crossref.collect("frailty", w, {
    issn: "0002-8614",
    rows: 2,
    maxPages: 12,
  });
  await atomicJson(join(base, "crossref-cursor-metadata.json"), r);
  return {
    advertised: r.advertised_count,
    retrieved: r.records.length,
    pages: r.pages,
  };
});
await atomicJson(output, report);
console.log(
  JSON.stringify({
    report: output,
    cases: report.cases.length,
    passed: report.cases.filter((x) => x.status === "passed").length,
    requests: observations.length,
  }),
);
