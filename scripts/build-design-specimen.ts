import { mkdir, writeFile } from 'node:fs/promises';
import { designSpecimen } from './design-specimen.ts';
import { designSpecimenIssues } from './design-specimen-issues.ts';

await mkdir('data/snapshots/design-specimen/issues', { recursive: true });
await writeFile('data/snapshots/design-specimen/snapshot.json', JSON.stringify(designSpecimen(), null, 1));
// 月号の表示見本（ADR-0017）。build:specimen が ISSUES_DIR でこのフォルダを読む
for (const issue of designSpecimenIssues()) await writeFile(`data/snapshots/design-specimen/issues/${issue.issue_id}.json`, JSON.stringify(issue, null, 1));
console.log('Generated isolated synthetic snapshot (preview only, no database access).');
