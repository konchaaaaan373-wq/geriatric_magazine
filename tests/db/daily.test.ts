/**
 * 日次処理の dry run（S07）：取得・書き出し・記録をせず、正本DBから作った公開版と、配信に使う公開用スナップショットを比べる。
 * 変化がなければ配信しない。新しい公開版は公開ゲートに通るときだけ配信が必要と判定する。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withTx, type Db } from '../../pipeline/db.ts';
import { runDaily } from '../../pipeline/daily.ts';
import { loadModel, selectForChannel } from '../../pipeline/snapshot.ts';
import { createVersion, publish, recordReview, submitForReview } from '../../pipeline/editorial.ts';
import { addHumanReviewer, freshDb } from './helpers.ts';

let db: Db;
let published: string;
beforeAll(async () => {
  db = await freshDb();
  // 「配信中」の公開用スナップショット：今の正本DBから作ったもの
  published = join(mkdtempSync(join(tmpdir(), 'gm-daily-')), 'snapshot.json');
  writeFileSync(published, JSON.stringify(selectForChannel(await loadModel(db), 'public', 'x')));
}, 120_000);
afterAll(async () => { await db?.end(); });

const counts = async () => (await db.query(`SELECT (SELECT count(*) FROM snapshots)::int AS s, (SELECT count(*) FROM audit_events)::int AS a, (SELECT count(*) FROM ingestion_runs)::int AS r`)).rows[0];

describe('daily dry run (S07)', () => {
  it('does not fetch or write, and needs no deploy when nothing changed', async () => {
    const before = await counts();
    const r = await runDaily(db, new Date(), { dryRun: true, publishedFile: published });
    expect(r).toMatchObject({ dry_run: true, published_stale: false, deploy_needed: false, failed: false, gate_problems: [] });
    expect(await counts()).toEqual(before);
  });

  it('reports a deploy when newly approved content is not yet in the published snapshot', async () => {
    const rev = await addHumanReviewer(db, 'rev-daily');
    await db.query(`INSERT INTO editorial_assets (asset_id, asset_kind, audience, slug) VALUES ('daily-article','article','public','daily-article')`);
    await withTx(db, (tx) => createVersion(tx, { assetId: 'daily-article', title: '試験の記事', body: [{ heading: '', blocks: [{ type: 'paragraphs', text: ['試験の本文'] }] }], evidence: [], createdByKind: 'human' }));
    await submitForReview(db, 'daily-article', rev);
    await recordReview(db, { assetId: 'daily-article', reviewerId: rev, action: 'approve' });
    await publish(db, 'daily-article', rev);
    const r = await runDaily(db, new Date(), { dryRun: true, publishedFile: published });
    expect(r).toMatchObject({ published_stale: true, deploy_needed: true, failed: false, gate_problems: [] });
  });

  it('treats a missing published snapshot as stale', async () => {
    const r = await runDaily(db, new Date(), { dryRun: true, publishedFile: join(tmpdir(), 'does-not-exist', 'snapshot.json') });
    expect(r.published_stale).toBe(true);
  });
});
