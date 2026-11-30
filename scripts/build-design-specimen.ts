import { mkdir, writeFile } from 'node:fs/promises';
import { designSpecimen } from './design-specimen.ts';

await mkdir('data/snapshots/design-specimen', { recursive: true });
await writeFile('data/snapshots/design-specimen/snapshot.json', JSON.stringify(designSpecimen(), null, 1));
console.log('Generated isolated synthetic snapshot (preview only, no database access).');
