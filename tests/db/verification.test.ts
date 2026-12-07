/**
 * 人による原文照合（study_fields / outcomes）の DB 側の強制（移行 20261130000100、ADR-0011）と、
 * 監修作業台の照合操作がその規則に沿って記録すること。照合の CLI は読み取り専用。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../pipeline/db.ts';
import { importWorkClinical, loadWorkImport, type WorkImportResult } from '../../pipeline/import/work-clinical.ts';
import { publish, recordReview, submitForReview } from '../../pipeline/editorial.ts';
import { addOutcome, correctOutcome, unverifyOutcome, verifyField, verifyOutcome } from '../../pipeline/review/actions.ts';
import { verificationSheet } from '../../pipeline/verify.ts';
import { runVerifyCommand, UsageError } from '../../pipeline/cli-review.ts';
import { loadModel, selectForChannel } from '../../pipeline/snapshot.ts';
import { addHumanReviewer, freshDb } from './helpers.ts';

let db: Db;
let work: WorkImportResult;
let rev: string;
const OPTIMISE = '99900002'; // 模式データ（架空の研究。ADR-0016）：97.5% 片側の区間
const SPRINTT = '99900005'; // 模式データ：効果量2つ（MD・sHR）
const SRC = 'https://example.org/specimen/99900002';
const ev = (pmid: string) => work.evidence[pmid]!;
const field = async (id: string, key: string) =>
  (await db.query(`SELECT * FROM study_fields WHERE evidence_id=$1 AND field_key=$2`, [id, key])).rows[0];
const outcomesOf = async (id: string) => (await db.query(`SELECT * FROM outcomes WHERE evidence_id=$1 ORDER BY outcome_id`, [id])).rows;

beforeAll(async () => {
  db = await freshDb();
  work = await importWorkClinical(db);
  rev = await addHumanReviewer(db);
});
afterAll(async () => { await db.end(); });

describe('verifying structured fields', () => {
  it('only an active human reviewer can verify (DB)', async () => {
    await db.query(`INSERT INTO reviewers (reviewer_id, display_name, active) VALUES ('rev-inactive','退任',false)`);
    await expect(verifyField(db, { evidenceId: ev(OPTIMISE), fieldKey: 'sample_size', reviewerId: 'rev-inactive', locator: 'Abstract' })).rejects.toThrow(/active human reviewer/);
    await expect(db.query(`UPDATE study_fields SET verified_by='rev-inactive', verified_at=now(), data_status='reported' WHERE evidence_id=$1 AND field_key='sample_size'`, [ev(OPTIMISE)]))
      .rejects.toThrow(/active human reviewer/);
  });

  it('confirming the current value keeps its provenance and stores the location; a correction becomes human-entered', async () => {
    const id = ev(OPTIMISE);
    const before = await field(id, 'sample_size');
    await verifyField(db, { evidenceId: id, fieldKey: 'sample_size', reviewerId: rev, sourceUrl: SRC, locator: 'Abstract', note: '抄録で確認' });
    const after = await field(id, 'sample_size');
    expect(after).toMatchObject({ value: before.value, data_status: 'reported', extracted_by_kind: 'ai', verified_by: rev });
    expect(after.locator).toMatchObject({ section: 'Abstract', source_url: SRC });
    expect(after.ai_run_id).not.toBeNull();

    await verifyField(db, { evidenceId: id, fieldKey: 'age_distribution', reviewerId: rev, value: '80歳以上（合成の訂正値）', sourceUrl: SRC, locator: 'Table 1' });
    expect(await field(id, 'age_distribution')).toMatchObject({ value: '80歳以上（合成の訂正値）', extracted_by_kind: 'human', ai_run_id: null, derived_from: null, verified_by: rev });
    const ve = (await db.query(`SELECT action, locator FROM verification_events WHERE evidence_id=$1 AND field_key='age_distribution' ORDER BY verification_id DESC LIMIT 1`, [id])).rows[0];
    expect(ve).toMatchObject({ action: 'correct', locator: 'Table 1' });
  });

  it('a reported fact needs a source location (the rule-derived study design has none)', async () => {
    const id = ev(OPTIMISE);
    await expect(verifyField(db, { evidenceId: id, fieldKey: 'study_design', reviewerId: rev })).rejects.toThrow(/該当箇所/);
    await expect(db.query(`UPDATE study_fields SET verified_by=$2, verified_at=now(), data_status='reported' WHERE evidence_id=$1 AND field_key='study_design'`, [id, rev]))
      .rejects.toThrow(/verified_fact_locator/);
    await verifyField(db, { evidenceId: id, fieldKey: 'study_design', reviewerId: rev, locator: 'Title / Design' });
    const f = await field(id, 'study_design');
    expect(f.value).toMatchObject({ code: 'rct' });
    expect(f.derived_from).toBe('pubmed_publication_type'); // 規則の判定を人が確かめた（訂正ではない）
  });

  it('a verified value cannot keep the "not verified" status (DB)', async () => {
    await expect(db.query(`UPDATE study_fields SET verified_by=$2, verified_at=now() WHERE evidence_id=$1 AND field_key='question'`, [ev(SPRINTT), rev]))
      .rejects.toThrow(/verified_status/);
  });
});

describe('verification is invalidated when the checked content changes', () => {
  it('a direct edit of a verified value clears the verification and returns it to "not verified"', async () => {
    const id = ev(OPTIMISE);
    await db.query(`UPDATE study_fields SET value='"別の値"' WHERE evidence_id=$1 AND field_key='sample_size'`, [id]);
    expect(await field(id, 'sample_size')).toMatchObject({ verified_by: null, verified_at: null, data_status: 'not_verified' });
    const a = (await db.query(`SELECT actor FROM audit_events WHERE action='verification_invalidated' AND target=$1`, [`${id}:sample_size`])).rows;
    expect(a.map((x) => x.actor)).toContain('db-trigger');
  });

  it('changing only the location also invalidates; unrelated columns do not', async () => {
    const id = ev(OPTIMISE);
    await db.query(`UPDATE study_fields SET source_version_id=NULL WHERE evidence_id=$1 AND field_key='age_distribution'`, [id]);
    expect((await field(id, 'age_distribution')).verified_by).toBe(rev);
    await db.query(`UPDATE study_fields SET locator='{"section":"どこか別の場所"}' WHERE evidence_id=$1 AND field_key='age_distribution'`, [id]);
    expect((await field(id, 'age_distribution')).verified_by).toBeNull();
  });

  it('a re-import does not touch verified or human-corrected values', async () => {
    const id = ev(OPTIMISE);
    await verifyField(db, { evidenceId: id, fieldKey: 'question', reviewerId: rev, value: '合成の訂正値', sourceUrl: SRC, locator: 'Introduction' });
    await importWorkClinical(db, await loadWorkImport());
    expect(await field(id, 'question')).toMatchObject({ value: '合成の訂正値', verified_by: rev });
  });
});

describe('verifying outcomes', () => {
  it('keeps a 97.5% one-sided interval when confirmed; a correction becomes human-entered', async () => {
    const [o1, o2] = await outcomesOf(ev(OPTIMISE));
    await verifyOutcome(db, { reviewerId: rev, outcomeId: Number(o1.outcome_id), locator: 'Results' });
    const v1 = (await outcomesOf(ev(OPTIMISE)))[0];
    expect(v1).toMatchObject({ ci_sided: 'lower_one_sided', ci_upper_unbounded: true, ci_high: null, verified_by: rev, data_status: 'reported', extracted_by_kind: 'ai' });
    expect(Number(v1.ci_level)).toBe(0.975);

    await correctOutcome(db, { reviewerId: rev, outcomeId: Number(o2.outcome_id), patch: { ci_high: 5.9 }, sourceUrl: SRC, locator: 'Table 2', note: '合成の訂正' });
    expect((await outcomesOf(ev(OPTIMISE)))[1]).toMatchObject({ extracted_by_kind: 'human', verified_by: rev });
  });

  it('refuses a stand-in bound on a one-sided interval', async () => {
    const [o1] = await outcomesOf(ev(OPTIMISE));
    await expect(correctOutcome(db, { reviewerId: rev, outcomeId: Number(o1.outcome_id), patch: { ci_high: 999 }, sourceUrl: SRC, locator: 'Results' })).rejects.toThrow(/上限を空欄/);
  });

  it('a verified outcome without any stored location cannot be confirmed without one', async () => {
    const [, , o3] = await outcomesOf(ev(OPTIMISE));
    if (!o3) return;
    await db.query(`UPDATE outcomes SET locator=NULL WHERE outcome_id=$1`, [o3.outcome_id]);
    await expect(verifyOutcome(db, { reviewerId: rev, outcomeId: Number(o3.outcome_id) })).rejects.toThrow(/該当箇所/);
    await expect(db.query(`UPDATE outcomes SET verified_by=$2, verified_at=now(), data_status='reported' WHERE outcome_id=$1`, [o3.outcome_id, rev])).rejects.toThrow(/verified_locator/);
  });

  it('a direct edit of a verified number clears the verification (DB)', async () => {
    const [o1] = await outcomesOf(ev(OPTIMISE));
    await db.query(`UPDATE outcomes SET ci_low=0.91 WHERE outcome_id=$1`, [o1.outcome_id]);
    expect((await outcomesOf(ev(OPTIMISE)))[0]).toMatchObject({ verified_by: null, data_status: 'not_verified' });
  });

  it('a revoked human correction is still not overwritten by a re-import', async () => {
    const o2 = (await outcomesOf(ev(OPTIMISE)))[1];
    await unverifyOutcome(db, { reviewerId: rev, outcomeId: Number(o2.outcome_id), note: '合成：照合のやり直し' });
    expect((await outcomesOf(ev(OPTIMISE)))[1]).toMatchObject({ verified_by: null, data_status: 'not_verified', extracted_by_kind: 'human' });
    await importWorkClinical(db, await loadWorkImport());
    expect(Number((await outcomesOf(ev(OPTIMISE)))[1].ci_high)).toBe(5.9);
  });

  it('a human-added outcome keeps its location and is human-entered', async () => {
    const id = await addOutcome(db, { reviewerId: rev, evidenceId: ev(SPRINTT), patch: { name: '合成アウトカム', measure: 'HR', value: 0.9, ci_low: 0.8, ci_high: 1.01 }, sourceUrl: SRC, locator: 'Results, Table 2' });
    const o = (await db.query(`SELECT * FROM outcomes WHERE outcome_id=$1`, [id])).rows[0];
    expect(o).toMatchObject({ data_status: 'reported', extracted_by_kind: 'human', verified_by: rev, import_key: null });
    expect(o.locator).toMatchObject({ section: 'Results, Table 2' });
  });
});

describe('what the public channel shows', () => {
  it('only verified values of an approved study, never unverified or invalidated ones', async () => {
    const id = ev(SPRINTT);
    await verifyField(db, { evidenceId: id, fieldKey: 'sample_size', reviewerId: rev, locator: 'Abstract' });
    // 記載なしの照合（作業台にはまだ操作がないため SQL で記録。DB の規則は同じく適用される）
    await db.query(
      `INSERT INTO study_fields (evidence_id, field_key, value, statement_kind, data_status, extracted_by_kind, verified_by, verified_at)
       VALUES ($1,'followup',NULL,'fact','not_reported','human',$2,now())
       ON CONFLICT (evidence_id, field_key) DO UPDATE SET value=NULL, data_status='not_reported', verified_by=EXCLUDED.verified_by, verified_at=EXCLUDED.verified_at`, [id, rev]);
    const asset = `summary-${id}`;
    await submitForReview(db, asset, 'editor');
    await recordReview(db, { assetId: asset, reviewerId: rev, action: 'approve' });
    await publish(db, asset, rev);

    let e = selectForChannel(await loadModel(db), 'public').evidence.find((x) => x.evidence_id === id)!;
    expect(Object.keys(e.fields).sort()).toEqual(['followup', 'sample_size']);
    expect(e.fields['followup']).toMatchObject({ data_status: 'not_reported', value: null, human_verified: true });

    await db.query(`UPDATE study_fields SET value='99999' WHERE evidence_id=$1 AND field_key='sample_size'`, [id]);
    e = selectForChannel(await loadModel(db), 'public').evidence.find((x) => x.evidence_id === id)!;
    expect(Object.keys(e.fields)).toEqual(['followup']);
    expect(JSON.stringify(e)).not.toContain('99999');
  });
});

describe('the verify CLI (read-only)', () => {
  it('lists every field key with its state and the outcomes with their numbers', async () => {
    const s = await verificationSheet(db, ev(OPTIMISE));
    expect(s.fields).toHaveLength(18);
    const text = await runVerifyCommand(db, 'list', [ev(OPTIMISE)]);
    expect(text).toContain('97.5%片側CI');
    expect(text).toContain('照合済み');
    expect(text).toContain('未抽出');
    expect(await runVerifyCommand(db, 'progress', [])).toMatch(/合計：項目 \d+\/\d+ 照合済み/);
  });

  it('has no write commands: verification is done in the workbench', async () => {
    for (const sub of ['field', 'outcome', 'add-outcome', 'revoke']) {
      await expect(runVerifyCommand(db, sub, [])).rejects.toThrow(UsageError);
    }
    await expect(runVerifyCommand(db, undefined, [])).rejects.toThrow(/review:serve/);
  });
});
