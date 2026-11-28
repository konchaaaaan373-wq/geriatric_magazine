import { readFile, mkdir, writeFile, readdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { toClaudeInbox, validateMapping } from "../src/claude-adapter.ts";
import type { CanonicalMapping } from "../src/claude-adapter.ts";
import type { ClinicalEvidence } from "../src/types.ts";
const data = JSON.parse(
  await readFile("data/clinical-evidence.json", "utf8"),
) as ClinicalEvidence[];
const mapFile = process.argv[2];
if (!mapFile)
  throw new Error(
    "Provide a real canonical DB-exported PMID-to-GME mapping JSON; no IDs are assigned here.",
  );
const mapping = JSON.parse(
  await readFile(mapFile, "utf8"),
) as CanonicalMapping[];
validateMapping(mapping);
const dir = resolve(process.argv[3] ?? "runtime/inbox");
await mkdir(dir, { recursive: true });
if ((await readdir(dir)).length)
  throw new Error(
    "Use a new or empty output directory to prevent stale drafts from being imported.",
  );
const manifest = [];
for (const e of data) {
  try {
    const r = toClaudeInbox(e, mapping);
    await writeFile(
      join(dir, r.asset.asset_id + ".json"),
      JSON.stringify(r.asset, null, 2) + "\n",
    );
    manifest.push({
      evidence_id: e.evidence_id,
      status: "exported_draft",
      warnings: r.warnings,
    });
  } catch (err) {
    manifest.push({
      evidence_id: e.evidence_id,
      status: "blocked",
      reason: err instanceof Error ? err.message : String(err),
    });
  }
}
await writeFile(
  join(dir, "manifest.json"),
  JSON.stringify(manifest, null, 2) + "\n",
);
console.log(
  JSON.stringify({
    drafts: manifest.filter((x) => x.status === "exported_draft").length,
    blocked: manifest.filter((x) => x.status === "blocked").length,
    published: 0,
  }),
);

if (manifest.some((x) => x.status === "blocked")) process.exitCode = 1;
