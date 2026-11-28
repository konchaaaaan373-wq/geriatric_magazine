/**
 * PubMed E-utilities コネクタ（書誌のみ）。
 * - 抄録・本文は取得しない（権利・AI処理条件が未確認のため。情報源マスター DB-PUBMED）。
 * - 既定で無効。sources.enabled と PIPELINE_EXTERNAL_FETCH_ENABLED の両方が必要。
 * - 3 req/s 以下、429/5xx は区別して再試行、ページングを最後まで確認する。
 */
import { makeIdentifier, type Identifier } from '../ids.ts';
import { parsePubmedDate } from '../dates.ts';
import type { DocumentType, RawRecord } from '../types.ts';

export const PUBMED_SOURCE_ID = 'DB-PUBMED';
const BASE = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/';

export interface EsummaryDoc {
  uid: string;
  title: string;
  fulljournalname?: string;
  source?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  pubdate?: string;
  epubdate?: string;
  pubtype?: string[];
  lang?: string[];
  authors?: { name: string; authtype: string }[];
  articleids?: { idtype: string; value: string }[];
}

export class FetchError extends Error {
  constructor(
    public readonly kind: 'rate_limited' | 'timeout' | 'server_error' | 'auth' | 'parse' | 'truncated' | 'other',
    message: string,
    public readonly retryAfterMs?: number,
  ) {
    super(message);
  }
}

export function documentTypeFromPubtypes(pubtypes: string[]): DocumentType {
  if (pubtypes.includes('Practice Guideline') || pubtypes.includes('Guideline')) return 'guideline';
  if (pubtypes.includes('Consensus Statement')) return 'consensus';
  if (pubtypes.includes('Preprint')) return 'preprint';
  return 'journal_article';
}

const LANG: Record<string, string> = { eng: 'en', jpn: 'ja', chi: 'zh', ger: 'de', fre: 'fr', spa: 'es' };

/** esummary の1件を RawRecord に変換する。保存対象は書誌項目のみ。 */
export function parseEsummaryDoc(doc: EsummaryDoc, retrievedAt: string, topicHints: string[] = []): RawRecord {
  if (!doc.uid || !doc.title) throw new FetchError('parse', `esummary record without uid/title`);
  const aid = (t: string) => doc.articleids?.find((a) => a.idtype === t)?.value ?? null;
  const ids = [makeIdentifier('pmid', doc.uid), makeIdentifier('doi', aid('doi')), makeIdentifier('pmcid', aid('pmc'))]
    .filter((x): x is Identifier => x !== null);
  const pubtypes = doc.pubtype ?? [];
  const languages = (doc.lang ?? []).map((l) => LANG[l] ?? l);
  return {
    sourceId: PUBMED_SOURCE_ID,
    retrievedAt,
    identifiers: ids,
    documentType: documentTypeFromPubtypes(pubtypes),
    titleOriginal: doc.title.trim(),
    titleLanguage: languages[0] ?? null,
    journal: doc.fulljournalname ?? null,
    journalAbbr: doc.source ?? null,
    volume: doc.volume || null,
    issue: doc.issue || null,
    pages: doc.pages || null,
    authors: (doc.authors ?? []).filter((a) => a.authtype === 'Author').map((a) => a.name),
    authorCount: doc.authors?.length ?? null,
    publicationTypes: pubtypes,
    pubDate: parsePubmedDate(doc.pubdate),
    epubDate: parsePubmedDate(doc.epubdate),
    languages,
    topicHints,
  };
}

type FetchLike = (url: string) => Promise<{ ok: boolean; status: number; headers: { get(n: string): string | null }; json(): Promise<unknown> }>;

export interface PubmedClientOptions {
  fetch: FetchLike;
  tool: string;
  minIntervalMs?: number; // 既定 350ms（約 2.9 req/s）
  maxRetries?: number;
  sleep?: (ms: number) => Promise<void>;
}

export class PubmedClient {
  private last = 0;
  constructor(private readonly opt: PubmedClientOptions) {}

  private async throttle() {
    const wait = (this.opt.minIntervalMs ?? 350) - (Date.now() - this.last);
    if (wait > 0) await (this.opt.sleep ?? defaultSleep)(wait);
    this.last = Date.now();
  }

  private async getJson(path: string, params: Record<string, string>): Promise<unknown> {
    const qs = new URLSearchParams({ ...params, retmode: 'json', tool: this.opt.tool });
    const url = `${BASE}${path}?${qs}`;
    const max = this.opt.maxRetries ?? 3;
    for (let attempt = 0; ; attempt++) {
      await this.throttle();
      let res;
      try {
        res = await this.opt.fetch(url);
      } catch (e) {
        if (attempt >= max) throw new FetchError('timeout', String(e));
        continue;
      }
      if (res.ok) return res.json();
      const retryAfter = Number(res.headers.get('retry-after') ?? '0') * 1000;
      const kind = res.status === 429 ? 'rate_limited' : res.status >= 500 ? 'server_error' : res.status === 401 || res.status === 403 ? 'auth' : 'other';
      if ((kind === 'rate_limited' || kind === 'server_error') && attempt < max) {
        await (this.opt.sleep ?? defaultSleep)(Math.max(retryAfter, 1000 * 2 ** attempt));
        continue;
      }
      throw new FetchError(kind, `HTTP ${res.status} for ${path}`, retryAfter || undefined);
    }
  }

  /** 期間窓（取得日ベース）で検索し、全ページの PMID を返す。件数不一致は truncated として失敗させる。 */
  async searchAll(term: string, window: { start: Date; end: Date }, pageSize = 200): Promise<string[]> {
    const fmt = (d: Date) => d.toISOString().slice(0, 10).replaceAll('-', '/');
    const base = { db: 'pubmed', term, datetype: 'edat', mindate: fmt(window.start), maxdate: fmt(window.end), retmax: String(pageSize) };
    const ids: string[] = [];
    let total = Infinity;
    for (let start = 0; start < total; start += pageSize) {
      const r = (await this.getJson('esearch.fcgi', { ...base, retstart: String(start) })) as {
        esearchresult?: { count?: string; idlist?: string[] };
      };
      if (!r.esearchresult) throw new FetchError('parse', 'esearch without esearchresult');
      total = Number(r.esearchresult.count ?? '0');
      const page = r.esearchresult.idlist ?? [];
      if (page.length === 0 && start < total) throw new FetchError('truncated', `empty page at ${start} of ${total}`);
      ids.push(...page);
    }
    if (ids.length !== total) throw new FetchError('truncated', `expected ${total} ids, got ${ids.length}`);
    return [...new Set(ids)];
  }

  async summaries(pmids: string[], retrievedAt: string): Promise<RawRecord[]> {
    const out: RawRecord[] = [];
    for (let i = 0; i < pmids.length; i += 100) {
      const chunk = pmids.slice(i, i + 100);
      const r = (await this.getJson('esummary.fcgi', { db: 'pubmed', id: chunk.join(',') })) as {
        result?: Record<string, EsummaryDoc> & { uids?: string[] };
      };
      if (!r.result) throw new FetchError('parse', 'esummary without result');
      for (const id of chunk) {
        const doc = r.result[id];
        if (!doc) throw new FetchError('truncated', `esummary missing ${id}`);
        out.push(parseEsummaryDoc(doc, retrievedAt));
      }
    }
    return out;
  }
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
