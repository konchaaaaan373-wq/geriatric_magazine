import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_STEPS, STEPS, excerpt, isDocPath, parseArgs, stepFingerprint, summarize, treeFingerprint } from '../../scripts/gate.ts';

describe('gate: options', () => {
  it('runs the definition-of-done steps by default and adds e2e on request', () => {
    expect(parseArgs([]).steps).toEqual(DEFAULT_STEPS);
    expect(parseArgs(['--e2e']).steps.at(-1)).toBe('e2e');
    expect(parseArgs(['--only', 'test,check', '--no-cache']).steps).toEqual(['test', 'check']);
    expect(parseArgs(['--no-cache']).cache).toBe(false);
  });
  it('rejects unknown steps and options instead of silently skipping them', () => {
    expect(() => parseArgs(['--only', 'tset'])).toThrow(/unknown step/);
    expect(() => parseArgs(['--fast'])).toThrow(/unknown option/);
  });
});

describe('gate: log summaries', () => {
  it('keeps only the result lines of a passing step', () => {
    const vitest = '\x1b[32m✓\x1b[39m tests/unit/a.test.ts (3 tests)\n\n Test Files  2 passed (2)\n      Tests  9 passed (9)\n   Start at  10:00\n';
    expect(summarize(vitest)).toBe('Test Files 2 passed (2) | Tests 9 passed (9)');
    const astro = 'Result (12 files): \n- 0 errors\n- 0 warnings\n- 0 hints\n';
    expect(summarize(astro)).toBe('- 0 errors | - 0 warnings');
    expect(summarize('10:00:01 [build] 3 page(s) built in 9ms\n')).toBe('[build] 3 page(s) built in 9ms');
    expect(summarize('a\nrepository boundary check passed\n')).toBe('repository boundary check passed');
    expect(summarize('something\nlast line\n\n')).toBe('last line');
  });
  it('shows the error lines of a failing step, deduplicated and capped', () => {
    const log = ['ok line', ' FAIL tests/unit/x.test.ts > adds', 'AssertionError: expected 1 to be 2', 'AssertionError: expected 1 to be 2', ...Array.from({ length: 50 }, (_, i) => `error TS2322: e${i}`)].join('\n');
    const ex = excerpt(log, 5);
    expect(ex).toHaveLength(5);
    expect(ex.slice(0, 2)).toEqual(['AssertionError: expected 1 to be 2', 'error TS2322: e0']); // 原因の行が先
    expect(excerpt('a\nb\nc\n', 2)).toEqual(['b', 'c']); // 誤りらしい行がなければ末尾
    // 原因の行は、たくさんの FAIL の行より先に出す
    const db = [...Array.from({ length: 30 }, (_, i) => ` FAIL  |db| tests/db/t${i}.test.ts`), 'error: database "gm_test" does not exist', 'TypeError: x'].join('\n');
    expect(excerpt(db, 3)).toEqual(['error: database "gm_test" does not exist', 'TypeError: x', ' FAIL  |db| tests/db/t0.test.ts']);
  });
});

describe('gate: input fingerprint (a cached pass is reused only for identical inputs)', () => {
  let dir: string;
  const g = (...a: string[]) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' });
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'gate-'));
    g('init', '-q');
    g('config', 'user.email', 't@example.invalid');
    g('config', 'user.name', 't');
    writeFileSync(join(dir, '.gitignore'), 'ignored/\n');
    writeFileSync(join(dir, 'a.txt'), 'one');
    g('add', '.');
    g('commit', '-qm', 'init');
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('changes with uncommitted edits and new untracked files, not with ignored ones', () => {
    const base = treeFingerprint(dir);
    expect(treeFingerprint(dir)).toBe(base);
    writeFileSync(join(dir, 'a.txt'), 'two');
    const edited = treeFingerprint(dir);
    expect(edited).not.toBe(base);
    writeFileSync(join(dir, 'new.txt'), 'x');
    const added = treeFingerprint(dir);
    expect(added).not.toBe(edited);
    execFileSync('mkdir', ['-p', join(dir, 'ignored')]);
    writeFileSync(join(dir, 'ignored', 'out.log'), 'noise');
    expect(treeFingerprint(dir)).toBe(added);
  });

  it('ignores docs-only changes for the steps that do not read docs, but not for the boundary check', () => {
    const full = treeFingerprint(dir, true);
    const code = treeFingerprint(dir, false);
    execFileSync('mkdir', ['-p', join(dir, 'docs')]);
    writeFileSync(join(dir, 'docs', 'status.md'), 'x');
    writeFileSync(join(dir, 'NOTES.md'), 'x');
    expect(treeFingerprint(dir, false)).toBe(code);
    expect(treeFingerprint(dir, true)).not.toBe(full);
    writeFileSync(join(dir, 'src.md'), 'x'); // 最上位の *.md も文書
    writeFileSync(join(dir, 'lib.ts'), 'x');
    expect(treeFingerprint(dir, false)).not.toBe(code);
    expect(isDocPath('data/specimen/work-import/articles/public/a.md')).toBe(false); // 記事の受け渡し（模式）は文書扱いしない
    expect(STEPS.filter((s) => s.docs).map((s) => s.name)).toEqual(['verify:repo']);
  });

  it('includes relevant env vars, the Node version and ignored input files of the step', () => {
    const build = STEPS.find((s) => s.name === 'build')!;
    const e2e = STEPS.find((s) => s.name === 'e2e')!;
    const fp = (step = build, env: NodeJS.ProcessEnv = {}, node = 'v22.0.0') => stepFingerprint(step, 'tree', env, dir, node);
    expect(fp()).toBe(fp());
    expect(fp(build, { SNAPSHOT_FILE: 'ignored/s.json' })).not.toBe(fp());
    expect(fp(build, {}, 'v24.0.0')).not.toBe(fp());
    expect(fp(build, { UNRELATED: '1' })).toBe(fp());
    const before = fp(build, { SNAPSHOT_FILE: 'ignored/s.json' });
    writeFileSync(join(dir, 'ignored', 's.json'), '{"evidence":[]}');
    expect(fp(build, { SNAPSHOT_FILE: 'ignored/s.json' })).not.toBe(before); // 管理外のスナップショットの中身も見る
    const e2eBefore = fp(e2e);
    execFileSync('mkdir', ['-p', join(dir, 'data/snapshots/preview')]);
    writeFileSync(join(dir, 'data/snapshots/preview/snapshot.json'), '{}');
    expect(fp(e2e)).not.toBe(e2eBefore);
  });
});
