import { MetadataHttp } from "../src/http.ts";
import type { RequestObservation } from "../src/http.ts";
import { EuropePmc } from "../src/europepmc.ts";
import { topicQueries } from "../src/queries.ts";
import { atomicJson } from "../src/state.ts";
if (!process.argv.includes("--live")) throw new Error("Requires --live");
const observations: RequestObservation[] = [],
  cases: Record<string, unknown>[] = [];
const epmc = new EuropePmc(
  new MetadataHttp({
    live: true,
    allowedSources: ["europepmc"],
    maxRequests: 70,
    onObservation: (x) => observations.push(x),
  }),
);
async function check(name: string, fn: () => Promise<unknown>) {
  const t = performance.now();
  try {
    const value = await fn();
    cases.push({
      name,
      status: "passed",
      elapsed_ms: performance.now() - t,
      value,
    });
  } catch (e) {
    cases.push({
      name,
      status: "failed",
      error: e instanceof Error ? e.message : String(e),
    });
  }
  console.log(name, cases.at(-1)?.status);
  await save();
}
async function save() {
  await atomicJson("runtime/europepmc-recheck.json", {
    ran_at: new Date().toISOString(),
    reason:
      "Removed unsupported sort parameter; preserves initial failed experiment report",
    cases,
    observations,
  });
}
for (const [topic, q] of Object.entries(topicQueries))
  for (const days of [1, 7])
    await check(topic + ":new:" + days + "d", () =>
      epmc.count(
        q.europepmc,
        { from: days === 1 ? "2026-11-27" : "2026-11-21", to: "2026-11-27" },
        "created",
      ),
    );
await check("cga:new-or-modified:7d", () =>
  epmc.count(
    topicQueries.cga.europepmc,
    { from: "2026-11-21", to: "2026-11-27" },
    "both",
  ),
);
await check("cga:cursor-completeness", async () => {
  const r = await epmc.collect(
    topicQueries.cga.europepmc,
    { from: "2026-11-21", to: "2026-11-27" },
    { dateMode: "created", pageSize: 10, maxPages: 25 },
  );
  await atomicJson("runtime/live-pilot/epmc-metadata.json", r);
  return {
    advertised: r.advertised_count,
    retrieved: r.retrieved_count,
    pages: r.pages,
  };
});
