/**
 * 新しい重要研究の PMID 候補を探す（バックログ④：収集の効率化）。本人がその場で実行する一覧づくりで、定期実行にしない。
 *   npm run find:pmid -- --topic frailty [--topic cga] [--days 90] [--limit 20] --live
 * - テーマの検索式（queries.ts）に研究デザインの絞り込み（ガイドライン・系統的レビュー・メタ解析・ランダム化比較試験）を足して
 *   PubMed の ESearch（PMID だけ）で探し、ESummary（題・雑誌・年・出版の種類。抄録は含まない）で一覧にする
 * - 正本DBに同じ PMID がある研究は除く（DB は読むだけ）
 * - 取り込みは本人が選んで npm run add:pmid（抄録の取得許可と人の照合の手順はそちら）。候補の順位は研究デザインと新しさだけで、
 *   重要性の判断ではない
 */
import type { Db } from '../db.ts';
import { MetadataHttp } from './http.ts';
import { pubmedWindow } from './pubmed.ts';
import { topicQueries, type Topic } from './queries.ts';

/** 研究デザインの絞り込み。論評・社説・手紙・撤回の告知は除く */
export const DESIGN_FILTER = '("practice guideline"[pt] OR guideline[pt] OR "systematic review"[pt] OR "meta-analysis"[pt] OR "randomized controlled trial"[pt])'
  + ' NOT (comment[pt] OR editorial[pt] OR letter[pt] OR "retracted publication"[pt] OR "retraction of publication"[pt])';
const MAX_IDS = 200;

export interface PmidCandidate { pmid: string; title: string; journal: string; pubdate: string; sort_date: string; pubtypes: string[]; design: string; rank: number; topics: Topic[]; doi: string | null }
export interface FindResult { candidates: PmidCandidate[]; searched: { topic: Topic; count: number; truncated: boolean }[]; already_in_db: number; window: { from: string; to: string } }

export function candidateQuery(topic: Topic): string {
  return `(${topicQueries[topic].pubmed}) AND ${DESIGN_FILTER}`;
}

/** 研究デザインの順位（小さいほど上）。出版の種類（PubMed の pubtype）だけで決める */
export function designRank(pubtypes: string[]): { rank: number; design: string } {
  const t = new Set(pubtypes.map((x) => x.toLowerCase()));
  if (t.has('practice guideline') || t.has('guideline')) return { rank: 1, design: 'ガイドライン' };
  if (t.has('systematic review') || t.has('meta-analysis')) return { rank: 2, design: '系統的レビュー・メタ解析' };
  if (t.has('randomized controlled trial')) return { rank: 3, design: 'ランダム化比較試験' };
  return { rank: 4, design: 'その他' };
}

const eutils = (path: string, values: Record<string, string>) => {
  const u = new URL('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/' + path);
  for (const [k, v] of Object.entries({ db: 'pubmed', tool: 'GeriatricsMagazine', ...values })) u.searchParams.set(k, v);
  return u;
};
const ymd = (d: Date) => d.toISOString().slice(0, 10);

interface ESearchJson { esearchresult?: { count?: string; idlist?: string[]; errorlist?: unknown }; error?: string }
interface ESummaryDoc { uid?: string; title?: string; fulljournalname?: string; source?: string; pubdate?: string; sortpubdate?: string; pubtype?: string[]; articleids?: { idtype: string; value: string }[] }
interface ESummaryJson { result?: { uids?: string[] } & Record<string, unknown>; error?: string }

export async function findCandidates(db: Db, http: MetadataHttp, opts: { topics: Topic[]; days?: number | undefined; limit?: number | undefined; now?: Date }): Promise<FindResult> {
  if (!opts.topics.length) throw new Error('テーマ（--topic）を1つ以上指定してください');
  const days = opts.days ?? 90;
  if (!Number.isInteger(days) || days < 1 || days > 730) throw new Error('--days は 1〜730 の整数です');
  const limit = opts.limit ?? 20;
  const now = opts.now ?? new Date();
  const window = { from: ymd(new Date(now.getTime() - days * 86_400_000)), to: ymd(now) };
  const topicsOf = new Map<string, Topic[]>();
  const searched: FindResult['searched'] = [];
  for (const topic of opts.topics) {
    const r = await http.json<ESearchJson>('pubmed', eutils('esearch.fcgi', { term: pubmedWindow(candidateQuery(topic), window, 'created'), retmode: 'json', retmax: String(MAX_IDS), sort: 'pub_date' }));
    const e = r.esearchresult;
    if (r.error || !e || e.errorlist || !/^\d+$/.test(e.count ?? '') || !Array.isArray(e.idlist) || e.idlist.some((id) => !/^\d{1,9}$/.test(id))) throw new Error('PubMed search rejected or malformed');
    const count = Number(e.count);
    searched.push({ topic, count, truncated: count > e.idlist.length });
    for (const id of e.idlist) topicsOf.set(id, [...(topicsOf.get(id) ?? []), topic]);
  }
  const ids = [...topicsOf.keys()];
  const known = new Set(ids.length ? (await db.query<{ v: string }>(`SELECT value_normalized AS v FROM identifiers WHERE id_type='pmid' AND value_normalized = ANY($1)`, [ids])).rows.map((x) => x.v) : []);
  const fresh = ids.filter((id) => !known.has(id));
  const docs: ESummaryDoc[] = [];
  for (let i = 0; i < fresh.length; i += MAX_IDS) {
    const part = fresh.slice(i, i + MAX_IDS);
    const r = await http.json<ESummaryJson>('pubmed', eutils('esummary.fcgi', { id: part.join(','), retmode: 'json' }));
    if (r.error || !r.result || !Array.isArray(r.result.uids)) throw new Error('PubMed summary rejected or malformed');
    for (const uid of r.result.uids) { const d = r.result[uid] as ESummaryDoc | undefined; if (d && part.includes(uid)) docs.push({ ...d, uid }); }
  }
  const candidates = docs.map((d): PmidCandidate => {
    const pubtypes = Array.isArray(d.pubtype) ? d.pubtype : [];
    return { pmid: d.uid!, title: String(d.title ?? '').trim(), journal: String(d.source ?? d.fulljournalname ?? ''), pubdate: String(d.pubdate ?? ''), sort_date: String(d.sortpubdate ?? ''), pubtypes, ...designRank(pubtypes),
      topics: topicsOf.get(d.uid!) ?? [], doi: d.articleids?.find((a) => a.idtype === 'doi')?.value ?? null };
  }).sort((a, b) => a.rank - b.rank || b.sort_date.localeCompare(a.sort_date) || a.pmid.localeCompare(b.pmid))
    .slice(0, limit);
  return { candidates, searched, already_in_db: known.size, window };
}

export function formatFindResult(r: FindResult): string {
  const L: string[] = [];
  L.push(`PubMed の新しい研究の候補（登録日 ${r.window.from}〜${r.window.to}、ガイドライン・系統的レビュー・メタ解析・ランダム化比較試験）`);
  for (const s of r.searched) L.push(`  ${s.topic}：${s.count} 件${s.truncated ? `（新しい順に ${MAX_IDS} 件まで見た）` : ''}`);
  L.push(`  正本DBに既にある研究 ${r.already_in_db} 件を除いた`);
  if (!r.candidates.length) { L.push('', '新しい候補はありません。'); return L.join('\n'); }
  L.push('', '順位は研究デザインと新しさだけ（重要性の判断ではない）。題・雑誌は PubMed の書誌のまま：');
  for (const c of r.candidates) L.push(`  ${c.pmid}  [${c.design}] ${c.pubdate}  ${c.journal}  ${c.title}  （${c.topics.join('・')}）`);
  const byTopic = new Map<string, string[]>();
  for (const c of r.candidates) byTopic.set(c.topics[0]!, [...(byTopic.get(c.topics[0]!) ?? []), c.pmid]);
  L.push('', '取り込むものを選んで（例）：');
  for (const [t, ids] of byTopic) L.push(`  npm run add:pmid -- --topic ${t} --live ${ids.slice(0, 3).join(' ')}`);
  return L.join('\n');
}
