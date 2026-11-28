import { readFile } from "node:fs/promises";
import { validateEvidence } from "../src/validate.ts";
import { normalize } from "node:path";
const path = process.argv[2] ?? "data/clinical-evidence.json";
const records = JSON.parse(
  await readFile(normalize(path), "utf8"),
) as unknown[];
if (!Array.isArray(records)) throw new Error("Dataset must be an array");
const errors = records.flatMap(validateEvidence);
const ids = records.map((x: any) => x.evidence_id);
if (new Set(ids).size !== ids.length) errors.push("Duplicate evidence_id");
const all = new Set(ids);
for (const x of records as any[])
  for (const related of x.related_evidence_ids ?? [])
    if (!all.has(related)) errors.push("Dangling related evidence: " + related);
if (errors.length) {
  console.error(errors.join("\n"));
  process.exitCode = 1;
} else
  console.log(
    JSON.stringify({ records: records.length, valid: true, human_approved: 0 }),
  );
