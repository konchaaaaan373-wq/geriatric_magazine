/**
 * 手元の正本DB・監修作業台の点検（優先①、読み取り専用）。本人の PC（Mac）で最初に、また困ったときに実行する。
 *   npm run doctor
 * Node・.env・PostgreSQL への接続・移行・種データ・監修者の登録と役割・パスフレーズ・PubMed の抄録の利用許可・
 * 取り込んだ研究と基本概念・非公開の置き場所・公開用スナップショットの生成元を確かめ、次にすることを示す。
 * 公開の準備（作業台が 127.0.0.1:4330 で待ち受けているか・公開用 PR の git の前提と gh・承認済みで公開待ちの内容と保留）も示す。
 *   npm run doctor -- --asset <asset_id> [--asset …]   … ページごとの現在の版・公開中の版・照合・阻害事項・原典の利用判断
 * DB には SELECT だけを送り、何も書き込まない（公開用 PR の前提を確かめるため git fetch で origin/main は取得する）。接続文字列のパスワードは表示しない。
 */
import { correctionsAccepting, loadOrganization, pendingKeys } from '../src/lib/organization.ts';
import '../pipeline/load-env.ts';
import { execFileSync } from 'node:child_process';
import { createConnection } from 'node:net';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { sha256 } from '../pipeline/hash.ts';
import { MIGRATIONS_DIR } from '../pipeline/migrate.ts';
import { isMainModule } from '../pipeline/is-main.ts';
import { preflight } from '../pipeline/review/publish-pr.ts';
import { spawnRunner, type Runner } from '../pipeline/review/publish-run.ts';

export type Level = 'ok' | 'warn' | 'fail' | 'info';
export interface Check { key: string; level: Level; title: string; detail: string; next?: string }

const ROLES = ['verifier', 'medical_reviewer', 'rights_reviewer', 'publisher', 'adjudicator'] as const;
const ROLE_JA: Record<string, string> = { verifier: '原文照合', medical_reviewer: '医学監修', rights_reviewer: '利用条件', publisher: '公開', adjudicator: '裁定' };
const DOC = 'docs/operations/local-canonical-db.md';

/** 接続文字列のパスワードを伏せる */
export function maskUrl(url: string): string {
  try {
    const u = new URL(url);
    if (u.password) u.password = '***';
    return u.toString();
  } catch {
    return '（URL として読めません）';
  }
}

function versionAtLeast(v: string, min: string): boolean {
  const a = v.replace(/^v/, '').split('.').map(Number);
  const b = min.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
}

/** DB に関係しない点検（Node・.env・置き場所） */
export function localChecks(env: NodeJS.ProcessEnv, cwd: string): Check[] {
  const out: Check[] = [];
  const pkg = existsSync(join(cwd, 'package.json')) ? JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8')) as { name?: string; engines?: { node?: string } } : null;
  if (!pkg) out.push({ key: 'repo', level: 'fail', title: 'リポジトリの直下で実行していません', detail: cwd, next: 'clone したフォルダに移動してから npm run doctor' });
  const min = pkg?.engines?.node?.replace(/^>=/, '') ?? '22.23.4';
  out.push(versionAtLeast(process.version, min)
    ? { key: 'node', level: 'ok', title: `Node.js ${process.version}`, detail: `必要：${min} 以上` }
    : { key: 'node', level: 'fail', title: `Node.js ${process.version} は古い`, detail: `必要：${min} 以上`, next: 'Node.js を更新する（macOS：brew upgrade node、または nvm）' });
  const hasEnv = existsSync(join(cwd, '.env'));
  const url = env['DATABASE_URL'] ?? '';
  if (!url) {
    out.push({ key: 'env', level: 'fail', title: 'DATABASE_URL が設定されていない', detail: hasEnv ? '.env はあるが DATABASE_URL がない' : '.env がない', next: `cp .env.example .env → DATABASE_URL を自分の PostgreSQL に合わせる（${DOC} §2）` });
  } else {
    const name = (() => { try { return new URL(url).pathname.slice(1); } catch { return ''; } })();
    const risky = /test|restore|drill/.test(name);
    out.push(risky
      ? { key: 'env', level: 'fail', title: `DB 名「${name}」は試験・復元訓練が作り直す名前`, detail: maskUrl(url), next: 'DB 名を gm_canonical などに変える（試験が DB を消すため）' }
      : { key: 'env', level: 'ok', title: `接続先 ${maskUrl(url)}`, detail: hasEnv ? '.env から読み込み' : '環境変数から' });
  }
  // 非公開の受け渡しの置き場所（Git に入らないこと）
  const priv = join(cwd, 'private-reference');
  let ignored = false;
  try { execFileSync('git', ['check-ignore', '-q', 'private-reference/x.json'], { cwd, stdio: 'ignore' }); ignored = true; } catch { ignored = false; }
  const files = existsSync(priv) ? readdirSync(priv).filter((f) => f.endsWith('.json')) : [];
  out.push(!ignored
    ? { key: 'private', level: 'fail', title: 'private-reference/ が Git の管理外になっていない', detail: '.gitignore を確認', next: '.gitignore に /private-reference/ があるか確かめる（未監修の医学本文を公開リポジトリに入れないため）' }
    : files.length
      ? { key: 'private', level: 'ok', title: `private-reference/ に ${files.length} 件の受け渡し`, detail: files.slice(0, 3).join('、') + (files.length > 3 ? ' ほか' : '') + '（Git 管理外）' }
      : { key: 'private', level: 'info', title: 'private-reference/ に受け渡しがない', detail: '基本概念を取り込むときに使う（Git 管理外）', next: '非公開 Drive の Reference_Concepts_20261130 から Reference_Cluster_Bundle_20261130.json を private-reference/ に置く（docs/runbook-reference.md §1）' });
  // バックアップ（npm run backup）は PATH 上の pg_dump・pg_restore を使う。Homebrew の postgresql@16 は keg-only で PATH に入らないことがある
  out.push(pgDumpCheck());
  return out;
}

/** pg_dump の有無と版。サーバーより古い pg_dump はバックアップに失敗する */
export function pgDumpCheck(serverMajor?: number): Check {
  let v = '';
  try { v = execFileSync('pg_dump', ['--version'], { encoding: 'utf8' }).trim(); } catch { v = ''; }
  if (!v) return { key: 'pg_dump', level: 'warn', title: 'pg_dump が見つからない（バックアップに必要）', detail: 'Homebrew の postgresql@16 は PATH に入らないことがある',
    next: "PATH に PostgreSQL 16 の bin を足す：echo 'export PATH=\"$(brew --prefix postgresql@16)/bin:$PATH\"' >> ~/.zshrc → 端末を開き直す" };
  const major = Number(v.match(/(\d+)(?:\.\d+)?\s*$/)?.[1] ?? v.match(/\s(\d+)\./)?.[1] ?? 0);
  if (serverMajor && major && major < serverMajor) return { key: 'pg_dump', level: 'warn', title: `pg_dump ${major} はサーバー ${serverMajor} より古い`, detail: v, next: `PostgreSQL ${serverMajor} の pg_dump が先に見つかるよう PATH を直す` };
  return { key: 'pg_dump', level: 'ok', title: v, detail: 'バックアップ（npm run backup）に使う' };
}

/** DB の点検（SELECT だけ） */
export async function dbChecks(client: pg.ClientBase, migrationsDir = MIGRATIONS_DIR): Promise<Check[]> {
  const out: Check[] = [];
  const q = async <T extends pg.QueryResultRow>(sql: string, params: unknown[] = []) => (await client.query<T>(sql, params)).rows;
  const one = async (sql: string, params: unknown[] = []) => Number((await q<{ n: string }>(sql, params))[0]?.n ?? 0);
  const files = readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
  const hasTable = async (t: string) => (await q(`SELECT to_regclass($1) AS t`, [`public.${t}`]))[0]?.['t'] != null;
  if (!(await hasTable('schema_migrations'))) {
    out.push({ key: 'migrate', level: 'fail', title: '移行が未適用（空の DB）', detail: `移行ファイル ${files.length} 件`, next: `npm run setup:local（${DOC} §3）` });
    return out;
  }
  const applied = new Map((await q<{ version: string; checksum: string }>(`SELECT version, checksum FROM schema_migrations`)).map((r) => [r.version, r.checksum]));
  const pending = files.filter((f) => !applied.has(f));
  const changed = files.filter((f) => applied.has(f) && applied.get(f) !== sha256(readFileSync(join(migrationsDir, f), 'utf8')));
  if (changed.length) out.push({ key: 'migrate', level: 'fail', title: `適用済みの移行が書き換えられている（${changed.length}件）`, detail: changed.join('、'), next: 'main を取り込み直す。直らなければ相談（適用済みの移行は編集しない決まり）' });
  else if (pending.length) out.push({ key: 'migrate', level: 'warn', title: `未適用の移行 ${pending.length} 件`, detail: pending.join('、'), next: 'npm run setup:local（何度実行してもよい。人の判断は上書きしない）' });
  else out.push({ key: 'migrate', level: 'ok', title: `移行 ${files.length} 件すべて適用済み`, detail: files.at(-1) ?? '' });
  if (pending.length && !(await hasTable('reviewers'))) return out;

  const sources = await one(`SELECT count(*) AS n FROM sources`);
  out.push(sources ? { key: 'seed', level: 'ok', title: `種データあり（情報源 ${sources}）`, detail: '' }
    : { key: 'seed', level: 'fail', title: '種データがない', detail: '', next: 'npm run setup:local' });

  const reviewers = await q<{ reviewer_id: string; roles: string[]; public_credit_allowed: boolean; has_pass: boolean; locked: boolean }>(`
    SELECT u.reviewer_id, u.roles, u.public_credit_allowed, (c.reviewer_id IS NOT NULL) AS has_pass, COALESCE(c.locked_until > now(), false) AS locked
      FROM reviewers u LEFT JOIN reviewer_credentials c ON c.reviewer_id = u.reviewer_id
     WHERE u.active ORDER BY u.reviewer_id`);
  if (!reviewers.length) {
    out.push({ key: 'reviewer', level: 'fail', title: '監修者が登録されていない', detail: '', next: `npm run review -- add-reviewer <ID> "表示名" ${ROLES.join(',')}（${DOC} §4）` });
  } else {
    const missing = ROLES.filter((r) => !reviewers.some((u) => (u.roles ?? []).includes(r)));
    out.push(missing.length
      ? { key: 'roles', level: 'fail', title: `役割を持つ人がいない：${missing.map((r) => ROLE_JA[r]).join('・')}`, detail: reviewers.map((u) => `${u.reviewer_id}（${(u.roles ?? []).map((r) => ROLE_JA[r] ?? r).join('・') || '役割なし'}）`).join('、'), next: `npm run review -- grant <ID> ${missing.join(' ')}` }
      : { key: 'roles', level: 'ok', title: '5つの役割がそろっている', detail: reviewers.map((u) => `${u.reviewer_id}（${(u.roles ?? []).length}役割）`).join('、') });
    const noPass = reviewers.filter((u) => !u.has_pass).map((u) => u.reviewer_id);
    const locked = reviewers.filter((u) => u.locked).map((u) => u.reviewer_id);
    out.push(noPass.length
      ? { key: 'passphrase', level: 'fail', title: `パスフレーズが未設定：${noPass.join('、')}`, detail: '承認・公開・作業台の起動で必要', next: `npm run review -- set-passphrase ${noPass[0]}` }
      : locked.length
        ? { key: 'passphrase', level: 'warn', title: `パスフレーズの入力が続けて失敗し、ロック中：${locked.join('、')}`, detail: '一定時間後に解除される', next: '15分ほど待ってから作業台を起動する' }
        : { key: 'passphrase', level: 'ok', title: 'パスフレーズ設定済み', detail: '' });
    const credited = reviewers.filter((u) => u.public_credit_allowed).map((u) => u.reviewer_id);
    out.push({ key: 'credit', level: 'info', title: credited.length ? `監修者名の公開表示：${credited.join('、')}` : '監修者名は公開ページに出さない設定', detail: '既定は出さない（public_credit_allowed）', ...(credited.length ? {} : { next: '名前を公開してよい場合だけ docs/runbook-reference.md §0 の手順で有効にする' }) });
  }

  const abs = (await q<{ approved_by: string | null; acquire: string; publish: string }>(`SELECT approved_by, acquire, publish FROM source_permissions WHERE source_id='DB-PUBMED' AND data_kind='abstract'`))[0];
  out.push(abs?.approved_by
    ? { key: 'abstract', level: 'ok', title: `PubMed 抄録の利用許可を記録済み（取得 ${abs.acquire}・公開 ${abs.publish}）`, detail: `記録者 ${abs.approved_by}` }
    : { key: 'abstract', level: 'warn', title: 'PubMed 抄録の利用許可が未記録', detail: '抄録を内部DBに保存して AI の下書きに使う決定（2026-12-01）の記録', next: `${DOC} §4 の permit-source を実行する` });

  const kinds = Object.fromEntries((await q<{ asset_kind: string; n: string }>(`SELECT asset_kind, count(*) AS n FROM editorial_assets GROUP BY asset_kind`)).map((r) => [r.asset_kind, Number(r.n)]));
  const studies = await one(`SELECT count(*) AS n FROM records`);
  const cardsWaiting = await one(`SELECT count(*) AS n FROM editorial_assets WHERE asset_kind='evidence_card' AND editorial_status IN ('in_review','needs_recheck')`);
  const live = Object.fromEntries((await q<{ asset_kind: string; n: string }>(`SELECT a.asset_kind, count(*) AS n FROM live_assets l JOIN editorial_assets a USING (asset_id) GROUP BY a.asset_kind`)).map((r) => [r.asset_kind, Number(r.n)]));
  out.push(studies
    ? { key: 'content', level: 'ok', title: `研究 ${studies}・要約 ${kinds['evidence_summary'] ?? 0}・記事 ${kinds['article'] ?? 0}・書誌カード ${kinds['evidence_card'] ?? 0}（確認待ち ${cardsWaiting}）`, detail: `公開中：要約 ${live['evidence_summary'] ?? 0}・記事 ${live['article'] ?? 0}・カード ${live['evidence_card'] ?? 0}・基本概念 ${live['concept'] ?? 0}` }
    : { key: 'content', level: 'warn', title: '研究がまだ入っていない', detail: '', next: 'npm run setup:local（種データの書誌と書誌カードの作成。研究・記事の下書きは private-work-import/ に置いてから：docs/operations/local-canonical-db.md §8）' });
  out.push(kinds['concept']
    ? { key: 'concepts', level: 'ok', title: `基本概念 ${kinds['concept']} ページ`, detail: '作業台の「基本概念」で優先度1から照合する（docs/runbook-reference.md §2）' }
    : { key: 'concepts', level: 'info', title: '基本概念（Reference）はまだ取り込んでいない', detail: '', next: 'npm run import:reference -- private-reference/Reference_Cluster_Bundle_20261130.json（docs/runbook-reference.md §1）' });
  out.push(...await publishTargetChecks(client));
  return out;
}

/**
 * 一括公開（作業台の「承認済みをまとめて公開し、公開用 PR を作る」＝ publishApproved）が拾う内容と、保留中の内容。
 * 選ぶ条件は publishApproved と同じ（editorial_status='approved'）。公開できるかは公開時に DB が各版で確かめ直す。
 */
export async function publishTargetChecks(client: pg.ClientBase): Promise<Check[]> {
  const q = async <T extends pg.QueryResultRow>(sql: string) => (await client.query<T>(sql)).rows;
  const list = (rows: { asset_id: string }[], n = 12) => rows.slice(0, n).map((r) => r.asset_id).join('、') + (rows.length > n ? ` ほか ${rows.length - n} 件` : '');
  const byKind = (rows: { asset_kind: string }[]) => Object.entries(rows.reduce<Record<string, number>>((m, r) => ({ ...m, [r.asset_kind]: (m[r.asset_kind] ?? 0) + 1 }), {})).map(([k, v]) => `${k} ${v}`).join('・');
  const approved = await q<{ asset_id: string; asset_kind: string }>(`SELECT asset_id, asset_kind FROM editorial_assets WHERE editorial_status='approved' ORDER BY asset_kind, asset_id`);
  const held = await q<{ asset_id: string; asset_kind: string }>(`SELECT asset_id, asset_kind FROM editorial_assets WHERE editorial_status='needs_recheck' ORDER BY asset_kind, asset_id`);
  const out: Check[] = [approved.length
    ? { key: 'publish_waiting', level: 'info', title: `承認済み・公開待ち ${approved.length} 件（${byKind(approved)}）`, detail: list(approved), next: '作業台の「公開版のデータを更新」（/publish）→「承認済みをまとめて公開し、公開用 PR を作る」（docs/review-workbench.md）' }
    : { key: 'publish_waiting', level: 'info', title: '承認済み・公開待ちはない', detail: '一括公開で新しく公開されるものはない。公開を記録済みの内容の反映だけなら npm run publish:pr' }];
  if (held.length) out.push({ key: 'publish_held', level: 'info', title: `要再確認（保留）${held.length} 件（${byKind(held)}）`, detail: `${list(held)}。原典の版・確認範囲が変わり照合が失効したもの。再照合と承認まで公開されない（公開中なら外れる）`, next: '作業台で該当ページの失効した照合と原典の利用判断を確かめ直す（内訳：npm run doctor -- --asset <asset_id>）' });
  return out;
}

/** ページごとの公開の状態（読み取り専用）。チャットの記述ではなく正本DBの記録で判定するため */
export async function assetReport(client: pg.ClientBase, assetId: string): Promise<string> {
  const a = (await client.query<{ asset_kind: string; editorial_status: string; hold_reason: string | null; version_id: string; version_no: number; created_by_kind: string; live_version_no: number | null; approved: boolean; source_keys: string[] | null }>(
    `SELECT a.asset_kind, a.editorial_status, a.hold_reason, v.version_id, v.version_no, v.created_by_kind,
       (SELECT lv.version_no FROM live_assets l JOIN asset_versions lv ON lv.version_id=l.version_id WHERE l.asset_id=a.asset_id) AS live_version_no,
       has_valid_approval(a.asset_id, v.version_id) AS approved,
       ARRAY(SELECT jsonb_array_elements_text(COALESCE(v.body->'extra'->'source_keys', '[]'::jsonb))) AS source_keys
     FROM editorial_assets a JOIN asset_versions v ON v.version_id=a.current_version_id WHERE a.asset_id=$1`, [assetId])).rows[0];
  if (!a) return `✗ ${assetId}：見つからない（asset_id を確かめる。基本概念は concept-<ページID>）`;
  const lines = [`■ ${assetId}（${a.asset_kind}）：状態 ${a.editorial_status}${a.hold_reason ? `（${a.hold_reason}）` : ''}・現在 第${a.version_no}版（${a.created_by_kind === 'human' ? '人' : 'AI'}の版）・有効な承認 ${a.approved ? 'あり' : 'なし'}・公開中 ${a.live_version_no ? `第${a.live_version_no}版` : 'なし'}`];
  if (a.asset_kind === 'concept') {
    const items = (await client.query<{ n: number; unverified: number }>(
      `SELECT count(*)::int AS n, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM concept_blockers($1, $2) b WHERE b.kind='item_unverified' AND b.ref=c.item_id))::int AS unverified
         FROM asset_versions v, concept_items(v.body) c WHERE v.version_id=$2`, [assetId, a.version_id])).rows[0]!;
    const blockers = (await client.query<{ kind: string; n: number; refs: string }>(
      `SELECT kind, count(*)::int AS n, string_agg(ref, '、' ORDER BY ref) AS refs FROM concept_blockers($1, $2) GROUP BY kind ORDER BY kind`, [assetId, a.version_id])).rows;
    lines.push(`  項目 ${items.n}・照合済み ${items.n - items.unverified}・未照合 ${items.unverified}`);
    lines.push(blockers.length ? `  阻害事項：${blockers.map((b) => `${b.kind} ${b.n}（${b.refs.slice(0, 160)}）`).join('／')}` : '  照合・原典の阻害事項なし');
    if (a.source_keys?.length) {
      const src = (await client.query<{ source_key: string; rights_decision: string }>(`SELECT source_key, rights_decision FROM reference_sources WHERE source_key = ANY($1) ORDER BY source_key`, [a.source_keys])).rows;
      lines.push(`  原典 ${src.length}：${src.map((r) => `${r.source_key}=${r.rights_decision}`).join('・')}`);
    }
  }
  // 承認は、未解決の重大な確認事項（review_issues の blocking・open）があると DB が拒否する
  const issues = (await client.query<{ n: number; cats: string | null }>(
    `SELECT count(*)::int AS n, string_agg(DISTINCT category, '・') AS cats FROM review_issues WHERE asset_id=$1 AND status='open' AND severity='blocking'`, [assetId])).rows[0]!;
  lines.push(issues.n ? `  未解決の重大な確認事項 ${issues.n}（${issues.cats}）：作業台の「未解決の確認事項」で解決してから承認する` : '  未解決の重大な確認事項なし');
  return lines.join('\n');
}

/** 運営・編集・医学監修・訂正窓口の公開情報のうち、未定の項目（data/site/organization.json） */
export function organizationCheck(cwd: string): Check {
  try {
    const org = loadOrganization(cwd);
    // 受付フォームが準備中なら、それも未定として示す（画面は「準備中」。2026-12-08 再評価 REV-02）
    const pending = [...pendingKeys(org), ...(org.corrections.form_url && !correctionsAccepting(org) ? ['corrections_form（準備中：Netlify のフォーム検出を有効にしてから form_status を accepting に）'] : [])];
    return pending.length
      ? { key: 'organization', level: 'info', title: `運営者・訂正窓口などの公開情報：未定 ${pending.length} 項目`, detail: pending.join('・'), next: '決まった項目から data/site/organization.json に書き、PR を経て main へ（docs/operations/organization-profile.md）。誤りの受付窓口は最初の公開の前が望ましい' }
      : { key: 'organization', level: 'ok', title: '運営者・訂正窓口などの公開情報はすべて記入済み', detail: '' };
  } catch (e) {
    return { key: 'organization', level: 'warn', title: 'data/site/organization.json を読めない', detail: (e as Error).message, next: 'JSON の形式を確かめる' };
  }
}

/** 公開用スナップショットの生成元（正本DBから作ったか） */
export function snapshotCheck(cwd: string): Check {
  const p = join(cwd, 'data/published/public/snapshot.json');
  if (!existsSync(p)) return { key: 'snapshot', level: 'warn', title: '公開用スナップショットがない', detail: p, next: 'npm run snapshot:publish -- --source db' };
  const meta = (JSON.parse(readFileSync(p, 'utf8')) as { meta?: { source?: string; generated_at?: string; counts?: Record<string, number> } }).meta ?? {};
  const fromDb = meta.source === 'database' || meta.source === 'db';
  return { key: 'snapshot', level: 'info', title: `公開用スナップショット：${fromDb ? '正本DBから生成' : '試作の入力（fixture）から生成'}・${meta.generated_at?.slice(0, 10) ?? '日付不明'}`, detail: meta.counts ? Object.entries(meta.counts).map(([k, v]) => `${k} ${v}`).join('・') : '', ...(fromDb ? {} : { next: '最初に承認・公開した後、npm run snapshot:publish -- --source db で正本DBから作り直す' }) };
}

export const WORKBENCH_PORT = 4330;

/** 手元のポートで何かが待ち受けているか（接続拒否なら起動していない） */
export function portOpen(port: number, host = '127.0.0.1', timeoutMs = 1000): Promise<boolean> {
  return new Promise((resolve) => {
    const sock = createConnection({ port, host });
    const done = (v: boolean) => { sock.destroy(); resolve(v); };
    sock.setTimeout(timeoutMs, () => done(false));
    sock.once('connect', () => done(true));
    sock.once('error', () => done(false));
  });
}

/** 作業台（review:serve）は端末で起動している間だけ動く。127.0.0.1:4330 の接続拒否は「起動していない」 */
export function workbenchCheck(listening: boolean, port = WORKBENCH_PORT): Check {
  return listening
    ? { key: 'workbench', level: 'ok', title: `作業台が起動中（http://127.0.0.1:${port}/）`, detail: '公開は上部の「公開版のデータを更新」（/publish）' }
    : { key: 'workbench', level: 'info', title: `作業台は起動していない（127.0.0.1:${port} に接続できない）`, detail: '作業台は起動した端末を開いている間だけ動く。端末を閉じる・ログアウト・再起動で止まる',
      next: `npm run review:serve -- --reviewer <自分のID>（パスフレーズを入力し、その端末は開いたままにする）→ ブラウザで http://127.0.0.1:${port}/publish` };
}

/** 公開用 PR の前提（publish-pr.ts の preflight と同じ判定）と gh のログイン */
export async function publishReadinessChecks(run: Runner): Promise<Check[]> {
  const problem = await preflight(run);
  const gh = await run('gh', ['auth', 'status']).catch(() => ({ code: 1, out: '' }));
  const first = problem?.split('\n')[0] ?? '';
  return [
    problem
      ? { key: 'publish_git', level: 'warn', title: '公開用 PR の前提が未達（このままでは一括公開の記録も PR も作られない）', detail: first, next: first }
      : { key: 'publish_git', level: 'ok', title: '公開用 PR の前提を満たす（main・origin と一致・未コミットの変更なし）', detail: '' },
    gh.code === 0
      ? { key: 'gh', level: 'ok', title: 'gh でログイン済み（公開用 PR を自動で作る）', detail: '' }
      : { key: 'gh', level: 'info', title: 'gh が使えない（公開用 PR は自動で作られず、GitHub の比較ページの URL が出る）', detail: '', next: 'brew install gh → gh auth login（任意。比較ページから手で PR を作ってもよい）' },
  ];
}

const STEP_ORDER = ['repo', 'node', 'env', 'connect', 'migrate', 'seed', 'reviewer', 'roles', 'passphrase', 'abstract', 'content', 'private', 'concepts', 'snapshot', 'organization', 'pg_dump', 'credit', 'publish_held', 'publish_git', 'gh', 'workbench', 'publish_waiting'];

const MARK: Record<Level, string> = { ok: '✓', warn: '!', fail: '✗', info: '·' };

export function format(checks: Check[]): string {
  const lines = checks.map((c) => `${MARK[c.level]} ${c.title}${c.detail ? `\n    ${c.detail}` : ''}`);
  // 次にすることは、準備の順番（設定 → 接続 → 移行 → 登録 → 許可 → 取込 → 公開）に並べる
  const next = checks.filter((c) => c.next && c.level !== 'ok');
  // 基本概念を取り込み済みなら、受け渡しの置き場所の案内は出さない
  const imported = checks.some((c) => c.key === 'concepts' && c.level === 'ok');
  const steps = next.filter((c) => !(imported && c.key === 'private'));
  steps.sort((a, b) => STEP_ORDER.indexOf(a.key) - STEP_ORDER.indexOf(b.key));
  return [
    '正本DB・監修作業台の点検（読み取り専用）', '', ...lines, '',
    steps.length ? '次にすること（上から順に）：' : 'すべて整っています。作業台を起動できます：npm run review:serve -- --reviewer <自分のID>',
    ...steps.map((c, i) => `  ${i + 1}. ${c.next}`),
  ].join('\n');
}

const isMain = isMainModule(import.meta.url);
if (isMain) {
  const cwd = process.cwd();
  const checks = localChecks(process.env, cwd);
  const argv = process.argv.slice(2);
  const assetIds = argv.flatMap((a, i) => (argv[i - 1] === '--asset' ? [a] : []));
  const assetReports: string[] = [];
  const url = process.env['DATABASE_URL'];
  if (url && !checks.some((c) => c.key === 'env' && c.level === 'fail')) {
    const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5000 });
    try {
      await client.connect();
      await client.query('BEGIN READ ONLY');
      const sv = (await client.query<{ v: string }>(`SELECT current_setting('server_version') AS v`)).rows[0]!.v;
      checks.push({ key: 'connect', level: 'ok', title: 'PostgreSQL に接続できた', detail: sv });
      const i = checks.findIndex((c) => c.key === 'pg_dump');
      if (i >= 0) checks[i] = pgDumpCheck(Number(sv.split('.')[0]));
      checks.push(...await dbChecks(client));
      for (const id of assetIds) assetReports.push(await assetReport(client, id));
      await client.query('ROLLBACK');
    } catch (e) {
      const msg = (e as Error).message;
      const missingDb = /does not exist/.test(msg) && /database/.test(msg);
      // Homebrew の PostgreSQL は、macOS のユーザー名がスーパーユーザーで、postgres ロールがないことが多い
      const missingRole = /role "[^"]+" does not exist/.test(msg);
      checks.push({ key: 'connect', level: 'fail', title: missingDb ? 'DB がまだない' : missingRole ? 'DATABASE_URL のユーザーが PostgreSQL にない' : 'PostgreSQL に接続できない', detail: msg.replace(/postgres(?:ql)?:\/\/\S+/g, '***'),
        next: missingDb ? 'npm run setup:local（DB を作り、移行・種データを入れる）'
          : missingRole ? `.env の DATABASE_URL のユーザーを macOS のユーザー名にする（例 postgres://${process.env['USER'] ?? '<ユーザー名>'}@127.0.0.1:5432/gm_canonical。Homebrew の PostgreSQL には postgres ロールがないことが多い）`
            : 'PostgreSQL を起動する（macOS：brew services start postgresql@16）。.env のユーザー・パスワード・ポート（Homebrew の既定は 5432）を確かめる' });
    } finally {
      await client.end().catch(() => undefined);
    }
  }
  checks.push(snapshotCheck(cwd), organizationCheck(cwd));
  checks.push(workbenchCheck(await portOpen(WORKBENCH_PORT)), ...await publishReadinessChecks(spawnRunner(cwd)));
  console.log(format(checks));
  if (assetReports.length) console.log(['', 'ページごとの状態（正本DBの記録）', ...assetReports].join('\n'));
  process.exit(checks.some((c) => c.level === 'fail') ? 1 : 0);
}
