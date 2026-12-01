import { describe, expect, it } from 'vitest';
import type { Db } from '../../pipeline/db.ts';
import { candidateQuery, designRank, findCandidates, formatFindResult } from '../../pipeline/collect/find-candidates.ts';
import { json, mockHttp } from './collect-helpers.ts';

describe('PMID candidate finder (backlog ④: list only, import stays with add:pmid)', () => {
  it('adds the design filter to the topic query and ranks by publication type only', () => {
    const q = candidateQuery('frailty');
    expect(q).toContain('"systematic review"[pt]');
    expect(q).toContain('NOT (comment[pt]');
    expect(designRank(['Journal Article', 'Practice Guideline']).rank).toBe(1);
    expect(designRank(['Meta-Analysis']).rank).toBe(2);
    expect(designRank(['Randomized Controlled Trial']).rank).toBe(3);
    expect(designRank(['Journal Article'])).toEqual({ rank: 4, design: 'その他' });
  });

  it('searches PMIDs only, skips PMIDs already in the canonical DB, summarises the rest and sorts by design then date', async () => {
    const { http, calls } = mockHttp('pubmed', (u) => {
      if (u.pathname.endsWith('esearch.fcgi')) return json({ esearchresult: { count: '3', idlist: ['111', '222', '333'] } });
      expect(u.searchParams.get('id')).toBe('222,333'); // 111 は DB にある
      return json({ result: { uids: ['222', '333'],
        '222': { uid: '222', title: 'An RCT', source: 'J A', pubdate: '2026 Nov', sortpubdate: '2026/11/01 00:00', pubtype: ['Randomized Controlled Trial'], articleids: [{ idtype: 'doi', value: '10.1/x' }] },
        '333': { uid: '333', title: 'A meta-analysis', source: 'J B', pubdate: '2026 Oct', sortpubdate: '2026/10/01 00:00', pubtype: ['Meta-Analysis'] } } });
    });
    const db = { query: async (_sql: string, params: unknown[]) => ({ rows: (params[0] as string[]).filter((x) => x === '111').map((v) => ({ v })) }) } as unknown as Db;
    const r = await findCandidates(db, http, { topics: ['frailty'], days: 30, now: new Date('2026-12-01T00:00:00Z') });
    expect(calls.map((c) => c.pathname.split('/').pop())).toEqual(['esearch.fcgi', 'esummary.fcgi']);
    expect(calls.some((c) => c.pathname.endsWith('efetch.fcgi'))).toBe(false); // 抄録を含む EFetch は使わない
    expect(calls[0]!.searchParams.get('term')).toContain('"2026/11/01"[crdt] : "2026/12/01"[crdt]');
    expect(r.already_in_db).toBe(1);
    expect(r.candidates.map((c) => [c.pmid, c.design])).toEqual([['333', '系統的レビュー・メタ解析'], ['222', 'ランダム化比較試験']]);
    expect(r.candidates[1]!.doi).toBe('10.1/x');
    const text = formatFindResult(r);
    expect(text).toContain('npm run add:pmid -- --topic frailty --live 333 222');
    expect(text).toContain('重要性の判断ではない');
  });

  it('refuses bad options and malformed search responses', async () => {
    const db = { query: async () => ({ rows: [] }) } as unknown as Db;
    const { http } = mockHttp('pubmed', () => json({ esearchresult: { count: 'x' } }));
    await expect(findCandidates(db, http, { topics: [] })).rejects.toThrow(/テーマ/);
    await expect(findCandidates(db, http, { topics: ['cga'], days: 0 })).rejects.toThrow(/--days/);
    await expect(findCandidates(db, http, { topics: ['cga'], now: new Date('2026-12-01T00:00:00Z') })).rejects.toThrow(/malformed/);
  });
});
