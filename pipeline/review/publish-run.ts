/**
 * 作業台の「公開版のデータを更新」（優先①②）。公開の記録の後に端末で行っていた2つの手順を、作業台から順に実行する。
 *   1. npm run snapshot:publish -- --source db（承認・公開済みだけを選び、公開ゲートを検査して公開用スナップショットを作り直す）
 *   2. npm run build（公開ビルドと漏えい検査。未承認のページ・リンク・図が混ざれば失敗）
 * コミットと push（または PR）は人が行う。どちらかが失敗したら、そこで止めて出力の末尾を示す。
 */
import { spawn } from 'node:child_process';

export interface StepResult { name: string; command: string; ok: boolean; code: number | null; tail: string; ms: number }
export interface PublishRun { started_at: string; ok: boolean; steps: StepResult[]; snapshot_changed: boolean | null }
export type Runner = (cmd: string, args: string[]) => Promise<{ code: number | null; out: string }>;

const STEPS: { name: string; cmd: string; args: string[] }[] = [
  { name: '公開用スナップショットを正本DBから作り直す', cmd: 'npm', args: ['run', 'snapshot:publish', '--', '--source', 'db'] },
  { name: '公開ビルドと漏えい検査', cmd: 'npm', args: ['run', 'build'] },
];

/** 既定の実行：同じ作業フォルダ・同じ環境変数で子プロセスを起こし、標準出力と標準エラーをまとめて受け取る */
export const spawnRunner = (cwd: string): Runner => (cmd, args) => new Promise((resolve) => {
  const p = spawn(cmd, args, { cwd, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  p.stdout.on('data', (b) => { out += String(b); });
  p.stderr.on('data', (b) => { out += String(b); });
  p.on('error', (e) => resolve({ code: null, out: out + String(e) }));
  p.on('close', (code) => resolve({ code, out }));
});

/** 出力の末尾（画面に出す分）。接続文字列などは伏せる */
export function tailOf(out: string, lines = 25): string {
  return out.replace(/postgres(?:ql)?:\/\/\S+/gi, 'postgres://***').trimEnd().split('\n').slice(-lines).join('\n');
}

export async function runPublishSteps(run: Runner, snapshotChanged?: () => Promise<boolean | null>): Promise<PublishRun> {
  const started_at = new Date().toISOString();
  const steps: StepResult[] = [];
  for (const s of STEPS) {
    const t0 = Date.now();
    const r = await run(s.cmd, s.args);
    steps.push({ name: s.name, command: [s.cmd, ...s.args].join(' '), ok: r.code === 0, code: r.code, tail: tailOf(r.out), ms: Date.now() - t0 });
    if (r.code !== 0) break;
  }
  const ok = steps.length === STEPS.length && steps.every((s) => s.ok);
  return { started_at, ok, steps, snapshot_changed: ok && snapshotChanged ? await snapshotChanged() : null };
}

/** 公開用スナップショットのファイルに、コミットしていない変更があるか（git diff）。git がなければ null */
export const gitSnapshotChanged = (cwd: string) => async (): Promise<boolean | null> => {
  const r = await spawnRunner(cwd)('git', ['status', '--porcelain', '--', 'data/published/public/snapshot.json']);
  return r.code === 0 ? r.out.trim().length > 0 : null;
};
