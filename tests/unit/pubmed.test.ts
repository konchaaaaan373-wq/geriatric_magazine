import { describe, expect, it } from 'vitest';
import { FetchError, PubmedClient, parseEsummaryDoc } from '../../pipeline/sources/pubmed.ts';

const doc = {
  uid: '35521829', title: 'Comprehensive Geriatric Assessment for community-dwelling, high-risk, frail, older people.',
  pubdate: '2022 May 6', epubdate: '2022 May 6', source: 'Cochrane Database Syst Rev', fulljournalname: 'The Cochrane database of systematic reviews',
  volume: '5', issue: '5', pages: 'CD012705', lang: ['eng'], pubtype: ['Journal Article', 'Systematic Review'],
  authors: [{ name: 'Briggs R', authtype: 'Author' }, { name: 'Group X', authtype: 'CollectiveName' }],
  articleids: [{ idtype: 'pubmed', value: '35521829' }, { idtype: 'doi', value: '10.1002/14651858.CD012705.pub2' }, { idtype: 'pmc', value: 'PMC9074104' }],
};

describe('parseEsummaryDoc', () => {
  it('keeps bibliographic fields only and normalizes identifiers', () => {
    const r = parseEsummaryDoc(doc, '2026-11-28T00:00:00Z', ['cga']);
    expect(r.identifiers.map((i) => `${i.type}:${i.normalized}`)).toEqual(['pmid:35521829', 'doi:10.1002/14651858.cd012705.pub2', 'pmcid:PMC9074104']);
    expect(r.languages).toEqual(['en']);
    expect(r.authors).toEqual(['Briggs R']);
    expect(r.pubDate).toEqual({ iso: '2022-05-06', precision: 'day' });
    expect(Object.keys(r)).not.toContain('abstract');
  });
  it('rejects records without uid/title', () => {
    expect(() => parseEsummaryDoc({ ...doc, title: '' }, 'x')).toThrow(FetchError);
  });
});

type Res = { ok: boolean; status: number; headers: { get(n: string): string | null }; json(): Promise<unknown> };
const res = (status: number, body: unknown = {}, headers: Record<string, string> = {}): Res => ({ ok: status < 300, status, headers: { get: (n) => headers[n] ?? null }, json: async () => body });

describe('PubmedClient', () => {
  const noSleep = async () => {};
  it('retries 429/5xx then succeeds, and sends tool without email', async () => {
    const urls: string[] = [];
    const seq = [res(429, {}, { 'retry-after': '1' }), res(503), res(200, { esearchresult: { count: '2', idlist: ['1', '2'] } })];
    const c = new PubmedClient({ tool: 't', minIntervalMs: 0, sleep: noSleep, fetch: async (u) => { urls.push(u); return seq.shift()!; } });
    expect(await c.searchAll('q', { start: new Date('2026-11-01'), end: new Date('2026-11-02') })).toEqual(['1', '2']);
    expect(urls).toHaveLength(3);
    expect(urls[0]).toContain('tool=t');
    expect(urls[0]).not.toContain('email');
  });
  it('gives up after max retries with a typed error', async () => {
    const c = new PubmedClient({ tool: 't', minIntervalMs: 0, maxRetries: 1, sleep: noSleep, fetch: async () => res(500) });
    await expect(c.searchAll('q', { start: new Date(), end: new Date() })).rejects.toMatchObject({ kind: 'server_error' });
  });
  it('does not retry auth errors', async () => {
    let n = 0;
    const c = new PubmedClient({ tool: 't', minIntervalMs: 0, sleep: noSleep, fetch: async () => { n++; return res(403); } });
    await expect(c.searchAll('q', { start: new Date(), end: new Date() })).rejects.toMatchObject({ kind: 'auth' });
    expect(n).toBe(1);
  });
  it('fails as truncated when pages are missing', async () => {
    const pages = [res(200, { esearchresult: { count: '3', idlist: ['1', '2'] } }), res(200, { esearchresult: { count: '3', idlist: [] } })];
    const c = new PubmedClient({ tool: 't', minIntervalMs: 0, sleep: noSleep, fetch: async () => pages.shift()! });
    await expect(c.searchAll('q', { start: new Date(), end: new Date() }, 2)).rejects.toMatchObject({ kind: 'truncated' });
  });
  it('fails when esummary omits a requested id', async () => {
    const c = new PubmedClient({ tool: 't', minIntervalMs: 0, sleep: noSleep, fetch: async () => res(200, { result: { uids: ['35521829'], '35521829': doc } }) });
    await expect(c.summaries(['35521829', '999'], 'x')).rejects.toMatchObject({ kind: 'truncated' });
  });
});
