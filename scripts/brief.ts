/**
 * 作業を始めるときの確認を数行にまとめる（AGENTS.md §3・§6、L0＝非AI）。読み取りだけ。
 *   npm run brief
 * ブランチと main の差・未コミットの変更、開いている PR と「このブランチと同じファイルを変えている PR」
 * （衝突すると pull_request の CI が始まらない）、いまのコミットの CI の結果を表示する。gh の認証が必要。
 */
import { execFile } from 'node:child_process';
import { isMainModule } from '../pipeline/is-main.ts';
import { githubRepo } from '../pipeline/review/publish-pr.ts';
import type { Runner } from '../pipeline/review/publish-run.ts';
import { ciStatus } from './ci-status.ts';

interface Pull { number: number; title: string; draft?: boolean; head: { ref: string } }

const lines = (s: string): string[] => s.split('\n').map((l) => l.trim()).filter(Boolean);
const short = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export async function brief(run: Runner, base = 'main'): Promise<string[]> {
  const git = async (...a: string[]) => (await run('git', a)).out;
  const out: string[] = [];
  const repo = githubRepo(await git('remote', 'get-url', 'origin'));
  await run('git', ['fetch', '-q', 'origin', base]);
  const branch = (await git('rev-parse', '--abbrev-ref', 'HEAD')).trim();
  const sha = (await git('rev-parse', 'HEAD')).trim();
  const [behind, ahead] = (await git('rev-list', '--left-right', '--count', `origin/${base}...HEAD`)).trim().split(/\s+/).map(Number);
  const dirty = lines(await git('status', '--porcelain')).length;
  out.push(`${branch}（${base} より ${ahead ?? '?'} 先・${behind ?? '?'} 遅れ）・未コミット ${dirty}${behind ? `。取り込み：git merge origin/${base}` : ''}`);

  const mergeBase = (await git('merge-base', 'HEAD', `origin/${base}`)).trim();
  const mine = new Set([...lines(await git('diff', '--name-only', `${mergeBase}..HEAD`)), ...lines(await git('diff', '--name-only', 'HEAD'))]);
  if (!repo) { out.push('origin が GitHub ではないため、PR と CI は表示しません'); return out; }

  const pulls = JSON.parse((await run('gh', ['api', `repos/${repo}/pulls?state=open&per_page=50`])).out || '[]') as Pull[];
  out.push(`開いている PR ${pulls.length}${pulls.length ? '：' : ''}`);
  const overlaps: string[] = [];
  for (const p of pulls) {
    const self = p.head.ref === branch;
    const files = self ? [] : (JSON.parse((await run('gh', ['api', `repos/${repo}/pulls/${p.number}/files?per_page=100`])).out || '[]') as { filename: string }[]).map((f) => f.filename);
    const shared = files.filter((f) => mine.has(f));
    out.push(`  #${p.number}${p.draft ? '（下書き）' : ''} ${p.head.ref}  ${short(p.title, 40)}${self ? '（このブランチ）' : `（${files.length}ファイル）`}`);
    for (const f of shared) overlaps.push(`${f}（#${p.number}）`);
  }
  if (overlaps.length) out.push(`同じファイルを変えている PR：${overlaps.join('、')}。先に統合される側に合わせて取り込む`);

  try {
    const ci = await ciStatus(run, { repo, sha, excerpt: 5, logDir: '.cache/ci' });
    out.push(`CI：${ci.lines.at(-1)?.replace(/^ci: /, '') ?? ''}`, ...ci.lines.filter((l) => l.startsWith('✗') || l.startsWith('    ')));
  } catch (e) {
    out.push(`CI：取得できません（${(e as Error).message}）`);
  }
  return out;
}

const execRunner: Runner = (cmd, args) => new Promise((res) => {
  execFile(cmd, args, { maxBuffer: 1 << 28 }, (err, stdout, stderr) => res({ code: err ? 1 : 0, out: err ? `${stdout}${stderr}` : stdout }));
});

if (isMainModule(import.meta.url)) {
  brief(execRunner).then((l) => { for (const x of l) console.log(x); }, (e) => { console.error((e as Error).message); process.exit(2); });
}
