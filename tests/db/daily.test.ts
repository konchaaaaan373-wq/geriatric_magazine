/**
 * 日次処理の dry run（S07）：取得・書き出し・記録をせず、正本DBから作った公開版と、配信に使う公開用スナップショットを比べる。
 * 変化がなければ配信しない。新しい公開版は公開ゲートに通るときだけ配信が必要と判定する。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Db } from '../../pipeline/db.ts';
import { runDaily } from '../../pipeline/daily.ts';
import { loadModel, selectForChannel } from '../../pipeline/snapshot.ts';
import { importReferenceBundle } from '../../pipeline/reference/import.ts';
import { criteriaOf, decideRights, verifyCriterion } from '../../pipeline/review/concepts.ts';
import { approveAsset, resolveIssue, submitAsset } from '../../pipeline/review/actions.ts';
import { publish } from '../../pipeline/editorial.ts';
import { referenceSpecimen } from '../fixtures/reference-specimen.ts';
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

describe('daily dry run (S07)', () => {
  it('does not fetch or write, and needs no deploy when nothing changed', async () => {
    const before = (await db.query(`SELECT (SELECT count(*) FROM snapshots)::int AS s, (SELECT count(*) FROM audit_events)::int AS a, (SELECT count(*) FROM ingestion_runs)::int AS r`)).rows[0];
    const r = await runDaily(db, new Date(), { dryRun: true, publishedFile: published });
    expect(r).toMatchObject({ dry_run: true, published_stale: false, deploy_needed: false, failed: false, gate_problems: [] });
    const after = (await db.query(`SELECT (SELECT count(*) FROM snapshots)::int AS s, (SELECT count(*) FROM audit_events)::int AS a, (SELECT count(*) FROM ingestion_runs)::int AS r`)).rows[0];
    expect(after).toEqual(before);
  });

  it('reports a deploy when newly approved content is not yet in the published snapshot', async () => {
    const rev = await addHumanReviewer(db, 'rev-daily');
    await importReferenceBundle(db, referenceSpecimen());
    for (const c of await criteriaOf(db, 'specimen-page')) {
      if (c.comparator == null || c.value == null || c.unit == null) { await db.query(`DELETE FROM concept_criteria WHERE criterion_id=$1`, [c.criterion_id]); continue; }
      await verifyCriterion(db, { reviewerId: rev, criterionId: c.criterion_id, expectedHash: c.row_hash });
    }
    for (const id of new Set((await criteriaOf(db, 'specimen-page')).map((c) => c.evidence_id))) await decideRights(db, { reviewerId: rev, evidenceId: id, status: 'link_only', note: '試験' });
    for (const x of (await db.query(`SELECT issue_id FROM review_issues WHERE asset_id='reference-specimen-page' AND status='open' AND severity='blocking'`)).rows) {
      await resolveIssue(db, { reviewerId: rev, issueId: Number(x.issue_id), status: 'resolved', resolution: '試験' });
    }
    await submitAsset(db, { actorId: rev, assetId: 'reference-specimen-page' });
    const v = (await db.query(`SELECT v.version_no FROM editorial_assets a JOIN asset_versions v ON v.version_id=a.current_version_id WHERE a.asset_id='reference-specimen-page'`)).rows[0].version_no;
    await approveAsset(db, { reviewerId: rev, assetId: 'reference-specimen-page', expectedVersionNo: Number(v), checklist: { source_checked: true, numbers_checked: true, wording_checked: true, applicability_checked: true } });
    await publish(db, 'reference-specimen-page', rev);
    const r = await runDaily(db, new Date(), { dryRun: true, publishedFile: published });
    expect(r).toMatchObject({ published_stale: true, deploy_needed: true, failed: false, gate_problems: [] });
  });

  it('treats a missing published snapshot as stale', async () => {
    const r = await runDaily(db, new Date(), { dryRun: true, publishedFile: join(tmpdir(), 'does-not-exist', 'snapshot.json') });
    expect(r.published_stale).toBe(true);
  });
});
