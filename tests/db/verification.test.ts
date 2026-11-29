/**
 * 人による原文照合（study_fields / outcomes）の記録と、DB 側の強制（移行 0004）。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../pipeline/db.ts';
import { importWorkClinical, loadWorkImport, type WorkImportResult } from '../../pipeline/import/work-clinical.ts';
import { publish, recordReview, submitForReview } from '../../pipeline/editorial.ts';
import { addOutcome, revokeVerification, verificationSheet, verifyField, verifyOutcome, VerificationError } from '../../pipeline/verify.ts';
import { runVerifyCommand, UsageError } from '../../pipeline/cli-review.ts';
import { loadModel, selectForChannel } from '../../pipeline/snapshot.ts';
import { addHumanReviewer, freshDb } from './helpers.ts';

let db: Db;
let work: WorkImportResult;
let rev: string;
const OPTIMISE = '32453368';
const SPRINTT = '35545258';
const ev = (pmid: string) => work.evidence[pmid]!;
const field = async (id: string, key: string) =>
  (await db.query(`SELECT * FROM study_fields WHERE evidence_id=$1 AND field_key=$2`, [id, key])).rows[0];
const outcomesOf = async (id: string) => (await db.query(`SELECT * FROM outcomes WHERE evidence_id=$1 ORDER BY outcome_id`, [id])).rows;
const LOC = { section: 'Abstract / Results', source_url: 'https://pubmed.ncbi.nlm.nih.gov/32453368/' };

beforeAll(async () => {
  db = await freshDb();
  work = await importWorkClinical(db);
  rev = await addHumanReviewer(db);
});
afterAll(async () => { await db.end(); });

describe('verifying structured fields', () => {
  it('only an active human reviewer can verify', async () => {
    await expect(verifyField(db, { evidenceId: ev(OPTIMISE), fieldKey: 'sample_size', reviewerId: 'nobody', status: 'reported' })).rejects.toThrow(VerificationError);
    await db.query(`INSERT INTO reviewers (reviewer_id, display_name, active) VALUES ('rev-inactive','退任',false)`);
    await expect(verifyField(db, { evidenceId: ev(OPTIMISE), fieldKey: 'sample_size', reviewerId: 'rev-inactive', status: 'reported' })).rejects.toThrow(/有効なレビュアー/);
    // DB でも：直接の SQL でも無効なレビュアーの照合は拒否される
    await expect(db.query(`UPDATE study_fields SET verified_by='rev-inactive', verified_at=now(), data_status='reported' WHERE evidence_id=$1 AND field_key='sample_size'`, [ev(OPTIMISE)]))
      .rejects.toThrow(/active human reviewer/);
  });

  it('rejects unknown keys, "not_verified" as a result, and values on not-reported fields', async () => {
    await expect(verifyField(db, { evidenceId: ev(OPTIMISE), fieldKey: 'abstract', reviewerId: rev, status: 'reported' })).rejects.toThrow(/項目名/);
    await expect(verifyField(db, { evidenceId: ev(OPTIMISE), fieldKey: 'sample_size', reviewerId: rev, status: 'not_verified' })).rejects.toThrow(/revoke/);
    await expect(verifyField(db, { evidenceId: ev(OPTIMISE), fieldKey: 'followup', reviewerId: rev, status: 'not_reported', value: '12週' })).rejects.toThrow(/値を指定しない/);
  });

  it('confirming the current value keeps its provenance; a correction becomes human-entered', async () => {
    const id = ev(OPTIMISE);
    const before = await field(id, 'sample_size');
    const r = await verifyField(db, { evidenceId: id, fieldKey: 'sample_size', reviewerId: rev, status: 'reported', note: '抄録で確認' });
    expect(r.corrected).toBe(false);
    const after = await field(id, 'sample_size');
    expect(after).toMatchObject({ value: before.value, data_status: 'reported', extracted_by_kind: 'ai', verified_by: rev });
    expect(after.ai_run_id).not.toBeNull();

    const c = await verifyField(db, { evidenceId: id, fieldKey: 'age_distribution', reviewerId: rev, status: 'reported', value: '80歳以上（合成の訂正値）', locator: LOC });
    expect(c.corrected).toBe(true);
    expect(await field(id, 'age_distribution')).toMatchObject({ value: '80歳以上（合成の訂正値）', extracted_by_kind: 'human', ai_run_id: null, verified_by: rev });
    const audit = (await db.query(`SELECT detail FROM audit_events WHERE action='verify_field' AND target=$1 ORDER BY audit_id DESC LIMIT 1`, [`${id}:age_distribution`])).rows[0];
    expect(audit.detail).toMatchObject({ status: 'reported', corrected: true });
  });

  it('a reported fact needs a source location (the rule-derived study design has none)', async () => {
    const id = ev(OPTIMISE);
    await expect(verifyField(db, { evidenceId: id, fieldKey: 'study_design', reviewerId: rev, status: 'reported' })).rejects.toThrow(/locator/);
    await expect(db.query(`UPDATE study_fields SET verified_by=$2, verified_at=now(), data_status='reported' WHERE evidence_id=$1 AND field_key='study_design'`, [id, rev]))
      .rejects.toThrow(/verified_fact_locator/);
    await verifyField(db, { evidenceId: id, fieldKey: 'study_design', reviewerId: rev, status: 'reported', locator: { section: 'Title / Design' } });
    const f = await field(id, 'study_design');
    expect(f.value).toMatchObject({ code: 'rct', basis: '人が原文と照合' });
    expect(f.derived_from).toBe('pubmed_publication_type'); // 規則の判定を人が確かめた（訂正ではない）
  });

  it('a verified value cannot keep the "not verified" status (DB)', async () => {
    await expect(db.query(`UPDATE study_fields SET verified_by=$2, verified_at=now() WHERE evidence_id=$1 AND field_key='question'`, [ev(SPRINTT), rev]))
      .rejects.toThrow(/verified_status/);
  });

  it('a field that was not extracted can be recorded as not reported, without a value', async () => {
    const id = ev(OPTIMISE);
    await verifyField(db, { evidenceId: id, fieldKey: 'funding_coi', reviewerId: rev, status: 'not_accessible' });
    expect(await field(id, 'funding_coi')).toMatchObject({ value: null, data_status: 'not_accessible', extracted_by_kind: 'human', verified_by: rev });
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
    await verifyField(db, { evidenceId: id, fieldKey: 'question', reviewerId: rev, status: 'reported', value: '合成の訂正値' });
    await importWorkClinical(db, await loadWorkImport());
    expect(await field(id, 'question')).toMatchObject({ value: '合成の訂正値', verified_by: rev });
  });
});

describe('verifying outcomes', () => {
  it('keeps a 97.5% one-sided interval when confirmed, and records corrections column by column', async () => {
    const [o1, o2] = await outcomesOf(ev(OPTIMISE));
    const r1 = await verifyOutcome(db, { outcomeId: Number(o1.outcome_id), reviewerId: rev, status: 'reported' });
    expect(r1.corrected).toBe(false);
    const v1 = (await outcomesOf(ev(OPTIMISE)))[0];
    expect(v1).toMatchObject({ ci_sided: 'lower_one_sided', ci_upper_unbounded: true, ci_high: null, verified_by: rev, data_status: 'reported', extracted_by_kind: 'ai' });
    expect(Number(v1.ci_level)).toBe(0.975);

    const r2 = await verifyOutcome(db, { outcomeId: Number(o2.outcome_id), reviewerId: rev, status: 'reported', ciHigh: 5.9, note: '合成の訂正' });
    expect(r2.changed).toEqual(['ci_high']);
    expect((await outcomesOf(ev(OPTIMISE)))[1]).toMatchObject({ extracted_by_kind: 'human', verified_by: rev });
  });

  it('a direct edit of a verified number clears the verification (DB)', async () => {
    const [o1] = await outcomesOf(ev(OPTIMISE));
    await db.query(`UPDATE outcomes SET ci_low=0.91 WHERE outcome_id=$1`, [o1.outcome_id]);
    expect((await outcomesOf(ev(OPTIMISE)))[0]).toMatchObject({ verified_by: null, data_status: 'not_verified' });
  });

  it('a revoked human correction is still not overwritten by a re-import', async () => {
    const o2 = (await outcomesOf(ev(OPTIMISE)))[1];
    await revokeVerification(db, { kind: 'outcome', outcomeId: Number(o2.outcome_id) }, rev, '合成：照合のやり直し');
    expect((await outcomesOf(ev(OPTIMISE)))[1]).toMatchObject({ verified_by: null, data_status: 'not_verified', extracted_by_kind: 'human' });
    await importWorkClinical(db, await loadWorkImport());
    expect(Number((await outcomesOf(ev(OPTIMISE)))[1].ci_high)).toBe(5.9);
  });

  it('revoking something that is not verified is an error and needs a reason', async () => {
    const o2 = (await outcomesOf(ev(OPTIMISE)))[1];
    await expect(revokeVerification(db, { kind: 'outcome', outcomeId: Number(o2.outcome_id) }, rev, '理由')).rejects.toThrow(/照合済みではない/);
    await expect(revokeVerification(db, { kind: 'field', evidenceId: ev(OPTIMISE), fieldKey: 'question' }, rev, ' ')).rejects.toThrow(/理由/);
  });

  it('a human-added outcome enters unverified and needs a location', async () => {
    await expect(addOutcome(db, { evidenceId: ev(SPRINTT), enteredBy: rev, name: '合成アウトカム', measure: 'HR', value: 0.9, locator: {} })).rejects.toThrow(/locator/);
    const id = await addOutcome(db, { evidenceId: ev(SPRINTT), enteredBy: rev, name: '合成アウトカム', measure: 'HR', value: 0.9, ciLow: 0.8, ciHigh: 1.01, locator: { section: 'Results', table: 2 } });
    const o = (await db.query(`SELECT * FROM outcomes WHERE outcome_id=$1`, [id])).rows[0];
    expect(o).toMatchObject({ data_status: 'not_verified', extracted_by_kind: 'human', verified_by: null, import_key: null });
  });
});

describe('what the public channel shows', () => {
  it('only verified values of an approved study, never unverified or invalidated ones', async () => {
    const id = ev(SPRINTT);
    await verifyField(db, { evidenceId: id, fieldKey: 'sample_size', reviewerId: rev, status: 'reported' });
    await verifyField(db, { evidenceId: id, fieldKey: 'followup', reviewerId: rev, status: 'not_reported' });
    const asset = `summary-${id}`;
    await submitForReview(db, asset, 'editor');
    await recordReview(db, { assetId: asset, reviewerId: rev, action: 'approve' });
    await publish(db, asset, rev);

    let e = selectForChannel(await loadModel(db), 'public').evidence.find((x) => x.evidence_id === id)!;
    expect(Object.keys(e.fields).sort()).toEqual(['followup', 'sample_size']);
    expect(e.fields['followup']).toMatchObject({ data_status: 'not_reported', value: null, human_verified: true });
    expect(e.outcomes).toHaveLength(0);

    await db.query(`UPDATE study_fields SET value='99999' WHERE evidence_id=$1 AND field_key='sample_size'`, [id]);
    e = selectForChannel(await loadModel(db), 'public').evidence.find((x) => x.evidence_id === id)!;
    expect(Object.keys(e.fields)).toEqual(['followup']);
    expect(JSON.stringify(e)).not.toContain('99999');
  });
});

describe('the verify CLI', () => {
  it('lists every field key with its state and the outcomes with their numbers', async () => {
    const s = await verificationSheet(db, ev(OPTIMISE));
    expect(s.fields).toHaveLength(18);
    const text = await runVerifyCommand(db, 'list', [ev(OPTIMISE)]);
    expect(text).toContain('97.5%片側CI');
    expect(text).toContain('照合済み');
    expect(text).toContain('未抽出');
    expect(await runVerifyCommand(db, 'progress', [])).toMatch(/合計：項目 \d+\/\d+ 照合済み/);
  });

  it('parses options and refuses ambiguous input', async () => {
    const id = ev(SPRINTT);
    await expect(runVerifyCommand(db, 'field', [id, 'setting', rev, '--status', 'reported', '--value', '"a"', '--text', 'b'])).rejects.toThrow(UsageError);
    await expect(runVerifyCommand(db, 'field', [id, 'setting', rev, '--status', 'reported', '--value', 'not json'])).rejects.toThrow(/JSON/);
    await expect(runVerifyCommand(db, 'field', [id, 'setting', rev, '--status', 'reported', '--locator', '[1]'])).rejects.toThrow(/オブジェクト/);
    await expect(runVerifyCommand(db, 'field', [id, 'setting', rev, '--bogus'])).rejects.toThrow(UsageError);
    await expect(runVerifyCommand(db, 'outcome', ['x', rev, '--status', 'reported'])).rejects.toThrow(/整数/);
    expect(await runVerifyCommand(db, 'field', [id, 'setting', rev, '--status', 'reported', '--text', '合成の場面', '--locator', '{"section":"Methods"}']))
      .toContain('値を訂正');
    expect((await field(id, 'setting')).value).toBe('合成の場面');
  });
});
