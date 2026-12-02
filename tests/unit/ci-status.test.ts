import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { ciStatus, failedSection, type CheckRun } from '../../scripts/ci-status.ts';
import type { Runner } from '../../pipeline/review/publish-run.ts';

const LOG = [
  '2026-12-02T01:35:45.0220258Z ##[group]Run actions/checkout@v4',
  '2026-12-02T01:35:45.1Z ##[endgroup]',
  '2026-12-02T01:35:46.0Z Error: noise in a step that passed',
  '2026-12-02T01:36:00.0Z ##[group]Run npm run test:db',
  '2026-12-02T01:36:00.0Z npm run test:db',
  '2026-12-02T01:36:00.0Z shell: /usr/bin/bash -e {0}',
  '2026-12-02T01:36:00.0Z env:',
  '2026-12-02T01:36:00.1Z ##[endgroup]',
  '2026-12-02T01:36:10.0Z  FAIL  |db| tests/db/a.test.ts > x',
  '2026-12-02T01:36:10.1Z error: database "gm_test" does not exist',
  '2026-12-02T01:36:11.0Z ##[error]Process completed with exit code 1.',
  '2026-12-02T01:36:12.0Z ##[group]Run actions/upload-artifact@v4',
].join('\n');

describe('ci:status: failed section of a job log', () => {
  it('keeps only the failing step, without timestamps, and turns ##[error] into a cause line', () => {
    const s = failedSection(LOG);
    expect(s.step).toBe('npm run test:db');
    expect(s.lines).toEqual([' FAIL  |db| tests/db/a.test.ts > x', 'error: database "gm_test" does not exist']);
    expect(s.lines.join('\n')).not.toContain('noise'); // 合格した段の行は出さない
  });
  it('falls back to the whole log when there is no ##[error]', () => {
    expect(failedSection('a\nb').step).toBeNull();
  });
});

describe('ci:status: summary', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const fake = (checks: CheckRun[]): Runner => async (_cmd, args) => {
    const p = args[1]!;
    if (p.includes('/check-runs')) return { code: 0, out: JSON.stringify({ check_runs: checks }) };
    if (p.endsWith('/logs')) return { code: 0, out: LOG };
    if (p.includes('/actions/jobs/')) return { code: 0, out: JSON.stringify({ steps: [{ name: 'Run npm run test:db', conclusion: 'failure' }, { name: 'Run npm test', conclusion: 'success' }] }) };
    return { code: 1, out: 'unexpected' };
  };
  const o = { repo: 'o/r', sha: 'abcdef1234', excerpt: 5, logDir: dir };

  it('prints one line per check and the cause of a failed Actions job; saves the full log', async () => {
    const r = await ciStatus(fake([
      { id: 7, name: 'test (22)', status: 'completed', conclusion: 'failure', app: { slug: 'github-actions' } },
      { id: 8, name: 'test (24)', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
      { id: 9, name: 'Pages changed', status: 'completed', conclusion: 'neutral', app: { slug: 'netlify' } },
    ]), o);
    expect(r.code).toBe(1);
    expect(r.lines[0]).toBe('・ Pages changed');
    expect(r.lines).toContain('✗ test (22)');
    expect(r.lines).toContain('    失敗した段：Run npm run test:db');
    const at = r.lines.indexOf('    失敗した段：Run npm run test:db');
    expect(r.lines.slice(at + 1, at + 3)).toEqual(['     FAIL  |db| tests/db/a.test.ts > x', '    error: database "gm_test" does not exist']); // 短い段はそのまま
    expect(r.lines.at(-1)).toBe('ci: abcdef1 失敗 1・実行中 0・計 3');
    expect(readFileSync(join(dir, '7.log'), 'utf8')).toBe(LOG);
  });
  it('reports pending and not-started states with their own exit codes', async () => {
    expect((await ciStatus(fake([{ id: 1, name: 'test (22)', status: 'in_progress', conclusion: null }]), o)).code).toBe(3);
    const none = await ciStatus(fake([]), o);
    expect(none.code).toBe(3);
    expect(none.lines[0]).toMatch(/未開始.*衝突/);
    expect((await ciStatus(fake([{ id: 1, name: 'x', status: 'completed', conclusion: 'success' }]), o)).code).toBe(0);
  });
});
