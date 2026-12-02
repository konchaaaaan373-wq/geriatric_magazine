/**
 * 完了の定義（AGENTS.md §4）の検査を順に実行し、1段1行の短い結果だけを表示する（AGENTS.md §6、L0＝非AI）。
 *   npm run gate                     # verify:repo → check → test → test:db → build
 *   npm run gate -- --e2e            # 画面を変えたとき：build:preview → e2e を足す
 *   npm run gate -- --only test,check
 *   npm run gate -- --no-cache       # 同じ入力での合格の記録を使わず、すべて実行する
 * 全文のログは .cache/gate/<段>.log に残す。失敗した段だけ、誤りらしい行を抜き出して表示する。
 * 同じ入力（Git の木・作業中の差分・管理外の新規ファイル・Node の版・関係する環境変数・Git 管理外の入力ファイル）で
 * 合格済みの段は「記録あり」として飛ばす。入力が1文字でも変われば実行し直す。ただし docs/ と最上位の *.md だけの変更は
 * 境界検査（verify:repo）だけをやり直す（ほかの段はこれらを読まない）。CI はこのスクリプトを使わず、毎回すべて実行する。
 */
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMainModule } from '../pipeline/is-main.ts';

export interface Step {
  name: string;
  /** npm run に渡すスクリプト名（順に実行し、最初の失敗で止める） */
  scripts: string[];
  /** 結果に影響する環境変数 */
  env: string[];
  /** Git 管理外で、結果に影響する入力ファイル（存在すれば内容を指紋に含める） */
  ignoredInputs: string[];
  /** 文書だけのファイルの変更も指紋に含めるか（境界検査だけ true） */
  docs?: boolean;
}

const SNAPSHOT_ENV = ['SNAPSHOT_FILE', 'SNAPSHOT_CHANNEL'];

export const STEPS: Step[] = [
  { name: 'verify:repo', scripts: ['verify:repo'], env: [], ignoredInputs: [], docs: true },
  { name: 'check', scripts: ['check'], env: [], ignoredInputs: ['data/snapshots/preview/snapshot.json'] },
  { name: 'test', scripts: ['test'], env: [], ignoredInputs: [] },
  { name: 'test:db', scripts: ['test:db'], env: ['DATABASE_URL_TEST'], ignoredInputs: [] },
  { name: 'build', scripts: ['build'], env: SNAPSHOT_ENV, ignoredInputs: [] },
  { name: 'e2e', scripts: ['build:preview', 'e2e'], env: SNAPSHOT_ENV, ignoredInputs: ['data/snapshots/preview/snapshot.json'] },
];
export const DEFAULT_STEPS = ['verify:repo', 'check', 'test', 'test:db', 'build'];

export interface Options { steps: string[]; cache: boolean; bail: boolean; excerpt: number }

export function parseArgs(argv: string[]): Options {
  const o: Options = { steps: [...DEFAULT_STEPS], cache: true, bail: false, excerpt: 40 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--e2e') o.steps.push('e2e');
    else if (a === '--no-cache') o.cache = false;
    else if (a === '--bail') o.bail = true;
    else if (a === '--only') o.steps = (argv[++i] ?? '').split(',').filter(Boolean);
    else if (a === '--excerpt') o.excerpt = Number(argv[++i] ?? 40);
    else throw new Error(`unknown option: ${a}`);
  }
  const unknown = o.steps.filter((s) => !STEPS.some((x) => x.name === s));
  if (unknown.length) throw new Error(`unknown step: ${unknown.join(', ')}（${STEPS.map((s) => s.name).join(' / ')}）`);
  o.steps = [...new Set(o.steps)];
  return o;
}

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;
export const stripAnsi = (s: string): string => s.replace(ANSI, '');

const SUMMARY: RegExp[] = [
  /^\s*Test Files\s+\S.*$/, // vitest
  /^\s*Tests\s+\d.*$/,
  /^\s*-\s+\d+\s+(errors?|warnings?)\s*$/, // astro check
  /page\(s\) built in/, // astro build
  /leak check passed|boundary check passed|preview build check passed/,
  /^\s*\d+\s+(passed|failed|flaky|skipped)\b/, // playwright
];
const ERROR = /(FAIL\b|✗|×|\bError\b|error TS\d+|AssertionError|Expected|Received|FAILED|violation)/;

/** 合格した段の1行の要約（見つからなければ最後の空でない行） */
export function summarize(log: string): string {
  const lines = stripAnsi(log).split(/\r?\n/);
  const hits = lines.filter((l) => SUMMARY.some((r) => r.test(l))).map((l) => l.trim().replace(/^\d\d:\d\d:\d\d\s+/, '').replace(/\s+/g, ' '));
  if (hits.length) return [...new Set(hits)].join(' | ');
  return lines.map((l) => l.trim()).filter(Boolean).at(-1) ?? '';
}

const CAUSE = /^\s*(\w*Error\b|error\b)[:\s]/;

/**
 * 失敗した段から、誤りらしい行（重複を除く）を最大 n 行。原因の行（`error: …` `TypeError: …`）を先に、
 * 失敗した試験の行（FAIL …）を後に並べる（原因が FAIL の行に埋もれないように）。なければ末尾 n 行
 */
export function excerpt(log: string, n: number): string[] {
  const lines = stripAnsi(log).split(/\r?\n/).map((l) => l.replace(/\s+$/, ''));
  const seen = new Set<string>();
  const causes: string[] = [];
  const others: string[] = [];
  for (const l of lines) {
    if (!ERROR.test(l) && !CAUSE.test(l)) continue;
    if (seen.has(l.trim())) continue;
    seen.add(l.trim());
    (CAUSE.test(l) ? causes : others).push(l);
  }
  const hits = [...causes, ...others].slice(0, n);
  return hits.length ? hits : lines.filter((l) => l.trim()).slice(-n);
}

const sha = (s: string | Buffer): string => createHash('sha256').update(s).digest('hex');
const git = (args: string[], cwd: string): Buffer => execFileSync('git', args, { cwd, maxBuffer: 1 << 30 });

/** 文書だけのファイル（docs/ と最上位の *.md）。検査・ビルドはこれらを読まない（読むのは境界検査だけ） */
export const isDocPath = (p: string): boolean => p.startsWith('docs/') || (!p.includes('/') && p.endsWith('.md'));

/**
 * 作業ツリーの指紋：HEAD の各ファイル + 未コミットの差分 + 管理外の新規ファイルの名前と内容。
 * withDocs=false なら文書だけのファイルを除く（文書だけの変更で試験・ビルドをやり直さない）
 */
export function treeFingerprint(cwd: string, withDocs = true): string {
  const keep = (p: string) => withDocs || !isDocPath(p);
  const h = createHash('sha256');
  for (const line of git(['ls-tree', '-r', '-z', 'HEAD'], cwd).toString().split('\0')) {
    if (line && keep(line.slice(line.indexOf('\t') + 1))) h.update(line + '\n');
  }
  const pathspec = withDocs ? [] : ['--', '.', ':(exclude,top)docs', ':(exclude,top,glob)*.md'];
  h.update(git(['diff', 'HEAD', '--binary', ...pathspec], cwd));
  const untracked = git(['ls-files', '--others', '--exclude-standard', '-z'], cwd).toString().split('\0').filter((f) => f && keep(f)).sort();
  for (const f of untracked) {
    h.update(`\0${f}\0`);
    try { h.update(readFileSync(join(cwd, f))); } catch { h.update('(unreadable)'); }
  }
  return h.digest('hex');
}

/** 段の指紋：作業ツリー + Node の版 + 段の定義 + 関係する環境変数 + Git 管理外の入力ファイル */
export function stepFingerprint(step: Step, tree: string, env: NodeJS.ProcessEnv, cwd: string, node = process.version): string {
  const parts = [tree, node, JSON.stringify(step.scripts)];
  for (const k of step.env) parts.push(`${k}=${sha(env[k] ?? '')}`);
  const files = [...step.ignoredInputs];
  if (step.env.includes('SNAPSHOT_FILE') && env['SNAPSHOT_FILE']) files.push(env['SNAPSHOT_FILE']);
  for (const f of files) {
    const p = join(cwd, f);
    parts.push(`${f}:${existsSync(p) ? sha(readFileSync(p)) : '-'}`);
  }
  return sha(parts.join('\n'));
}

interface Record_ { fingerprint: string; passedAt: string; summary: string }
type State = Record<string, Record_>;

function loadState(file: string): State {
  try { return JSON.parse(readFileSync(file, 'utf8')) as State; } catch { return {}; }
}

function runScript(script: string, cwd: string, log: NodeJS.WritableStream): Promise<number> {
  return new Promise((res) => {
    const child = spawn('npm', ['run', '--silent', script], { cwd, env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' } });
    log.write(`$ npm run ${script}\n`);
    child.stdout.on('data', (d) => log.write(d));
    child.stderr.on('data', (d) => log.write(d));
    child.on('close', (code) => res(code ?? 1));
    child.on('error', (e) => { log.write(String(e)); res(1); });
  });
}

const sec = (ms: number): string => `${(ms / 1000).toFixed(1)}s`;

export async function main(argv: string[], cwd = process.cwd()): Promise<number> {
  const opts = parseArgs(argv);
  const dir = join(cwd, '.cache', 'gate');
  mkdirSync(dir, { recursive: true });
  const stateFile = join(dir, 'state.json');
  const state = loadState(stateFile);
  const trees = new Map<boolean, string>();
  const tree = (docs: boolean) => trees.get(docs) ?? trees.set(docs, treeFingerprint(cwd, docs)).get(docs)!;
  let passed = 0, cached = 0, failed = 0;
  for (const name of opts.steps) {
    const step = STEPS.find((s) => s.name === name)!;
    const fp = stepFingerprint(step, tree(!!step.docs), process.env, cwd);
    const prev = state[name];
    if (opts.cache && prev?.fingerprint === fp) {
      console.log(`= ${name.padEnd(12)} 記録あり（同じ入力で ${prev.passedAt} に合格）${prev.summary ? `  ${prev.summary}` : ''}`);
      cached++;
      continue;
    }
    const logFile = join(dir, `${name.replace(/[^a-z0-9]+/gi, '-')}.log`);
    const log = createWriteStream(logFile);
    const t0 = Date.now();
    let code = 0;
    for (const s of step.scripts) {
      code = await runScript(s, cwd, log);
      if (code !== 0) break;
    }
    await new Promise<void>((r) => log.end(r));
    const text = readFileSync(logFile, 'utf8');
    if (code === 0) {
      const summary = summarize(text);
      console.log(`✓ ${name.padEnd(12)} ${sec(Date.now() - t0).padStart(7)}  ${summary}`);
      state[name] = { fingerprint: fp, passedAt: new Date().toISOString().slice(0, 19) + 'Z', summary };
      passed++;
    } else {
      console.log(`✗ ${name.padEnd(12)} ${sec(Date.now() - t0).padStart(7)}  終了コード ${code}（全文：${logFile.slice(cwd.length + 1)}）`);
      for (const l of excerpt(text, opts.excerpt)) console.log(`    ${l}`);
      delete state[name];
      failed++;
    }
    writeFileSync(stateFile, JSON.stringify(state, null, 2));
    if (failed && opts.bail) break;
  }
  console.log(`gate: 合格 ${passed}・記録あり ${cached}・失敗 ${failed}`);
  return failed ? 1 : 0;
}

if (isMainModule(import.meta.url)) {
  main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error((e as Error).message); process.exit(2); });
}
