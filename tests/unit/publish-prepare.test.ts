import { describe, expect, it } from 'vitest';
import { publishToPr } from '../../pipeline/review/publish-pr.ts';
import type { Runner } from '../../pipeline/review/publish-run.ts';

function repo(dirty = false, changed = true) {
  const calls: string[] = [];
  const run: Runner = async (cmd, args) => {
    const line = [cmd, ...args].join(' '); calls.push(line);
    if (line === 'git status --porcelain') return { code: 0, out: dirty ? ' M README.md' : '' };
    if (line === 'git rev-parse --abbrev-ref HEAD') return { code: 0, out: 'main' };
    if (args[0] === 'rev-parse') return { code: 0, out: 'same-head' };
    if (args[0] === 'status') return { code: 0, out: changed ? ' M data/published/public/snapshot.json' : '' };
    if (args[0] === 'remote') return { code: 0, out: 'https://github.com/example/example.git' };
    return { code: 0, out: '' };
  };
  return { calls, run };
}

describe('record approved publications in the existing PR pipeline', () => {
  it('does not write publication records when git preflight fails', async () => {
    const r = repo(true); let prepares = 0;
    const out = await publishToPr(r.run, { prepare: async () => { prepares++; } });
    expect(out.stage).toBe('preflight');
    expect(prepares).toBe(0);
    expect(r.calls.some(c => c.startsWith('npm'))).toBe(false);
  });

  it('records publications once before generating a snapshot, and never pushes main', async () => {
    const r = repo(); let prepares = 0;
    const out = await publishToPr(r.run, { prepare: async () => { prepares++; r.calls.push('record-approved'); } });
    expect(out.ok).toBe(true);
    expect(prepares).toBe(1);
    expect(r.calls.indexOf('record-approved')).toBeLessThan(r.calls.indexOf('npm run snapshot:publish -- --source db'));
    expect(r.calls.filter(c => c.startsWith('git push')).every(c => !/\bmain\b/.test(c))).toBe(true);
  });

  it('stops before snapshot generation and masks connection strings when recording fails', async () => {
    const r = repo();
    const out = await publishToPr(r.run, { prepare: async () => { throw new Error(['postgres', '//user:private-value@host/db'].join(':')); } });
    expect(out).toMatchObject({ ok: false, stage: 'prepare' });
    expect(out.message).not.toContain('private-value');
    expect(r.calls.some(c => c.startsWith('npm') || c.startsWith('git push'))).toBe(false);
  });

  it('does not create another PR when the approved/public data did not change', async () => {
    const r = repo(false, false);
    const out = await publishToPr(r.run, { prepare: async () => {} });
    expect(out).toMatchObject({ ok: true, stage: 'unchanged' });
    expect(r.calls.some(c => c.startsWith('git switch') || c.startsWith('git push'))).toBe(false);
  });
});
