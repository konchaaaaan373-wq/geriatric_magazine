/**
 * 性能確認：模式データ（実在しない研究）を N 件生成し、ビルド時間・出力量・検索索引の大きさ・
 * 一覧の絞り込み時間を測る。結果は perf-out/results.json に保存する。
 * 使い方：tsx scripts/perf.ts 1000 10000 50000
 * 模式データは題名に「模式」と入れ、識別子は付けない（実在の論文と混同させない）。
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, statSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { EvidenceView, Snapshot } from '../pipeline/snapshot-types.ts';
import { filterAndSort, normalizeForSearch, type IndexItem } from '../src/lib/search.ts';
import { toIndexItem } from '../src/lib/evidence-index.ts';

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
    });
  }
  const topics = base.topics.map((t) => ({ ...t, evidence_ids: evidence.filter((e) => e.topics.includes(t.topic_id)).map((e) => e.evidence_id).slice(0, 50) }));
  return { ...base, meta: { ...base.meta, counts: { evidence: n, topics: topics.length, articles: base.articles.length } }, evidence, topics, articles: base.articles.map((a) => ({ ...a, evidence_ids: [] })) };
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
  const keys = new Map(idx.map((it) => [it.id, normalizeForSearch([it.t, it.o, it.j, it.d, it.id, ...it.ids].join(' '))]));
  const keyMs = performance.now() - tk;
  const q = ['ふれいる', '減処方 ', 'GME-9000', 'zzz-no-hit'];
  const tq = performance.now();
  for (const s of q) filterAndSort(idx, { q: s, topic: '', design: '', year: '', lang: '', sort: 'new' }, keys);
  const filterMs = (performance.now() - tq) / q.length;
  const size = dirSize(dist);
  const r = { n, buildSeconds: +(buildMs / 1000).toFixed(1), distMB: +(size.bytes / 1e6).toFixed(1), files: size.files, indexJsonKB: Math.round(idxBytes / 1024), listHtmlKB: Math.round(listBytes / 1024), keyPrecomputeMs: +keyMs.toFixed(1), filterAvgMs: +filterMs.toFixed(1) };
  console.log(JSON.stringify(r));
  results.push(r);
  rmSync(dist, { recursive: true, force: true });
  rmSync(snapFile, { force: true });
  void toIndexItem;
}
writeFileSync(join(out, 'results.json'), JSON.stringify({ measured_at: new Date().toISOString(), node: process.version, results }, null, 2));
