/**
 * 訂正・撤回・懸念表明の通知の裁定（移行 20261130000100）。裁定しても自動では再公開しない。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../pipeline/db.ts';
import { importWorkClinical, type WorkImportResult } from '../../pipeline/import/work-clinical.ts';
import { publish, recordReview, submitForReview } from '../../pipeline/editorial.ts';
import {
  confirmIntegrity, dismissIntegrity, IntegrityError, listIntegrity, recordIntegrityCandidate, reopenIntegrity, resolveIntegrity,
} from '../../pipeline/integrity.ts';
import { verifyField } from '../../pipeline/review/actions.ts';
import { runIntegrityCommand, UsageError } from '../../pipeline/cli-review.ts';
import { loadModel, selectForChannel } from '../../pipeline/snapshot.ts';
import { addHumanReviewer, freshDb } from './helpers.ts';

let db: Db;
let work: WorkImportResult;
let rev: string;
const OPERAM = '99900003'; // 模式データ（架空の研究。ADR-0016）：訂正の候補あり
const SENATOR = '99900004'; // 模式データ：訂正の候補あり
const ev = (pmid: string) => work.evidence[pmid]!;
const noticeOf = async (id: string) =>
  Number((await db.query(`SELECT integrity_id FROM integrity_events WHERE evidence_id=$1 AND kind='correction' ORDER BY integrity_id LIMIT 1`, [id])).rows[0].integrity_id);
const row = async (iid: number) => (await db.query(`SELECT * FROM integrity_events WHERE integrity_id=$1`, [iid])).rows[0];
const isLive = async (asset: string) => (await db.query(`SELECT 1 FROM live_assets WHERE asset_id=$1`, [asset])).rowCount === 1;
const asset = async (a: string) => (await db.query(`SELECT editorial_status, hold_reason, hold_since FROM editorial_assets WHERE asset_id=$1`, [a])).rows[0];
async function approve(a: string) {
  const s = (await asset(a)).editorial_status;
  if (s !== 'in_review') await submitForReview(db, a, 'editor');
  await recordReview(db, { assetId: a, reviewerId: rev, action: 'approve' });
}

beforeAll(async () => {
  db = await freshDb();
  work = await importWorkClinical(db);
  rev = await addHumanReviewer(db);
});
afterAll(async () => { await db.end(); });

describe('the database refuses adjudication without a named human and a reason', () => {
  it('dismissing or resolving by direct SQL without an adjudicator is rejected', async () => {
    const iid = await noticeOf(ev(SENATOR));
    await expect(db.query(`UPDATE integrity_events SET status='dismissed' WHERE integrity_id=$1`, [iid])).rejects.toThrow(/integrity_adjudication_recorded/);
    await expect(db.query(`UPDATE integrity_events SET status='resolved', confirmed_by=$2, confirmed_at=now() WHERE integrity_id=$1`, [iid, rev]))
      .rejects.toThrow(/integrity_adjudication_recorded/);
    await expect(db.query(`UPDATE integrity_events SET status='dismissed', adjudicated_by=$2, adjudicated_at=now(), adjudication_note='  ' WHERE integrity_id=$1`, [iid, rev]))
      .rejects.toThrow(/integrity_adjudication_recorded/);
  });

  it('an inactive reviewer cannot confirm or adjudicate', async () => {
    const iid = await noticeOf(ev(SENATOR));
    await db.query(`INSERT INTO reviewers (reviewer_id, display_name, active) VALUES ('rev-gone','退任',false)`);
    await expect(confirmIntegrity(db, iid, 'rev-gone')).rejects.toThrow(/active human reviewer/);
    await expect(dismissIntegrity(db, iid, 'rev-gone', '理由')).rejects.toThrow(/active human reviewer/);
  });

  it('a notice cannot be turned into a non-blocking kind or moved to another study', async () => {
    const iid = await noticeOf(ev(SENATOR));
    await expect(db.query(`UPDATE integrity_events SET kind='source_version_change' WHERE integrity_id=$1`, [iid])).rejects.toThrow(/cannot change/);
    await expect(db.query(`UPDATE integrity_events SET evidence_id=$2 WHERE integrity_id=$1`, [iid, ev(OPERAM)])).rejects.toThrow(/cannot change/);
    expect((await row(iid)).status).toBe('candidate');
  });
});

describe('dismissing a notice', () => {
  it('needs a reason, records who and why, and keeps the summary held until a new approval', async () => {
    const id = ev(SENATOR);
    const iid = await noticeOf(id);
    const a = `summary-${id}`;
    await expect(dismissIntegrity(db, iid, rev, '')).rejects.toThrow(IntegrityError);
    const impacted = await dismissIntegrity(db, iid, rev, '合成：通知は別の論文に対するものだった');
    expect(impacted).toContain(a);
    expect(await row(iid)).toMatchObject({ status: 'dismissed', adjudicated_by: rev, adjudication_note: '合成：通知は別の論文に対するものだった' });
    expect((await asset(a)).editorial_status).toBe('needs_recheck');
    expect(await isLive(a)).toBe(false);
    await approve(a);
    await publish(db, a, rev);
    expect(await isLive(a)).toBe(true);
  });

  it('cannot adjudicate twice; a dismissed notice must be reopened first', async () => {
    const iid = await noticeOf(ev(SENATOR));
    await expect(dismissIntegrity(db, iid, rev, 'もう一度')).rejects.toThrow(/dismissed/);
    await expect(confirmIntegrity(db, iid, rev)).rejects.toThrow(/candidate/);
  });
});

describe('resolving a notice', () => {
  it('stops when values were verified before the notice, until re-verified or explicitly kept', async () => {
    const id = ev(OPERAM);
    await verifyField(db, { evidenceId: id, fieldKey: 'sample_size', reviewerId: rev, locator: 'Methods' });
    const iid = await recordIntegrityCandidate(db, id, 'correction', 'test', '合成の訂正通知');
    await expect(resolveIntegrity(db, iid, rev, '確認した')).rejects.toThrow(/sample_size/);
    expect((await row(iid)).status).toBe('candidate');
    // 照合し直せば止まらない
    await verifyField(db, { evidenceId: id, fieldKey: 'sample_size', reviewerId: rev, locator: 'Methods' });
    const r = await resolveIntegrity(db, iid, rev, '合成：訂正は対象者数に影響しないことを原文で確認');
    expect(r.keptVerifications).toBe(0);
    expect(await row(iid)).toMatchObject({ status: 'resolved', confirmed_by: rev, adjudicated_by: rev });
  });

  it('--keep-verifications records which earlier verifications were kept', async () => {
    const id = ev(OPERAM);
    const iid = await noticeOf(id); // 取込時の ErratumIn 候補（照合はそれより後なので、ここでは古い照合はない）
    await confirmIntegrity(db, iid, rev);
    const late = await recordIntegrityCandidate(db, id, 'expression_of_concern', 'test');
    await expect(resolveIntegrity(db, late, rev, '確認')).rejects.toThrow(/通知より前/);
    const r = await resolveIntegrity(db, late, rev, '合成：懸念表明はデータ管理に関するもので、照合値は変わらない', { keepVerifications: true });
    expect(r.keptVerifications).toBe(1);
    const audit = (await db.query(`SELECT detail FROM audit_events WHERE action='resolve_integrity' AND target=$1`, [String(late)])).rows[0];
    expect(audit.detail.kept_verifications).toEqual([`${id}:sample_size`]);
  });

  it('a summary held by notices publishes only after all are adjudicated and a human re-approves', async () => {
    const id = ev(OPERAM);
    const a = `summary-${id}`;
    await approve(a);
    await expect(publish(db, a, rev)).rejects.toThrow(/unresolved correction\/retraction notice/); // ErratumIn は確認済み・未解決
    await resolveIntegrity(db, await noticeOf(id), rev, '合成：訂正通知の内容を確認し、要約に影響しない');
    expect(await isLive(a)).toBe(false); // 裁定だけでは公開されない
    await publish(db, a, rev); // 裁定前の承認でも、保留の時刻より後なら有効
    expect(await isLive(a)).toBe(true);
  });
});

describe('reopening a notice', () => {
  it('holds the summary again and an earlier approval no longer counts', async () => {
    const id = ev(SENATOR);
    const a = `summary-${id}`;
    expect(await isLive(a)).toBe(true);
    const iid = await noticeOf(id);
    await expect(reopenIntegrity(db, iid, rev, '')).rejects.toThrow(/理由/);
    // 「訂正・撤回の裁定」の役割がない人はやり直せない。関数を通さず DB を直接書き換えても止まる（ADR-0014・20261201000300）
    await addHumanReviewer(db, 'reopen-publisher', ['publisher']);
    await expect(reopenIntegrity(db, iid, 'reopen-publisher', '合成：役割なしの再開')).rejects.toThrow(/訂正・撤回の裁定/);
    await expect(db.query(`UPDATE integrity_events SET status='candidate', adjudicated_by=NULL, adjudicated_at=NULL, adjudication_note=NULL WHERE integrity_id=$1`, [iid]))
      .rejects.toThrow(/reopened_by/);
    await expect(db.query(`UPDATE integrity_events SET status='candidate', adjudicated_by=NULL, adjudicated_at=NULL, adjudication_note=NULL,
        reopened_by='reopen-publisher', reopened_at=now() WHERE integrity_id=$1`, [iid])).rejects.toThrow(/requires role adjudicator/);
    await reopenIntegrity(db, iid, rev, '合成：訂正文の全文を確認し直す');
    expect(await row(iid)).toMatchObject({ status: 'candidate', adjudicated_by: null, confirmed_by: null });
    expect((await db.query(`SELECT reopened_by, reopened_at IS NOT NULL AS at FROM integrity_events WHERE integrity_id=$1`, [iid])).rows[0]).toEqual({ reopened_by: rev, at: true });
    expect(await isLive(a)).toBe(false);
    expect((await asset(a)).hold_reason).toMatch(/correction candidate/);
    await dismissIntegrity(db, iid, rev, '合成：再確認の結果、やはり別の論文');
    await expect(publish(db, a, rev)).rejects.toThrow(/no valid human approval/);
  });
});

describe('retractions', () => {
  it('a resolved retraction keeps the study out of the public channel', async () => {
    const id = ev('99900001');
    const a = `summary-${id}`;
    const iid = await recordIntegrityCandidate(db, id, 'retraction', 'test', '合成の撤回通知');
    await resolveIntegrity(db, iid, rev, '合成：撤回を確認し、要約を取り下げる');
    await approve(a);
    await publish(db, a, rev); // 要約の承認・公開記録は作れても
    const pub = selectForChannel(await loadModel(db), 'public');
    expect(pub.evidence.map((e) => e.evidence_id)).not.toContain(id); // 撤回された研究は公開版に入らない
  });
});

describe('the integrity CLI', () => {
  it('lists open notices by default and everything with --all', async () => {
    const open = await listIntegrity(db);
    expect(open.every((i) => i.status === 'candidate' || i.status === 'confirmed')).toBe(true);
    const all = await runIntegrityCommand(db, 'list', ['--all']);
    expect(all).toContain('却下（該当しない）');
    expect(all).toContain('解決（反映済み）');
    expect(await runIntegrityCommand(db, 'show', [String(await noticeOf(ev(OPERAM)))])).toContain('理由：');
  });

  it('requires a reason and an integer id', async () => {
    const iid = await recordIntegrityCandidate(db, ev(OPERAM), 'correction', 'test', '合成：CLI 用');
    await expect(runIntegrityCommand(db, 'dismiss', [String(iid), rev])).rejects.toThrow(UsageError);
    await expect(runIntegrityCommand(db, 'dismiss', ['abc', rev, '理由'])).rejects.toThrow(/整数/);
    expect(await runIntegrityCommand(db, 'dismiss', [String(iid), rev, '合成：', '重複した通知'])).toContain('自動では再公開しない');
    expect((await row(iid)).adjudication_note).toBe('合成： 重複した通知');
    await expect(runIntegrityCommand(db, 'record', [ev(OPERAM), 'rumor', 'test'])).rejects.toThrow(/kind/);
  });
});
