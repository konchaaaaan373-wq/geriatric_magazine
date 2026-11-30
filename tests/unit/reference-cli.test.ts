import { it, expect } from 'vitest';
import { mkdtemp, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { referenceFixture } from './reference-fixture.ts';

it('CLI refuses checkout outputs that merely begin with two dots, before writing any content', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'reference-input-'));
  const output = await mkdtemp(resolve('..reference-rejected-'));
  try {
    const input = join(temp, 'specimen.json');
    await writeFile(input, JSON.stringify(referenceFixture()));
    const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/build-reference-review.ts', input, output], { encoding: 'utf8' });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('must use private-reference/ or reference-review-output/');
    expect(await readdir(output)).toEqual([]);
  } finally {
    await rm(temp, { recursive: true, force: true });
    await rm(output, { recursive: true, force: true });
  }
});
