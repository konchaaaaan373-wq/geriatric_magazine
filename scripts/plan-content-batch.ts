/** Keep private planning inputs and outputs outside the public checkout. */
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planContent, type ContentPlanInput } from '../pipeline/content-production/planner.ts';
import { isMainModule } from '../pipeline/is-main.ts';

export function isWithin(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`));
}
export async function writeContentPlan(inputFile: string, outputDir: string) {
  const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
  const input = await realpath(resolve(inputFile));
  if (isWithin(root, input)) throw new Error('Keep medical planning inputs outside the public repository');
  const out = resolve(outputDir);
  if (isWithin(root, out)) throw new Error('Keep medical planning outputs outside the public repository');
  // Check the nearest existing parent before mkdir, then recheck the real destination for symlinks.
  let parent = out;
  while (true) {
    try { if (isWithin(root, await realpath(parent))) throw new Error('Output resolves inside public repository'); break; }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
    const next = dirname(parent); if (next === parent) throw new Error('No output parent'); parent = next;
  }
  const plan = planContent(JSON.parse(await readFile(input, 'utf8')) as ContentPlanInput);
  await mkdir(out, { recursive: true, mode: 0o700 });
  const actual = await realpath(out);
  if (isWithin(root, actual)) throw new Error('Output resolves inside public repository');
  const path = resolve(actual, 'production-plan.json');
  await writeFile(path, JSON.stringify(plan, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  return { path, plan };
}
if (isMainModule(import.meta.url)) {
  const [input, out] = process.argv.slice(2);
  if (!input || !out) { console.error('usage: npx tsx scripts/plan-content-batch.ts <private-input.json> <private-output-dir>'); process.exitCode = 2; }
  else {
    const { plan } = await writeContentPlan(input, out);
    console.log(JSON.stringify({ ...plan.counts, issues: plan.issues.length, network_requests: 0, db_writes: 0 }));
    if (!plan.plan_valid) process.exitCode = 1;
  }
}
