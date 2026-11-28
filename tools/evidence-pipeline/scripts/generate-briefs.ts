import { readFile, mkdir, writeFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { renderBrief } from "../src/brief.ts";
import { validateEvidence } from "../src/validate.ts";
import type { ClinicalEvidence } from "../src/types.ts";
const data = JSON.parse(
  await readFile("data/clinical-evidence.json", "utf8"),
) as ClinicalEvidence[];
for (const e of data) {
  const errors = validateEvidence(e);
  if (errors.length) throw new Error(errors.join(";"));
}
await mkdir("articles/briefs", { recursive: true });
for (const e of data)
  await writeFile(
    join("articles/briefs", e.evidence_id + ".md"),
    renderBrief(e),
  );
const manifest = [];
for (const audience of ["clinician", "public"])
  for (const file of (await readdir("articles/" + audience)).sort()) {
    const path = "articles/" + audience + "/" + file,
      body = await readFile(path, "utf8");
    const ids =
      body
        .match(/^evidence_ids: \[(.*)\]$/m)?.[1]
        ?.split(",")
        .map((x) => x.trim()) ?? [];
    manifest.push({
      asset_id: body.match(/^article_id: (.+)$/m)?.[1],
      version: 1,
      audience,
      language: "ja",
      path,
      evidence_ids: ids,
      metadata_record_ids: ids.map((x) => "pubmed:" + x.slice(3)),
      review_state: "needs_human_review",
      human_reviewer_id: null,
      rights: "needs_review",
    });
  }
await writeFile(
  "data/article-manifest.json",
  JSON.stringify(manifest, null, 2) + "\n",
);
console.log(
  JSON.stringify({
    briefs: data.length,
    edited_articles: manifest.length,
    publicly_approved: 0,
  }),
);
