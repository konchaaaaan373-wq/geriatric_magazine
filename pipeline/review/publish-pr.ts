/**
 * 承認済みデータの公開を、PR の作成までまとめる（2026-12-01 本人の決定：公開用スナップショットは PR を経由し、main へ直接 push しない）。
 *   1. 前提の確認：作業ツリーに未コミットの変更がない・main にいる・origin/main と同じ
 *   2. 公開用スナップショットを正本DBから作り直し、公開ビルドと漏えい検査（publish-run.ts）
 *   3. 変更があれば publish/<日時> のブランチにスナップショットだけをコミットして push し、PR を作る
 *      （gh が使えれば gh pr create、なければ GitHub の比較ページの URL を示す）。最後に main に戻る
 * main へ push する経路は持たない。CI 合格後のマージは本人の継続許可の範囲で担当エージェントも行える。
 */
import { runPublishSteps, tailOf, type PublishRun, type Runner } from './publish-run.ts';

export const SNAPSHOT_PATH = 'data/published/public/snapshot.json';
export interface PublishPrResult { ok: boolean; stage: 'preflight' | 'prepare' | 'build' | 'unchanged' | 'git' | 'done'; message: string; run?: PublishRun; branch?: string; prUrl?: string; compareUrl?: string }

const git = (run: Runner, ...args: string[]) => run('git', args);

/** origin の URL から GitHub の owner/repo を取り出す（https・ssh の両方） */
export function githubRepo(remote: string): string | null {
  const m = remote.trim().match(/github\.com[/:]([^/\s]+\/[^/\s]+?)(?:\.git)?$/);
  return m ? m[1]! : null;
}

export function branchName(now: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `publish/${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}`;
}

/** 前提の確認。問題があれば理由を返す */
export async function preflight(run: Runner): Promise<string | null> {
  const status = await git(run, 'status', '--porcelain');
  if (status.code !== 0) return 'git の状態を読めません（リポジトリの直下で実行してください）。';
  if (status.out.trim()) return `コミットしていない変更があります。先に片付けてください：\n${status.out.trim().split('\n').slice(0, 10).join('\n')}`;
  const branch = (await git(run, 'rev-parse', '--abbrev-ref', 'HEAD')).out.trim();
  if (branch !== 'main') return `main ブランチで実行してください（いまは ${branch}）。git switch main`;
  if ((await git(run, 'fetch', '-q', 'origin', 'main')).code !== 0) return 'origin から main を取得できません（ネットワークか GitHub の認証を確かめてください）。';
  const local = (await git(run, 'rev-parse', 'HEAD')).out.trim();
  const remote = (await git(run, 'rev-parse', 'origin/main')).out.trim();
  if (local !== remote) return 'main が origin/main と違います。git pull --ff-only で最新にしてから実行してください。';
  return null;
}

export async function publishToPr(run: Runner, opts: { now?: Date; ghAvailable?: boolean; prepare?: () => Promise<void> } = {}): Promise<PublishPrResult> {
  const problem = await preflight(run);
  if (problem) return { ok: false, stage: 'preflight', message: problem };
  // DB の公開記録をまとめる場合も、git の前提を満たしてから実行する。医学監修や利用判断はここで作らない。
  if (opts.prepare) {
    try { await opts.prepare(); }
    catch (e) { return { ok: false, stage: 'prepare', message: `承認済みの内容の公開処理に失敗しました：${tailOf(String(e), 3)}` }; }
  }
  const result = await runPublishSteps(run, async () => (await git(run, 'status', '--porcelain', '--', SNAPSHOT_PATH)).out.trim().length > 0);
  if (!result.ok) return { ok: false, stage: 'build', message: '公開用スナップショットの作成か、公開ビルド・漏えい検査で失敗しました。', run: result };
  if (result.snapshot_changed === false) return { ok: true, stage: 'unchanged', message: '公開用スナップショットに変更はありません。PR は不要です。', run: result };
  const branch = branchName(opts.now ?? new Date());
  const steps: string[][] = [
    ['switch', '-c', branch],
    ['add', '--', SNAPSHOT_PATH],
    ['commit', '-m', `公開：公開版のデータを更新（${branch.slice('publish/'.length)}）`],
    ['push', '-u', 'origin', branch],
  ];
  for (const s of steps) {
    const r = await git(run, ...s);
    if (r.code !== 0) {
      await git(run, 'switch', 'main');
      return { ok: false, stage: 'git', message: `git ${s[0]} で失敗しました：${r.out.trim().split('\n').slice(-3).join(' ')}`, run: result, branch };
    }
  }
  const repo = githubRepo((await git(run, 'remote', 'get-url', 'origin')).out);
  const compareUrl = repo ? `https://github.com/${repo}/compare/main...${branch}?expand=1` : undefined;
  let prUrl: string | undefined;
  if (opts.ghAvailable) {
    const r = await run('gh', ['pr', 'create', '--base', 'main', '--head', branch, '--title', `公開：公開版のデータを更新（${branch.slice('publish/'.length)}）`,
      '--body', '作業台の「公開版のデータを更新」から作成しました。公開用スナップショットは正本DBから作り直し、手元で公開ビルドと漏えい検査に合格しています。CI（公開ビルドと漏えい検査）が合格してからマージしてください。']);
    if (r.code === 0) prUrl = r.out.trim().split('\n').find((l) => l.startsWith('https://')) ?? undefined;
  }
  await git(run, 'switch', 'main');
  return { ok: true, stage: 'done', message: prUrl ? `PR を作りました：${prUrl}` : `ブランチ ${branch} を push しました。PR を作ってください：${compareUrl ?? 'GitHub でこのブランチの PR を作成'}`, run: result, branch, ...(prUrl ? { prUrl } : {}), ...(compareUrl ? { compareUrl } : {}) };
}
