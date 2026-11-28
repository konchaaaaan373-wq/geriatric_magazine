import { parseArgs } from "node:util";
import { mkdir, readFile } from "node:fs/promises";
import { resolve, dirname, join } from "node:path";
import { MetadataHttp } from "./http.ts";
import { Pubmed } from "./pubmed.ts";
import { EuropePmc } from "./europepmc.ts";
import { Crossref } from "./crossref.ts";
import { getTopic, topicQueries } from "./queries.ts";
import { atomicJson, commitCollection, withRunLock } from "./state.ts";
import { mergeRecords } from "./merge.ts";
import type { PageResult, SourceId } from "./types.ts";
import { fileURLToPath } from "node:url";
export async function main(args = process.argv.slice(2)): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      source: { type: "string" },
      topic: { type: "string" },
      from: { type: "string" },
      to: { type: "string" },
      live: { type: "boolean", default: false },
      command: { type: "string", default: "count" },
      out: { type: "string", default: "runtime/result.json" },
      state: { type: "string", default: "runtime/state.json" },
      doi: { type: "string" },
      ids: { type: "string" },
      "page-size": { type: "string", default: "100" },
      "date-mode": { type: "string", default: "both" },
    },
  });
  const source = values.source;
  if (source !== "pubmed" && source !== "crossref" && source !== "europepmc")
    throw new Error("Choose --source pubmed|crossref|europepmc");
  if (!values.live)
    throw new Error(
      "Network is off. --live explicitly enables this one-shot run; no schedule is installed.",
    );
  const observations: unknown[] = [],
    http = new MetadataHttp({
      live: true,
      allowedSources: [source],
      onObservation: (o) => observations.push(o),
    });
  const out = resolve(values.out),
    pageSize = Number(values["page-size"]);
  const mode = values["date-mode"];
  if (!["created", "modified", "both"].includes(mode))
    throw new Error("Invalid date mode");
  let output: unknown;
  if (values.command === "lookup") {
    if (source === "crossref" && values.doi)
      output = await new Crossref(http).lookup(values.doi);
    else if (source === "pubmed" && values.ids)
      output = await new Pubmed(http).fetchIds(values.ids.split(","), pageSize);
    else throw new Error("lookup requires Crossref --doi or PubMed --ids");
  } else {
    if (!values.from || !values.to || !values.topic)
      throw new Error("Date-bounded run requires --from --to --topic");
    const topic = getTopic(values.topic),
      window = { from: values.from, to: values.to };
    const q =
      source === "pubmed"
        ? topicQueries[topic].pubmed
        : source === "europepmc"
          ? topicQueries[topic].europepmc
          : topic;
    if (values.command === "count") {
      if (source === "crossref")
        throw new Error(
          "Crossref relevance query counts are not a validated topic/new-paper census; use DOI enrichment",
        );
      output =
        source === "pubmed"
          ? await new Pubmed(http).count(
              q,
              window,
              mode as "created" | "modified" | "both",
            )
          : await new EuropePmc(http).count(
              q,
              window,
              mode as "created" | "modified" | "both",
            );
    } else if (values.command === "collect") {
      await mkdir(dirname(resolve(values.state)), { recursive: true });
      output = await withRunLock(dirname(resolve(values.state)), async () => {
        const r: PageResult =
          source === "pubmed"
            ? await new Pubmed(http).collect(q, window, {
                batchSize: pageSize,
                dateMode: mode as "created" | "modified" | "both",
              })
            : source === "europepmc"
              ? await new EuropePmc(http).collect(q, window, {
                  pageSize,
                  dateMode: mode as "created" | "modified" | "both",
                })
              : await new Crossref(http).collect(q, window, {
                  rows: pageSize,
                  maxPages: 10,
                });
        const committed = await commitCollection(
          resolve(values.state),
          r,
          window.to,
          topic + ":" + q + ":" + mode,
        );
        return {
          run: r,
          commit: {
            new_records: committed.new_records,
            changed_records: committed.changed_records,
            total_records: committed.state.records.length,
          },
        };
      });
    } else throw new Error("Unknown command");
  }
  await atomicJson(out, {
    ran_at: new Date().toISOString(),
    source,
    result: output,
    http_observations: observations,
  });
  console.log(
    JSON.stringify({
      saved: out,
      requests: observations.length,
      source,
      command: values.command,
    }),
  );
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : "Run failed");
    process.exitCode = 1;
  });
}
