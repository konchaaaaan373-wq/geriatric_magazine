import { readFile, mkdir, writeFile, rm, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { evidenceIndex, searchEvidence } from "../src/search.ts";
import { mergeRecords } from "../src/merge.ts";
import { emptyRecord } from "../src/util.ts";
import {
  commitCollection,
  backupState,
  restoreState,
  loadState,
} from "../src/state.ts";
import type { ClinicalEvidence, PageResult } from "../src/types.ts";
const data = JSON.parse(
    await readFile("data/clinical-evidence.json", "utf8"),
  ) as ClinicalEvidence[],
  results = [];
const quantile = (xs: number[], p: number) =>
  [...xs].sort((a, b) => a - b)[
    Math.min(xs.length - 1, Math.floor(xs.length * p))
  ]!;
for (const size of [20, 1000, 10000, 50000]) {
  const rows =
    size === 20
      ? data
      : Array.from({ length: size }, (_, i) => ({
          ...data[i % data.length]!,
          evidence_id: "SYNTHETIC-" + i,
        }));
  let t = performance.now();
  const index = evidenceIndex(rows);
  const indexMs = performance.now() - t;
  const times = [];
  for (let i = 0; i < 100; i++) {
    t = performance.now();
    searchEvidence(index, {
      query: i % 2 ? "運動" : "CGA",
      topic: i % 3 ? "" : "frailty",
      limit: 30,
    });
    times.push(performance.now() - t);
  }
  const metadata = Array.from({ length: size }, (_, i) => {
    const m = emptyRecord(
      "pubmed",
      "synthetic-" + i,
      "2026-11-28T00:00:00Z",
      "https://example.invalid/synthetic",
    );
    m.title_original = "SYNTHETIC BENCHMARK ONLY " + i;
    return m;
  });
  t = performance.now();
  const merged = mergeRecords([
    ...metadata,
    ...metadata.slice(0, Math.floor(size / 10)),
  ]);
  const mergeMs = performance.now() - t;
  const serialized = JSON.stringify(
    rows.map((x) => ({
      id: x.evidence_id,
      title: x.title_ja,
      year: x.publication_year,
      topics: x.topics,
      summary: x.interpretation,
    })),
  );
  results.push({
    records: size,
    data_kind:
      size === 20
        ? "real_pending_review"
        : "synthetic_repetitions_for_scale_only",
    index_ms: indexMs,
    search_p50_ms: quantile(times, 0.5),
    search_p95_ms: quantile(times, 0.95),
    search_iterations: 100,
    merge_plus_10pct_duplicates_ms: mergeMs,
    merged_records: merged.records.length,
    index_json_bytes: Buffer.byteLength(serialized),
    index_gzip_bytes: gzipSync(serialized).length,
  });
  console.log(JSON.stringify(results.at(-1)));
}
const dir = await mkdtemp(join(tmpdir(), "gm-benchmark-"));
let recovery;
try {
  const records = data.map((e) => {
    const m = emptyRecord(
      "pubmed",
      e.identifiers.pmid!,
      new Date().toISOString(),
      "https://pubmed.ncbi.nlm.nih.gov/" + e.identifiers.pmid + "/",
    );
    m.identifiers = e.identifiers;
    m.title_original = e.title_original;
    return m;
  });
  const r: PageResult = {
    source: "pubmed",
    records,
    advertised_count: 20,
    retrieved_count: 20,
    complete: true,
    query: "curated20",
    query_translation: null,
    checked_at: new Date().toISOString(),
    pages: 1,
  };
  let t = performance.now();
  await commitCollection(join(dir, "state.json"), r, "2026-11-27", "curated");
  const commitMs = performance.now() - t;
  t = performance.now();
  await backupState(join(dir, "state.json"), join(dir, "backup.json"));
  await restoreState(join(dir, "backup.json"), join(dir, "restored.json"));
  recovery = {
    records: (await loadState(join(dir, "restored.json"))).records.length,
    commit_ms: commitMs,
    backup_and_restore_ms: performance.now() - t,
  };
} finally {
  await rm(dir, { force: true, recursive: true });
}
await mkdir("runtime", { recursive: true });
await writeFile(
  "runtime/pipeline-benchmark.json",
  JSON.stringify(
    {
      ran_at: new Date().toISOString(),
      node: process.version,
      platform: process.platform,
      architecture: process.arch,
      results,
      recovery,
      limitations: [
        "Node process timing, not mobile browser timing.",
        "Synthetic repetitions compress unusually well; gzip sizes are lower bounds for a diverse corpus.",
        "One environment, warm search repetitions, no production traffic or external database.",
      ],
    },
    null,
    2,
  ),
);
