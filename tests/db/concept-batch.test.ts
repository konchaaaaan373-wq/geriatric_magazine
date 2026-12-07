/**
 * 基本概念の照合をまとめて記録する（優先②：監修の操作数の削減）。
 * 人が項目ごとにチェックしたものだけを1回で記録し、1件でも記録できなければ何も記録しない。記録の後は次の未照合の項目へ移る。
 */
import { request } from 'node:http';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../pipeline/db.ts';
import { importReferenceBundle } from '../../pipeline/import/reference.ts';
import { conceptDetail, verifyConceptItems, ConceptConflict } from '../../pipeline/concept/review.ts';
import { setPassphrase } from '../../pipeline/auth.ts';
import { startReviewServer } from '../../scripts/review-server.ts';
import { referenceFixture } from '../unit/reference-fixture.ts';
import { addHumanReviewer, freshDb, TEST_PASSPHRASE } from './helpers.ts';

const ASSET = 'concept-specimen-page';

describe('batch verification of concept items (priority ②)', () => {
  let db: Db;
  let rev: string;
  let server: Server;
  let port: string;
  let csrf: string;
  let items: string[];

  beforeAll(async () => {
    db = await freshDb({ seed: false });
    rev = await addHumanReviewer(db);
    await importReferenceBundle(db, referenceFixture(), 'test');
    items = (await conceptDetail(db, ASSET))!.items.map((i) => i.id);
    await setPassphrase(db, rev, TEST_PASSPHRASE);
    const s = await startReviewServer({ db, reviewerId: rev, passphrase: TEST_PASSPHRASE, port: 0 });
    server = s.server; port = new URL(s.url).port; csrf = s.csrf;
  });
  afterAll(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    await db?.end();
  });

  function post(body: [string, string][]): Promise<{ status: number; location: string }> {
    const data = new URLSearchParams([['csrf', csrf], ['back', `/concept/${ASSET}`], ['op', 'concept_check_batch'], ['asset_id', ASSET], ['version_no', '1'], ...body]).toString();
    return new Promise((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, path: '/action', method: 'POST', headers: {
        host: `127.0.0.1:${port}`, 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(data) } }, (res) => {
        res.resume();
        res.on('end', () => resolve({ status: res.statusCode!, location: decodeURIComponent(res.headers.location ?? '') }));
      });
      req.on('error', reject);
      req.write(data);
      req.end();
    });
  }
  const verifiedIds = async () => (await conceptDetail(db, ASSET))!.items.filter((i) => i.verified).map((i) => i.id);

  it('refuses an empty selection, a missing locator, a stale version, and records nothing when one item fails', async () => {
    await expect(verifyConceptItems(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: 1, items: [] })).rejects.toThrow(/チェック/);
    await expect(verifyConceptItems(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: 1, items: [{ itemId: items[0]!, locator: ' ' }] })).rejects.toThrow(/該当箇所/);
    await expect(verifyConceptItems(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: 2, items: [{ itemId: items[0]!, locator: '模式表' }] })).rejects.toBeInstanceOf(ConceptConflict);
    await expect(verifyConceptItems(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: 1, items: [{ itemId: items[0]!, locator: '模式表' }, { itemId: 'no-such-item', locator: '模式表' }] })).rejects.toThrow();
    expect(await verifiedIds()).toEqual([]); // 1件目も記録されていない
  });

  it('shows one page-level form with a checkbox and a prefilled locator per unverified item', async () => {
    const html = await new Promise<string>((resolve, reject) => {
      request({ host: '127.0.0.1', port, path: `/concept/${ASSET}`, headers: { host: `127.0.0.1:${port}` } }, (res) => {
        let out = ''; res.on('data', (c) => (out += c)); res.on('end', () => resolve(out));
      }).on('error', reject).end();
    });
    expect(html).toContain('id="batch-verify"');
    expect(html.match(/accesskey="v"/g)).toHaveLength(1); // 同じ画面に同じキーを2つ付けない（下の2つ目のボタンには付けない）
    for (const id of items) expect(html).toContain(`name="item" value="${id}" form="batch-verify"`);
    expect(html).toContain(`name="loc:specimen-criterion" form="batch-verify" value="模式表"`);
    // 全選択の操作はない：このフォームに属するチェックボックスは、未照合の項目の数だけ
    expect(html.match(/type="checkbox"[^>]*form="batch-verify"/g)).toHaveLength(items.length);
  });

  it('records only the checked items in one submit and jumps to the next unverified item', async () => {
    const r = await post([['item', items[0]!], ['loc:' + items[0]!, '模式位置'], ['item', items[1]!], ['loc:' + items[1]!, '模式位置'], ['loc:' + items[2]!, '模式位置']]);
    expect(r.status).toBe(303);
    expect(r.location).toMatch(/\?ok=2 件を照合済みにしました/);
    expect(r.location.endsWith(`#item-${items[2]}`)).toBe(true);
    expect((await verifiedIds()).sort()).toEqual([items[0]!, items[1]!].sort());
  });

  it('"only this item" records just that item; the last one jumps to the approval section', async () => {
    const rest = items.slice(2);
    for (const [n, id] of rest.entries()) {
      const r = await post([['only', id], ['loc:' + id, '模式表'], ['item', items[0]!]]);
      expect(r.location).toMatch(/\?ok=1 件を照合済みにしました/);
      expect(r.location.endsWith(n === rest.length - 1 ? '#approve' : `#item-${rest[n + 1]}`)).toBe(true);
    }
    expect((await verifiedIds()).sort()).toEqual([...items].sort());
    const none = await post([]);
    expect(none.location).toMatch(/\?err=.*チェック/);
  });
});
