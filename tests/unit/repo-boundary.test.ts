import { describe, expect, it } from 'vitest';
import { checkFile, verifyRepoBoundary } from '../../scripts/verify-repo-boundary.ts';

describe('repository boundary (I07)', () => {
  it('the current repository passes', () => {
    expect(verifyRepoBoundary()).toEqual([]);
  });
  it('detects private reference bundles, private outputs, dumps, env files and secrets', () => {
    const rules = (f: string, t: string | null) => checkFile(f, t).map((v) => v.rule);
    expect(rules('data/reference.json', '{"schema_version": "work-reference/1"}')).toEqual(['private-reference-bundle']);
    expect(rules('tests/fixtures/x.json', '{"schema_version": "work-reference/1"}')).toEqual([]);
    expect(rules('private-reference/a.html', '')).toEqual(['private-output-tracked']);
    expect(rules('specimen-out/public/snapshot.json', '{}')).toEqual(['private-output-tracked']);
    expect(rules('backups/gm.dump', null)).toEqual(['private-output-tracked', 'db-dump-tracked']);
    expect(rules('.env', 'X=1')).toEqual(['env-tracked']);
    expect(rules('src/x.ts', 'const u = "postgres://app:s3cret@db.example.com/prod"')).toEqual(['secret-like']);
    expect(rules('.env.example', 'DATABASE_URL=postgres://postgres@127.0.0.1:5433/gm_dev')).toEqual([]);
    expect(rules('.github/workflows/ci.yml', 'DATABASE_URL: postgres://postgres:postgres@127.0.0.1:5432/gm_test')).toEqual([]);
    expect(rules('src/x.ts', 'key: sk-ant-abcdefghijklmnop')).toEqual(['secret-like']);
  });
});
