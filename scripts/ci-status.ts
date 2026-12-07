/**
 * いまのコミットの CI（GitHub の check）の結果を1件1行で表示し、失敗した job だけ、失敗した段の原因の行を抜き出す
 * （AGENTS.md §6、L0＝非AI）。job のログ全文（1件で千行を超える）を読まずに済ませるためのもの。
 *   npm run ci:status                 # HEAD のコミット
 *   npm run ci:status -- --sha <sha>  # 別のコミット
 * 全文のログは .cache/ci/<job の ID>.log に残す。gh（GitHub CLI）の認証が必要。読み取りだけで、何も書き込まない。
 * 終了コード：0＝すべて完了して失敗なし、1＝失敗あり、3＝実行中・未開始。
 */
import { execFile } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMainModule } from '../pipeline/is-main.ts';
import { githubRepo } from '../pipeline/review/publish-pr.ts';
import type { Runner } from '../pipeline/review/publish-run.ts';
import { excerpt, stripAnsi } from './gate.ts';

export interface CheckRun { id: number; name: string; status: string; conclusion: string | null; app?: { slug?: string } }

const OK = new Set(['success', 'neutral', 'skipped']);

export function icon(c: CheckRun): string {
  if (c.status !== 'completed') return '…';
  if (c.conclusion === 'success') return '✓';
  if (c.conclusion === 'neutral' || c.conclusion === 'skipped') return '・';
  return '✗';
}

const TIMESTAMP = /^\d{4}-\d\d-\d\dT[\d:.]+Z ?/;

/**
 * job のログから、失敗した段の部分だけを取り出す：最初の `##[error]` の行と、その直前の段の見出し（`##[group]Run …`）のあいだ。
 * 行頭の時刻は落とし、`##[error]` は `error: ` に置き換える（原因の行として先に並ぶように）。終了コードだけの定型の行は除く
 */
export function failedSection(log: string): { step: string | null; lines: string[] } {
  const lines = stripAnsi(log).split(/\r?\n/).map((l) => l.replace(TIMESTAMP, ''));
  const err = lines.findIndex((l) => l.includes('##[error]'));
  if (err < 0) return { step: null, lines };
  let start = 0;
  for (let i = err; i >= 0; i--) if (lines[i]!.startsWith('##[group]Run ')) { start = i; break; }
  const step = lines[start]!.startsWith('##[group]Run ') ? lines[start]!.slice('##[group]Run '.length).trim() : null;
  // 段の見出しの group（実行するコマンド・shell・env の表示）は飛ばし、その ##[endgroup] の後から
  let body = start + 1;
  for (let i = start + 1; i < err; i++) if (lines[i]!.startsWith('##[endgroup]')) { body = i + 1; break; }
  const section = lines.slice(body, err + 1)
    .filter((l) => !l.startsWith('##[group]') && !l.startsWith('##[endgroup]'))
    .filter((l) => !/^##\[error\]Process completed with exit code \d+\.?$/.test(l)) // ✗ と重複する定型の行
    .map((l) => l.replace(/^##\[error\]/, 'error: '));
  return { step, lines: section };
}

export interface Options { repo: string; sha: string; excerpt: number; logDir: string }

async function api<T>(run: Runner, path: string): Promise<T> {
  const r = await run('gh', ['api', path]);
  if (r.code !== 0) throw new Error(`gh api ${path} failed: ${r.out.trim().split('\n').at(-1) ?? ''}`);
  return JSON.parse(r.out) as T;
}

export async function ciStatus(run: Runner, o: Options): Promise<{ code: number; lines: string[] }> {
  const out: string[] = [];
  const { check_runs: checks } = await api<{ check_runs: CheckRun[] }>(run, `repos/${o.repo}/commits/${o.sha}/check-runs?per_page=100`);
  if (!checks.length) {
    out.push(`${o.sha.slice(0, 7)}：CI の結果はまだありません（未開始）。PR が main と衝突していると pull_request の CI は始まりません（PR の mergeable を確認）。`);
    return { code: 3, lines: out };
  }
  checks.sort((a, b) => a.name.localeCompare(b.name));
  let failed = 0, pending = 0;
  for (const c of checks) {
    out.push(`${icon(c)} ${c.name}${c.status === 'completed' ? '' : `（${c.status}）`}`);
    if (c.status !== 'completed') { pending++; continue; }
    if (OK.has(c.conclusion ?? '')) continue;
    failed++;
    if (c.app?.slug !== 'github-actions') { out.push(`    （GitHub Actions 以外の check：${c.conclusion}）`); continue; }
    const job = await api<{ steps?: { name: string; conclusion: string | null }[] }>(run, `repos/${o.repo}/actions/jobs/${c.id}`);
    const bad = (job.steps ?? []).filter((s) => s.conclusion === 'failure').map((s) => s.name);
    if (bad.length) out.push(`    失敗した段：${bad.join('、')}`);
    const log = await run('gh', ['api', `repos/${o.repo}/actions/jobs/${c.id}/logs`]);
    if (log.code !== 0) { out.push('    （ログを取得できません）'); continue; }
    mkdirSync(o.logDir, { recursive: true });
    const file = join(o.logDir, `${c.id}.log`);
    writeFileSync(file, log.out);
    const sec = failedSection(log.out);
    const body = sec.lines.filter((l) => l.trim());
    for (const l of body.length <= o.excerpt ? body : excerpt(body.join('\n'), o.excerpt)) out.push(`    ${l}`); // 短ければ段の出力をそのまま
    out.push(`    （全文：${file}）`);
  }
  out.push(`ci: ${o.sha.slice(0, 7)} 失敗 ${failed}・実行中 ${pending}・計 ${checks.length}`);
  return { code: failed ? 1 : pending ? 3 : 0, lines: out };
}

const execRunner: Runner = (cmd, args) => new Promise((res) => {
  execFile(cmd, args, { maxBuffer: 1 << 28 }, (err, stdout, stderr) => res({ code: err ? ((err as { code?: number }).code ?? 1) : 0, out: err ? `${stdout}${stderr}` : stdout }));
});

export async function main(argv: string[], run: Runner = execRunner): Promise<number> {
  let sha = '', n = 30;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--sha') sha = argv[++i] ?? '';
    else if (argv[i] === '--excerpt') n = Number(argv[++i] ?? 30);
    else throw new Error(`unknown option: ${argv[i]}`);
  }
  const repo = githubRepo((await run('git', ['remote', 'get-url', 'origin'])).out);
  if (!repo) throw new Error('origin が GitHub のリポジトリではありません');
  if (!sha) sha = (await run('git', ['rev-parse', 'HEAD'])).out.trim();
  const r = await ciStatus(run, { repo, sha, excerpt: n, logDir: join(process.cwd(), '.cache', 'ci') });
  for (const l of r.lines) console.log(l);
  return r.code;
}

if (isMainModule(import.meta.url)) {
  main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error((e as Error).message); process.exit(2); });
}
