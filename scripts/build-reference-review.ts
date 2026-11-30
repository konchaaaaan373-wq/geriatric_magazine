/** One-shot, no network, no DB writes, no public-build integration. */
import { readFile, mkdir, readdir, writeFile, realpath } from 'node:fs/promises';
import { resolve, relative, sep, join } from 'node:path';
import { assertReferenceBundle, referenceCheckpoint, referenceDelta, referenceIssues, criterionText } from '../pipeline/reference/validate.ts';
import type { ReferenceCheckpoint } from '../pipeline/reference/types.ts';
import type { EvidenceView } from '../pipeline/snapshot-types.ts';
import { commonDraftPlan } from '../pipeline/reference/workbench.ts';
import { renderReferenceReview, renderReferenceIndex } from '../pipeline/reference/render.ts';

const input = resolve(process.argv[2] ?? 'private-reference/reference.json');
const output = resolve(process.argv[3] ?? 'reference-review-output/current');
const root = await realpath(resolve('.'));
const bundle: unknown = JSON.parse(await readFile(input, 'utf8')); assertReferenceBundle(bundle);
// Refuse known public/tracked source outputs, including via symlinked parents.
await mkdir(output, { recursive: true, mode: 0o700 });
const actualOutput = await realpath(output);
const rel = relative(root, actualOutput).split(sep);
if (!rel[0]?.startsWith('..') && !['reference-review-output','private-reference'].includes(rel[0] ?? '')) throw new Error('Reference outputs inside this checkout must use private-reference/ or reference-review-output/');
if ((await readdir(actualOutput)).length) throw new Error('Output must be empty; preserve earlier review packets');
let previous: ReferenceCheckpoint | undefined;
if (process.argv[4]) previous = JSON.parse(await readFile(resolve(process.argv[4]), 'utf8')) as ReferenceCheckpoint;
let records: EvidenceView[] = [];
if (process.env['REFERENCE_SNAPSHOT_FILE']) {
  const s = JSON.parse(await readFile(resolve(process.env['REFERENCE_SNAPSHOT_FILE']), 'utf8')) as { evidence: EvidenceView[] };
  if (!Array.isArray(s.evidence)) throw new Error('Snapshot evidence missing'); records = s.evidence;
}
const checkpoint = referenceCheckpoint(bundle);
const css = await readFile('src/styles/global.css', 'utf8');
const csv = (s: string) => '"'+s.replaceAll('"','""').replace(/^[=+\-@\t\r]/,"'$&")+'"';
const rows = [['id','edition','role','component','sex','age','population','method','normalization','threshold','source','locator','AI_check','note'], ...bundle.pages.flatMap((p) => p.criteria.map((c) => [c.id,c.edition,c.role,c.component,c.sex,c.age,c.population,c.method,c.normalization,criterionText(c),c.source_id,c.locator,c.ai_check,c.note]))];
const files: Record<string, string> = {
  'index.html': renderReferenceIndex(bundle, css),
  'Criterion_Review.csv': '\uFEFF'+rows.map((r) => r.map(csv).join(',')).join('\r\n')+'\r\n',
  'Reference_Checkpoint.json': JSON.stringify(checkpoint,null,2),
  'Reference_Delta.json': JSON.stringify(referenceDelta(checkpoint,previous),null,2),
  'Workbench_Draft_Plan.json': JSON.stringify(bundle.pages.map((p) => commonDraftPlan(bundle,p,records)),null,2),
  'Reference_Issues.json': JSON.stringify({ not_human_medical_approval:true,issues:referenceIssues(bundle) },null,2),
};
for (const p of bundle.pages) files[p.id+'.html'] = renderReferenceReview(bundle, css, p.id);
for (const [name, content] of Object.entries(files)) await writeFile(join(actualOutput,name),content,{encoding:'utf8',mode:0o600});
console.log(JSON.stringify({ pages:bundle.pages.length,criteria:rows.length-1,sources:bundle.sources.length,output:actualOutput,human_approved:0,network_requests:0,db_writes:0 }));
