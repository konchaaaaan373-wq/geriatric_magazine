/**
 * 原典リンクの到達確認（バックログ照合 C8・O05、読み取り専用）。本人の PC で実行する（この開発環境は外部の多くに接続できない）。
 *   npm run links:check                       … 公開用スナップショットの原典リンク（研究の DOI・PubMed、基本概念の原典）
 *   npm run links:check -- --db               … 加えて正本DBの原典（reference_sources：監修前の下書きが引用するものも）
 *   npm run links:check -- --file <snapshot>  … 別のスナップショット
 * 何も書き込まない。到達できないリンクがあれば一覧を出し、終了コード1。
 */
import '../pipeline/load-env.ts';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import pg from 'pg';
import type { Snapshot } from '../pipeline/snapshot-types.ts';
import { PUBLISHED_PUBLIC_SNAPSHOT } from '../pipeline/published-snapshot.ts';

export interface LinkTarget { url: string; where: string }
export interface LinkResult extends LinkTarget { ok: boolean; status: number | null; error?: string; finalUrl?: string }

/** スナップショットから原典リンクを集める（同じ URL は1回だけ確かめ、出どころはまとめる） */
export function snapshotLinks(snap: Snapshot): LinkTarget[] {
  const out: LinkTarget[] = [];
  for (const e of snap.evidence) for (const i of e.identifiers) if (i.url) out.push({ url: i.url, where: `研究 ${e.evidence_id}（${i.type}）` });
  for (const s of snap.concept_sources ?? []) if (s.url) out.push({ url: s.url, where: `基本概念の原典 ${s.source_key}` });
  return dedupe(out);
}

export function dedupe(list: LinkTarget[]): LinkTarget[] {
  const m = new Map<string, LinkTarget>();
  for (const t of list) {
    const cur = m.get(t.url);
    m.set(t.url, cur ? { url: t.url, where: `${cur.where}、${t.where}` } : t);
  }
  return [...m.values()];
}

/** 1件を確かめる。HEAD を拒むサイトがあるので、405・403・501 なら GET で確かめ直す。リダイレクトはたどる */
export async function checkOne(t: LinkTarget, timeoutMs = 15_000): Promise<LinkResult> {
  const attempt = async (method: 'HEAD' | 'GET') => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const r = await fetch(t.url, { method, redirect: 'follow', signal: ctrl.signal, headers: { 'user-agent': 'link-check (geriatrics-magazine)' } });
      if (method === 'GET') await r.body?.cancel().catch(() => undefined);
      return r;
    } finally {
      clearTimeout(timer);
    }
  };
  try {
    let r = await attempt('HEAD');
    if ([403, 405, 501].includes(r.status)) r = await attempt('GET');
    return { ...t, ok: r.status < 400, status: r.status, ...(r.url && r.url !== t.url ? { finalUrl: r.url } : {}) };
  } catch (e) {
    return { ...t, ok: false, status: null, error: (e as Error).name === 'AbortError' ? 'timeout' : (e as Error).message };
  }
}

export async function checkLinks(list: LinkTarget[], opts: { concurrency?: number; timeoutMs?: number } = {}): Promise<LinkResult[]> {
  const results: LinkResult[] = new Array(list.length);
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const i = next++;
      results[i] = await checkOne(list[i]!, opts.timeoutMs);
    }
  };
  await Promise.all(Array.from({ length: Math.min(opts.concurrency ?? 4, list.length) }, worker));
  return results;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const { values } = parseArgs({ options: { db: { type: 'boolean', default: false }, file: { type: 'string' } } });
  const snap = JSON.parse(readFileSync(resolve(values.file ?? PUBLISHED_PUBLIC_SNAPSHOT), 'utf8')) as Snapshot;
  let targets = snapshotLinks(snap);
  if (values.db) {
    const client = new pg.Client({ connectionString: process.env['DATABASE_URL'] });
    await client.connect();
    try {
      const rows = (await client.query<{ source_key: string; url: string }>(`SELECT source_key, url FROM reference_sources WHERE url IS NOT NULL ORDER BY source_key`)).rows;
      targets = dedupe([...targets, ...rows.map((r) => ({ url: r.url, where: `原典（正本DB）${r.source_key}` }))]);
    } finally {
      await client.end();
    }
  }
  const results = await checkLinks(targets);
  const broken = results.filter((r) => !r.ok);
  console.log(`原典リンク ${results.length} 件を確認：到達 ${results.length - broken.length}・到達できない ${broken.length}`);
  for (const b of broken) console.log(`✗ ${b.status ?? b.error}  ${b.url}\n    ${b.where}`);
  process.exit(broken.length ? 1 : 0);
}
