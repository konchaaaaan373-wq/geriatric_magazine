import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mergeRecords, semanticRecord } from "../src/merge.ts";
import {
  commitCollection,
  loadState,
  withRunLock,
  backupState,
  restoreState,
} from "../src/state.ts";
import {
  publicationPlan,
  assetContentHash,
  safeRollback,
} from "../src/publication.ts";
import type { EditorialAsset } from "../src/publication.ts";
import type { MetadataRecord, PageResult } from "../src/types.ts";
import { digest } from "../src/util.ts";
import { fixture, NOW } from "./helpers.ts";
const result = (records: MetadataRecord[]): PageResult => ({
  source: "pubmed",
  records,
  advertised_count: records.length,
  retrieved_count: records.length,
  complete: true,
  query: "fixture",
  query_translation: null,
  checked_at: NOW,
  pages: 1,
});
const trusted = [
  { id: "test-authenticated-human", kind: "human" as const, active: true },
]; // Synthetic test identity; never a real reviewer.
function approved(record: MetadataRecord): EditorialAsset {
  const a: EditorialAsset = {
    asset_id: "fixture-asset",
    version: 1,
    audience: "clinician",
    language: "ja",
    title: "Synthetic publication fixture",
    body_markdown: "Fixture only",
    evidence_ids: [record.record_id],
    rights: "allowed",
    review: {
      state: "approved",
      reviewer_id: trusted[0]!.id,
      content_sha256: null,
      evidence_sha256: { [record.record_id]: digest(semanticRecord(record)) },
    },
  };
  a.review.content_sha256 = assetContentHash(a);
  return a;
}
test("Cross-source deduplication uses identifiers and preserves provenance", () => {
  const a = fixture("1");
  a.identifiers.doi = "10.5555/same";
  const b = fixture("1");
  b.record_id = "crossref:10.5555/same";
  b.identifiers.pmid = null;
  b.identifiers.doi = "10.5555/same";
  b.sources = [
    { ...b.sources[0]!, provider: "crossref", provider_id: "10.5555/same" },
  ];
  const r = mergeRecords([a, b]);
  assert.equal(r.records.length, 1);
  assert.equal(r.conflicts.length, 0);
  assert.equal(r.records[0]!.sources.length, 2);
  assert.ok(r.records[0]!.aliases.includes(b.record_id));
});
test("Contradictory identifiers are quarantined rather than overwritten", () => {
  const a = fixture("1");
  a.identifiers.doi = "10.5555/a";
  const b = fixture("1");
  b.identifiers.doi = "10.5555/b";
  const r = mergeRecords([a, b]);
  assert.equal(r.conflicts.length, 1);
  assert.equal(r.records[0]!.identifiers.doi, "10.5555/a");
});
test("Similar titles alone never merge distinct papers", () => {
  const a = fixture("1"),
    b = fixture("2");
  b.title_original = a.title_original;
  assert.equal(mergeRecords([a, b]).records.length, 2);
});
test("Repeated ingestion has no duplicate records and metadata correction updates its original source", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gm-"));
  try {
    const path = join(dir, "state.json"),
      a = fixture("1");
    assert.equal(
      (await commitCollection(path, result([a]), "2026-11-27", "query"))
        .new_records,
      1,
    );
    assert.equal(
      (await commitCollection(path, result([a]), "2026-11-27", "query"))
        .new_records,
      0,
    );
    a.title_original = "Corrected fixture title";
    const changed = await commitCollection(
      path,
      result([a]),
      "2026-11-27",
      "query",
    );
    assert.equal(changed.changed_records, 1);
    assert.equal(changed.state.records.length, 1);
    assert.equal(
      changed.state.records[0]!.title_original,
      "Corrected fixture title",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("Interrupted atomic commit preserves both records and checkpoint", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gm-"));
  try {
    const path = join(dir, "state.json");
    await commitCollection(path, result([fixture("1")]), "2026-11-26", "query");
    const before = await readFile(path, "utf8");
    await assert.rejects(
      commitCollection(
        path,
        result([fixture("2")]),
        "2026-11-27",
        "query",
        () => {
          throw new Error("Injected crash before rename");
        },
      ),
      /Injected crash/,
    );
    assert.equal(await readFile(path, "utf8"), before);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("Failed or conflicting run cannot advance checkpoint", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gm-"));
  try {
    const path = join(dir, "state.json"),
      a = fixture("1");
    a.identifiers.doi = "10.5555/a";
    await commitCollection(path, result([a]), "2026-11-26", "query");
    const before = await readFile(path, "utf8");
    const b = fixture("1");
    b.identifiers.doi = "10.5555/b";
    await assert.rejects(
      commitCollection(path, result([b]), "2026-11-27", "query"),
      /Identifier conflict/,
    );
    assert.equal(await readFile(path, "utf8"), before);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("Run lock rejects overlap, then permits a subsequent run", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gm-"));
  let release!: () => void;
  try {
    const entered = new Promise<void>((r) => {
      release = r;
    });
    let ready!: () => void;
    const started = new Promise<void>((r) => {
      ready = r;
    });
    const first = withRunLock(dir, async () => {
      ready();
      await entered;
    });
    await started;
    await assert.rejects(
      withRunLock(dir, async () => {}),
      /Another run/,
    );
    release();
    await first;
    await withRunLock(dir, async () => {});
  } finally {
    release?.();
    await rm(dir, { recursive: true, force: true });
  }
});
test("Independent backup restores actual state and rejects corruption or overwrite", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gm-"));
  try {
    const path = join(dir, "state.json"),
      backup = join(dir, "backup.json"),
      restored = join(dir, "restored.json");
    await commitCollection(path, result([fixture("1")]), "2026-11-27", "query");
    await backupState(path, backup);
    await restoreState(backup, restored);
    assert.deepEqual(await loadState(restored), await loadState(path));
    await assert.rejects(restoreState(backup, restored), /already exists/);
    const b = JSON.parse(await readFile(backup, "utf8"));
    b.state.revision++;
    await writeFile(backup, JSON.stringify(b));
    await assert.rejects(
      restoreState(backup, join(dir, "bad.json")),
      /checksum/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("Identical approved public content skips rebuild", () => {
  const r = fixture("1"),
    a = approved(r),
    first = publicationPlan([a], [r], trusted, null);
  assert.equal(first.manifest.assets.length, 1);
  assert.equal(first.should_build, true);
  assert.equal(
    publicationPlan([a], [r], trusted, first.manifest.sha256).should_build,
    false,
  );
});
test("A claimed reviewer without trusted authenticated identity cannot approve", () => {
  const r = fixture("1"),
    a = approved(r);
  assert.equal(publicationPlan([a], [r], [], null).manifest.assets.length, 0);
  a.review.reviewer_id = "AI";
  assert.equal(
    publicationPlan([a], [r], trusted, null).manifest.assets.length,
    0,
  );
});
test("Editing an approved article or evidence invalidates approval", () => {
  const r = fixture("1"),
    a = approved(r);
  a.body_markdown += " changed";
  assert.equal(
    publicationPlan([a], [r], trusted, null).manifest.assets.length,
    0,
  );
  const b = approved(r);
  r.title_original = "Corrected source";
  assert.equal(
    publicationPlan([b], [r], trusted, null).manifest.assets.length,
    0,
  );
});
test("Retraction candidate blocks related assets and remains blocked on rollback", () => {
  const r = fixture("1"),
    a = approved(r);
  r.integrity_events.push({
    kind: "retraction",
    status: "candidate",
    target: { pmid: "1" },
    evidence_url: r.sources[0]!.url,
    relation: "Synthetic RetractionIn",
  });
  const p = publicationPlan([a], [r], trusted, null);
  assert.equal(p.manifest.assets.length, 0);
  assert.match(p.reasons[a.asset_id]!, /integrity/);
  assert.equal(safeRollback([a], [r], trusted, null).manifest.assets.length, 0);
});
test("Rights and missing evidence dependencies block publication", () => {
  const r = fixture("1"),
    a = approved(r);
  a.rights = "needs_review";
  assert.equal(
    publicationPlan([a], [r], trusted, null).manifest.assets.length,
    0,
  );
  assert.equal(
    publicationPlan([approved(r)], [], trusted, null).manifest.assets.length,
    0,
  );
});

test("Backfill cannot move the successful watermark backwards", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gm-"));
  try {
    const path = join(dir, "state.json");
    await commitCollection(path, result([fixture("1")]), "2026-11-27", "query");
    await commitCollection(path, result([fixture("2")]), "2026-11-20", "query");
    const state = await loadState(path);
    assert.equal(
      Object.values(state.checkpoints)[0]!.successful_through,
      "2026-11-27",
    );
    assert.equal(state.records.length, 2);
    const before = await readFile(path, "utf8");
    await assert.rejects(
      commitCollection(
        path,
        { ...result([fixture("3")]), advertised_count: 2 },
        "2026-11-28",
        "query",
      ),
      /Incomplete/,
    );
    assert.equal(await readFile(path, "utf8"), before);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
