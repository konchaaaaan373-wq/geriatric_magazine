import { describe, expect, it } from 'vitest';
import { brief } from '../../scripts/brief.ts';
import type { Runner } from '../../pipeline/review/publish-run.ts';

const fake = (o: { behind?: number; dirty?: string; checks?: unknown[] } = {}): Runner => async (cmd, args) => {
  const a = args.join(' ');
  if (cmd === 'git') {
    if (a === 'remote get-url origin') return { code: 0, out: 'https://github.com/o/r.git\n' };
    if (a.startsWith('fetch')) return { code: 0, out: '' };
    if (a === 'rev-parse --abbrev-ref HEAD') return { code: 0, out: 'claude/x\n' };
    if (a === 'rev-parse HEAD') return { code: 0, out: 'abcdef1234567\n' };
    if (a.startsWith('rev-list')) return { code: 0, out: `${o.behind ?? 0}\t3\n` };
    if (a === 'status --porcelain') return { code: 0, out: o.dirty ?? '' };
    if (a.startsWith('merge-base')) return { code: 0, out: 'base\n' };
    if (a === 'diff --name-only base..HEAD') return { code: 0, out: 'docs/status.md\nscripts/gate.ts\n' };
    if (a === 'diff --name-only HEAD') return { code: 0, out: '' };
  }
  if (cmd === 'gh') {
    const p = args[1]!;
    if (p.includes('/pulls?')) return { code: 0, out: JSON.stringify([
      { number: 36, title: '制作前の重複・不足領域点検と、非公開の学術コンテンツ引継ぎ', head: { ref: 'feat/work' } },
      { number: 46, title: 'this branch', head: { ref: 'claude/x' } },
    ]) };
    if (p.includes('/pulls/36/files')) return { code: 0, out: JSON.stringify([{ filename: 'docs/status.md' }, { filename: 'docs/work/a.md' }]) };
    if (p.includes('/check-runs')) return { code: 0, out: JSON.stringify({ check_runs: o.checks ?? [] }) };
  }
  return { code: 1, out: `unexpected ${cmd} ${a}` };
};

describe('npm run brief', () => {
  it('summarizes the branch, open PRs, files shared with other PRs, and CI in a few lines', async () => {
    const l = await brief(fake({ checks: [{ id: 1, name: 'test (22)', status: 'in_progress', conclusion: null }] }));
    expect(l[0]).toBe('claude/x（main より 3 先・0 遅れ）・未コミット 0');
    expect(l).toContain('  #46 claude/x  this branch（このブランチ）');
    expect(l.find((x) => x.startsWith('  #36'))).toMatch(/（2ファイル）$/);
    expect(l).toContain('同じファイルを変えている PR：docs/status.md（#36）。先に統合される側に合わせて取り込む');
    expect(l.at(-1)).toBe('CI：abcdef1 失敗 0・実行中 1・計 1');
    expect(l.length).toBeLessThanOrEqual(6);
  });
  it('tells how to catch up when main moved, and says when CI has not started', async () => {
    const l = await brief(fake({ behind: 2, dirty: ' M a.ts\n?? b.ts\n' }));
    expect(l[0]).toBe('claude/x（main より 3 先・2 遅れ）・未コミット 2。取り込み：git merge origin/main');
    expect(l.at(-1)).toMatch(/^CI：abcdef1：CI の結果はまだありません/);
  });
});
