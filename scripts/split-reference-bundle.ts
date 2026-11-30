/**
 * 基本概念の受け渡し（work-reference/1）を、クラスタ目録のページに分ける（ADR-0013、pipeline/reference/split.ts）。
 *
 *   npm run reference:split -- <非公開の入力.json> <非公開の割付.json> <非公開の出力.json>
 *
 * 入力・割付・出力はすべてリポジトリの外（または Git 管理外の private-reference/）。未監修の医学本文を公開リポジトリに入れない。
 * 出力は検証（assertReferenceBundle）に通ったものだけを書く。取込は npm run import:reference -- <出力.json>。
 */
import { readFile, writeFile } from 'node:fs/promises';
import { assertPrivateInput } from '../pipeline/import/reference.ts';
import { splitReferenceBundle, type SplitPlan } from '../pipeline/reference/split.ts';
import { assertReferenceBundle } from '../pipeline/reference/validate.ts';

const [input, planPath, output] = process.argv.slice(2);
if (!input || !planPath || !output) {
  console.error('usage: npm run reference:split -- <input.json> <plan.json> <output.json>');
  process.exit(2);
}
for (const p of [input, planPath, output]) assertPrivateInput(p);
const raw: unknown = JSON.parse(await readFile(input, 'utf8'));
assertReferenceBundle(raw);
const plan = JSON.parse(await readFile(planPath, 'utf8')) as SplitPlan;
const r = splitReferenceBundle(raw, plan);
assertReferenceBundle(r.bundle);
await writeFile(output, JSON.stringify(r.bundle, null, 1));
console.log(JSON.stringify({
  output,
  pages: r.bundle.pages.map((p) => ({ id: p.id, sections: p.sections.length, criteria: p.criteria.length, timeline: p.timeline.length })),
  moved: r.moves.length,
  warnings: r.warnings,
}, null, 1));
