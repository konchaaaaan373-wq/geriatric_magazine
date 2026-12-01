import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkLinks, dedupe, snapshotLinks } from '../../scripts/check-links.ts';
import type { Snapshot } from '../../pipeline/snapshot-types.ts';

describe('source link check (backlog C8)', () => {
  let server: Server;
  let base: string;
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === '/ok') { res.writeHead(200); res.end(); return; }
      if (req.url === '/moved') { res.writeHead(301, { location: '/ok' }); res.end(); return; }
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

  it('follows redirects, retries refused HEAD with GET, and reports 404s and timeouts', async () => {
    const r = await checkLinks(['/ok', '/moved', '/no-head', '/gone', '/slow'].map((p) => ({ url: base + p, where: p })), { timeoutMs: 200 });
    const by = Object.fromEntries(r.map((x) => [x.where, x]));
    expect(by['/ok']!.ok).toBe(true);
    expect(by['/moved']).toMatchObject({ ok: true, status: 200, finalUrl: `${base}/ok` });
    expect(by['/no-head']).toMatchObject({ ok: true, status: 200 });
    expect(by['/gone']).toMatchObject({ ok: false, status: 404 });
    expect(by['/slow']).toMatchObject({ ok: false, status: null, error: 'timeout' });
  });
});
