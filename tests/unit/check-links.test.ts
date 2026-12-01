import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkLinks, dedupe, snapshotLinks } from '../../scripts/check-links.ts';
import type { Snapshot } from '../../pipeline/snapshot-types.ts';

describe('source link check (backlog C8)', () => {
  let server: Server;
  let base: string;
  let gets = 0;
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === '/ok') { res.writeHead(200); res.end(); return; }
      if (req.url === '/moved') { res.writeHead(301, { location: '/ok' }); res.end(); return; }
      if (req.method !== 'HEAD') gets++;
      if (req.url === '/no-head') { res.writeHead(req.method === 'HEAD' ? 405 : 200); res.end(); return; }
      if (req.url === '/slow') { setTimeout(() => { res.writeHead(200); res.end(); }, 500); return; }
      res.writeHead(404); res.end();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const a = server.address();
    base = `http://127.0.0.1:${typeof a === 'object' && a ? a.port : 0}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it('collects identifier and concept-source links from a snapshot, once per URL', () => {
    const snap = {
      evidence: [{ evidence_id: 'GME-000001', identifiers: [{ type: 'doi', value: 'x', url: 'https://doi.org/x' }, { type: 'pmid', value: '1', url: null }] }],
      concept_sources: [{ source_key: 's1', url: 'https://doi.org/x' }, { source_key: 's2', url: 'https://example.org/s2' }],
    } as unknown as Snapshot;
    const links = snapshotLinks(snap);
    expect(links.map((l) => l.url)).toEqual(['https://doi.org/x', 'https://example.org/s2']);
    expect(links[0]!.where).toMatch(/GME-000001.*s1/);
    expect(dedupe([{ url: 'a', where: '1' }, { url: 'a', where: '2' }])).toEqual([{ url: 'a', where: '1、2' }]);
  });

  it('sends HEAD only: follows redirects, marks HEAD-refusing sites unverified without fetching bodies, reports 404s and timeouts', async () => {
    const r = await checkLinks(['/ok', '/moved', '/no-head', '/gone', '/slow'].map((p) => ({ url: base + p, where: p })), { timeoutMs: 200 });
    const by = Object.fromEntries(r.map((x) => [x.where, x]));
    expect(by['/ok']).toMatchObject({ ok: true, state: 'ok' });
    expect(by['/moved']).toMatchObject({ ok: true, status: 200, finalUrl: `${base}/ok` });
    expect(by['/no-head']).toMatchObject({ ok: false, state: 'unverified', status: 405 });
    expect(gets).toBe(0); // 本文を取りに行かない（取得許可の確認前に抄録・本文を受け取らない）
    expect(by['/gone']).toMatchObject({ ok: false, state: 'broken', status: 404 });
    expect(by['/slow']).toMatchObject({ ok: false, state: 'broken', status: null, error: 'timeout' });
  });
});

describe('isMainModule (paths with spaces or Japanese)', () => {
  it('compares the decoded file path, not the percent-encoded URL', async () => {
    const { isMainModule } = await import('../../pipeline/is-main.ts');
    expect(isMainModule('file:///Users/x/Mobile%20Documents/%E6%9B%B8%E9%A1%9E/a.ts', '/Users/x/Mobile Documents/書類/a.ts')).toBe(true);
    expect(isMainModule('file:///Users/x/a.ts', '/Users/x/b.ts')).toBe(false);
    expect(isMainModule('file:///Users/x/a.ts', undefined)).toBe(false);
  });
});
