/**
 * 性能確認：模式データ（実在しない研究）を N 件生成し、ビルド時間・出力量・検索索引の大きさ・
 * 一覧の絞り込み時間を測る。結果は perf-out/results.json に保存する。
 * トップの HTML の大きさ（件数が増えても長くならないこと）と、横断検索（/search/）の索引の大きさ・検索時間も測る。
 * PERF_KEEP=1 で生成物（perf-out/dist-N）を残す（多数件のときの画面を確かめるため）。
 * 使い方：tsx scripts/perf.ts 1000 10000 50000
 * 模式データは題名に「模式」と入れ、識別子は付けない（実在の論文と混同させない）。
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, statSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { EvidenceView, Snapshot } from '../pipeline/snapshot-types.ts';
import { filterAndSort, searchKey, type IndexItem } from '../src/lib/search.ts';
import { toIndexItem } from '../src/lib/evidence-index.ts';
import { siteKey, siteSearch, type SiteItem } from '../src/lib/site-search.ts';

const root = resolve(import.meta.dirname, '..');
const base = JSON.parse(readFileSync(join(root, 'data/snapshots/preview/snapshot.json'), 'utf8')) as Snapshot;
const template = base.evidence[0]!;
const designs = [...new Map(base.evidence.filter((e) => e.design).map((e) => [e.design!.code, e.design!])).values()];
const words = ['フレイル', '減処方', 'サルコペニア', '転倒', 'せん妄', '認知症', '在宅医療', '栄養', '多職種連携', 'ポリファーマシー'];

function synth(n: number): Snapshot {
  const evidence: EvidenceView[] = [];
  for (let i = 1; i <= n; i++) {
    const id = `GME-${String(900000 + i).padStart(6, '0')}`;
    const y = 2010 + (i % 16);
    const m = (i % 12) + 1;
    const w = words[i % words.length]!;
    evidence.push({
      ...template,
      evidence_id: id,
      design: designs[i % designs.length] ?? null,
      title_original: `Synthetic study ${i} on ${w} in older adults (mock data)`,
      title_ja: { text: `模式研究${i}：高齢者の${w}に関する検討（性能確認用の架空データ）`, status: 'ai_draft' },
      pub_date: { iso: `${y}-${String(m).padStart(2, '0')}-01`, precision: 'month' },
      identifiers: [],
      topics: [base.topics[i % base.topics.length]!.topic_id],
      summary: null,
      related_articles: [],
      // 掲載日（模式）：半数に付け、出版日とは別の順に並ぶようにする
      listed_at: i % 2 ? new Date(Date.UTC(2026, 0, 1) + (i % 330) * 86400000).toISOString() : null,
    });
  }
  // 読みものも件数に比例して増やす（上限60本）。本文は試作の記事の型をそのまま使い、題に「模式」と入れる
  const tpl = base.articles[0];
  const articles = tpl ? Array.from({ length: Math.min(60, Math.ceil(n / 50)) }, (_, i) => ({
    ...tpl, asset_id: `mock-article-${i + 1}`, slug: `mock-article-${i + 1}`, title: `模式記事${i + 1}：${words[i % words.length]}と暮らし（性能確認用の架空データ）`,
    topic_id: base.topics[i % base.topics.length]!.topic_id, evidence_ids: [],
  })) : [];
  const topics = base.topics.map((t) => ({ ...t, evidence_ids: evidence.filter((e) => e.topics.includes(t.topic_id)).map((e) => e.evidence_id), article_ids: articles.filter((a) => a.topic_id === t.topic_id).map((a) => a.asset_id) }));
  return { ...base, meta: { ...base.meta, counts: { evidence: n, topics: topics.length, articles: articles.length } }, evidence, topics, articles };
}

function dirSize(d: string): { bytes: number; files: number } {
  let bytes = 0, files = 0;
  for (const n of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, n.name);
    if (n.isDirectory()) { const s = dirSize(p); bytes += s.bytes; files += s.files; } else { bytes += statSync(p).size; files++; }
  }
  return { bytes, files };
}

const sizes = process.argv.slice(2).map(Number).filter((x) => x > 0);
const out = join(root, 'perf-out');
mkdirSync(out, { recursive: true });
const results: Record<string, unknown>[] = [];
for (const n of sizes.length ? sizes : [1000]) {
  const snapFile = join(out, `snapshot-${n}.json`);
  writeFileSync(snapFile, JSON.stringify(synth(n)));
  const dist = join(out, `dist-${n}`);
  rmSync(dist, { recursive: true, force: true });
  const t0 = performance.now();
  execFileSync('npx', ['astro', 'build'], {
    cwd: root, stdio: 'ignore',
    env: { ...process.env, SNAPSHOT_CHANNEL: 'preview', SNAPSHOT_FILE: snapFile, ASTRO_OUT_DIR: dist, ASTRO_TELEMETRY_DISABLED: '1', NODE_OPTIONS: '--max-old-space-size=6144' },
  });
  const buildMs = performance.now() - t0;
  const idx = JSON.parse(readFileSync(join(dist, 'evidence/index.json'), 'utf8')) as IndexItem[];
  const idxBytes = statSync(join(dist, 'evidence/index.json')).size;
  const listBytes = statSync(join(dist, 'evidence/index.html')).size;
  // ブラウザ側と同じ処理（正規化キーの事前計算＋絞り込み）をNodeで計測。端末差があるため目安値。
  const tk = performance.now();
  const keys = new Map(idx.map((it) => [it.id, searchKey(it)]));
  const keyMs = performance.now() - tk;
  const q = ['ふれいる', '減処方 ', 'GME-9000', 'zzz-no-hit'];
  const tq = performance.now();
  for (const s of q) filterAndSort(idx, { q: s, topic: '', design: '', year: '', lang: '', sort: 'new' }, keys);
  const filterMs = (performance.now() - tq) / q.length;
  // 横断検索：研究の索引に加え、基本概念・読みもの・テーマの索引を読み、種類ごとの結果を作る時間
  const site = JSON.parse(readFileSync(join(dist, 'search/index.json'), 'utf8')) as SiteItem[];
  const siteKeys = new Map(site.map((it) => [it, siteKey(it)]));
  const ts = performance.now();
  for (const s of q) siteSearch(s, { site, evidence: idx, siteKeys, evidenceKeys: keys });
  const siteSearchMs = (performance.now() - ts) / q.length;
  const size = dirSize(dist);
  const r = { n, articles: site.filter((x) => x.k === 'learn').length, buildSeconds: +(buildMs / 1000).toFixed(1), distMB: +(size.bytes / 1e6).toFixed(1), files: size.files, indexJsonKB: Math.round(idxBytes / 1024), listHtmlKB: Math.round(listBytes / 1024), keyPrecomputeMs: +keyMs.toFixed(1), filterAvgMs: +filterMs.toFixed(1),
    homeHtmlKB: Math.round(statSync(join(dist, 'index.html')).size / 1024), siteIndexKB: +(statSync(join(dist, 'search/index.json')).size / 1024).toFixed(1), siteSearchAvgMs: +siteSearchMs.toFixed(1) };
  console.log(JSON.stringify(r));
  results.push(r);
  if (process.env['PERF_KEEP'] !== '1') rmSync(dist, { recursive: true, force: true });
  rmSync(snapFile, { force: true });
  void toIndexItem;
}
writeFileSync(join(out, 'results.json'), JSON.stringify({ measured_at: new Date().toISOString(), node: process.version, results }, null, 2));
