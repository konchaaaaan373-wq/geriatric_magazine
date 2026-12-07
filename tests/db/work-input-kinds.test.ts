/**
 * import-work の AI 実行の入力の種類（import-manifest.json）と、取込前の読み取り専用の確認（--check）。
 * 模式データ（架空の研究・記事。ADR-0016）のフォルダを一時フォルダに写し、manifest だけを変えて試す。
 */
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../pipeline/db.ts';
import { importWorkClinical, loadWorkImport, SPECIMEN_WORK_DIR, validateWorkImport } from '../../pipeline/import/work-clinical.ts';
import { importWorkArticles, importWorkReview } from '../../pipeline/import/work-review.ts';
import { checkWorkImport, staleDecisionNeeded } from '../../pipeline/import/work-check.ts';
import { approveAsset, resolveIssue, reviseParagraph, submitAsset, verifyField, verifyOutcome } from '../../pipeline/review/actions.ts';
import { assetDetail, evidenceDetail } from '../../pipeline/review/model.ts';
import { addHumanReviewer, freshDb } from './helpers.ts';

let db: Db;
let rev: string;
const dirs: string[] = [];
const n = async (sql: string, p: unknown[] = []) => Number((await db.query(sql, p)).rows[0].n);
const PLAIN = '99900005';
const ALL = { source_checked: true, numbers_checked: true, wording_checked: true, applicability_checked: true };

/** 模式データのフォルダの写し。manifest を渡せば import-manifest.json を置く（文字列ならそのまま書く） */
function folder(manifest?: unknown): string {
  const d = mkdtempSync(join(tmpdir(), 'gm-work-kinds-')) + '/';
  cpSync(SPECIMEN_WORK_DIR, d, { recursive: true });
  if (manifest !== undefined) writeFileSync(join(d, 'import-manifest.json'), typeof manifest === 'string' ? manifest : JSON.stringify(manifest));
  dirs.push(d);
  return d;
}
const importAll = async (d: string, opts: { removeStale?: boolean } = {}) => {
  const c = await importWorkClinical(db, await loadWorkImport(d), 'test', opts);
  const r = await importWorkReview(db, d, 'test');
  return { c, r };
};
const articleRunKinds = async (assetId: string) => (await db.query(
  `SELECT r.input_source_kinds AS k FROM editorial_assets a JOIN asset_versions v ON v.version_id=a.current_version_id JOIN ai_runs r ON r.ai_run_id=v.ai_run_id WHERE a.asset_id=$1`, [assetId])).rows[0]?.k;
const counts = async () => ({
  ai_runs: await n(`SELECT count(*)::int AS n FROM ai_runs`),
  versions: await n(`SELECT count(*)::int AS n FROM asset_versions`),
  outcomes: await n(`SELECT count(*)::int AS n FROM outcomes`),
  fields: await n(`SELECT count(*)::int AS n FROM study_fields`),
  events: await n(`SELECT count(*)::int AS n FROM review_events`),
  issues: await n(`SELECT count(*)::int AS n FROM review_issues`),
  audit: await n(`SELECT count(*)::int AS n FROM audit_events`),
});

beforeAll(async () => {
  db = await freshDb();
  rev = await addHumanReviewer(db);
});
afterAll(async () => {
  await db.end();
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

describe('input kinds of the article AI runs (import-manifest.json)', () => {
  it('without a manifest, both runs are recorded as metadata/abstract (never upgraded to full text)', async () => {
    const { c, r } = await importAll(folder());
    expect(c.inputSourceKinds).toEqual(['metadata', 'abstract']);
    expect(r.inputSourceKinds).toEqual(['metadata', 'abstract']);
    expect(await articleRunKinds('public-specimen-walk')).toEqual(['metadata', 'abstract']);
    // 以前と同じ記録の説明（既存の DB の実行記録をそのまま使い回せる）
    expect(await n(`SELECT count(*)::int AS n FROM ai_runs WHERE note='work-articles/1 import (article drafts by the Work collaborator; model id not recorded)'`)).toBe(1);
  });

  it('re-importing the same folder reuses the runs and changes nothing', async () => {
    const before = await counts();
    const { r } = await importAll(folder());
    expect(r.articleVersions).toBe(0);
    expect(r.inputHistoryOnly).toEqual([]);
    const after = await counts();
    expect({ ...after, audit: 0 }).toEqual({ ...before, audit: 0 });
  });

  it('a manifest naming full text records it, in a fixed order, for the clinical and the article runs', async () => {
    const d = folder({ producer: 'test-producer', note: 'specimen with selected full text (test)', input_source_kinds: ['fulltext', 'abstract', 'metadata', 'fulltext'] });
    const before = await counts();
    const { c, r } = await importAll(d);
    expect(c.inputSourceKinds).toEqual(['metadata', 'abstract', 'fulltext']);
    expect(r.inputSourceKinds).toEqual(['metadata', 'abstract', 'fulltext']);
    const runs = (await db.query(`SELECT purpose, provider, input_source_kinds FROM ai_runs WHERE note LIKE '%specimen with selected full text (test)%' ORDER BY purpose`)).rows;
    expect(runs).toEqual([
      { purpose: 'draft_article', provider: 'test-producer', input_source_kinds: ['metadata', 'abstract', 'fulltext'] },
      { purpose: 'structure_extract', provider: 'test-producer', input_source_kinds: ['metadata', 'abstract', 'fulltext'] },
    ]);
    // 本文は同じ → 記事の版は作らない（承認や監修の状態を動かさない）。入力の種類だけが違うことを報告する
    expect(r.articleVersions).toBe(0);
    expect(r.inputHistoryOnly.sort()).toEqual(['clinician-specimen-cga-reading', 'clinician-specimen-noninferiority', 'public-specimen-walk']);
    expect((await counts()).versions).toBe(before.versions);
    // 過去の版の記録は書き換えない
    expect(await articleRunKinds('public-specimen-walk')).toEqual(['metadata', 'abstract']);
  });

  it('the same content and description with a different scope is a different run (the wrong history is not reused)', async () => {
    const m = { producer: 'test-producer', note: 'same note, scope differs (test)' };
    await importWorkArticles(db, folder({ ...m, input_source_kinds: ['metadata', 'abstract'] }), 'test');
    await importWorkArticles(db, folder({ ...m, input_source_kinds: ['metadata', 'abstract', 'fulltext'] }), 'test');
    await importWorkArticles(db, folder({ ...m, input_source_kinds: ['metadata', 'abstract', 'fulltext'] }), 'test');
    const runs = (await db.query(`SELECT input_source_kinds FROM ai_runs WHERE note LIKE '%same note, scope differs (test)%' ORDER BY ai_run_id`)).rows.map((x) => x.input_source_kinds);
    expect(runs).toEqual([['metadata', 'abstract'], ['metadata', 'abstract', 'fulltext']]);
  });

  it('rejects unknown or malformed kinds and a broken manifest before writing anything', async () => {
    const before = await counts();
    for (const bad of [
      { producer: 'p', note: 'n', input_source_kinds: ['metadata', 'pdf'] },
      { producer: 'p', note: 'n', input_source_kinds: [] },
      { producer: 'p', note: 'n', input_source_kinds: 'fulltext' },
      { producer: 'p', note: 'n', input_source_kinds: ['figure'] },
      { producer: '', note: 'n' },
      '{ not json',
    ]) {
      const d = folder(bad);
      await expect(loadWorkImport(d)).rejects.toThrow();
      await expect(importWorkArticles(db, d, 'test')).rejects.toThrow();
    }
    // 呼び出し側が manifest を直接渡しても、取込の前の検証で止まる
    const files = await loadWorkImport(folder());
    await expect(importWorkClinical(db, { ...files, manifest: { producer: 'p', note: 'n', input_source_kinds: ['pdf'] } }, 'test')).rejects.toThrow(/unknown kind/);
    expect(await counts()).toEqual(before);
  });

  it('a study checked in full text needs fulltext in a manifest that lists kinds; without kinds it only warns', async () => {
    const files = await loadWorkImport(folder());
    const clinical = files.clinical.map((e, i) => (i === 0 ? { ...e, verification: { ...e.verification, scope: 'full_text_checked' as const } } : e));
    expect(validateWorkImport({ ...files, clinical, manifest: { producer: 'p', note: 'n', input_source_kinds: ['metadata', 'abstract'] } }).join()).toMatch(/full_text_checked.*add fulltext/);
    expect(validateWorkImport({ ...files, clinical, manifest: { producer: 'p', note: 'n', input_source_kinds: ['metadata', 'abstract', 'fulltext'] } })).toEqual([]);
    expect(validateWorkImport({ ...files, clinical })).toEqual([]);
  });
});

describe('human work survives a history-only re-import', () => {
  it('a human-edited article and an approved summary are left as they are', async () => {
    // 人の編集（記事）
    const art = (await assetDetail(db, 'public-specimen-walk'))!;
    const sec = art.sections.findIndex((s) => s.blocks[0]?.type === 'paragraphs');
    await reviseParagraph(db, { reviewerId: rev, assetId: 'public-specimen-walk', expectedVersionNo: art.header.version_no, sectionIndex: sec, blockIndex: 0, paragraphIndex: 0, text: '人が直した段落（試験）' });
    // 人の照合と承認（要約）
    const id = (await db.query(`SELECT evidence_id FROM identifiers WHERE id_type='pmid' AND value_normalized=$1`, [PLAIN])).rows[0].evidence_id;
    const d = (await evidenceDetail(db, id))!;
    for (const o of d.outcomes) await verifyOutcome(db, { reviewerId: rev, outcomeId: o.outcome_id, expectedHash: o.row_hash, sourceUrl: 'https://example.org/specimen', locator: 'Results' });
    for (const f of d.fields) await verifyField(db, { reviewerId: rev, evidenceId: id, fieldKey: f.field_key, expectedHash: f.row_hash, locator: 'Methods' });
    for (const r of (await db.query(`SELECT issue_id FROM review_issues WHERE evidence_id=$1 AND status='open'`, [id])).rows) {
      await resolveIssue(db, { reviewerId: rev, issueId: Number(r.issue_id), status: 'resolved', resolution: '試験' });
    }
    const sum = (await db.query(`SELECT asset_id FROM editorial_assets WHERE primary_evidence_id=$1 AND asset_kind='evidence_summary'`, [id])).rows[0].asset_id;
    await submitAsset(db, { actorId: rev, assetId: sum });
    await approveAsset(db, { reviewerId: rev, assetId: sum, expectedVersionNo: (await assetDetail(db, sum))!.header.version_no, checklist: ALL });
    const snap = async () => ({
      human: (await db.query(`SELECT version_id, content_hash FROM asset_versions WHERE created_by_kind='human' ORDER BY version_id`)).rows,
      events: (await db.query(`SELECT * FROM review_events ORDER BY 1`)).rows,
      verifiedOutcomes: (await db.query(`SELECT outcome_id, value, ci_low, ci_high, verified_by FROM outcomes WHERE verified_by IS NOT NULL ORDER BY outcome_id`)).rows,
      verifiedFields: (await db.query(`SELECT evidence_id, field_key, value, verified_by FROM study_fields WHERE verified_by IS NOT NULL ORDER BY 1, 2`)).rows,
      status: (await db.query(`SELECT asset_id, editorial_status, current_version_id FROM editorial_assets ORDER BY asset_id`)).rows,
    });
    const before = await snap();
    const { c, r } = await importAll(folder({ producer: 'p2', note: 'history-only change after human work (test)', input_source_kinds: ['metadata', 'abstract', 'fulltext'] }));
    expect(c.summaries).toBe(0);
    expect(r.articleVersions).toBe(0);
    expect(await snap()).toEqual(before);
  });
});

describe('read-only check before import (import-work --check)', () => {
  it('reports add/update/skip/delete candidates and untouched outcomes without writing', async () => {
    const id = (await db.query(`SELECT evidence_id FROM identifiers WHERE id_type='pmid' AND value_normalized='99900002'`)).rows[0].evidence_id;
    // 以前の取込にあって今回の受け渡しにない未照合の結果（正本DBで別の取込が加えた指標の代わり）と、別の経路の結果
    await db.query(`INSERT INTO outcomes (evidence_id, name, value, data_status, extracted_by_kind, import_key) VALUES ($1,'以前の指標（試験）',1,'not_verified','ai','work-clinical/1:99900002:以前の指標')`, [id]);
    await db.query(`INSERT INTO outcomes (evidence_id, name, value, data_status, extracted_by_kind) VALUES ($1,'別の経路の指標（試験）',1,'not_verified','ai')`, [id]);
    const d = folder({ producer: 'p3', note: 'check (test)', input_source_kinds: ['metadata', 'abstract', 'fulltext'] });
    const before = await counts();
    const res = await checkWorkImport(db, await loadWorkImport(d), d);
    expect(await counts()).toEqual(before);
    expect(res.read_only).toBe(true);
    expect(res.valid).toBe(true);
    expect(res.ai_runs.clinical).toEqual({ input_source_kinds: ['metadata', 'abstract', 'fulltext'], reused: false });
    const s = res.studies.find((x) => x.pmid === '99900002')!;
    expect(s.outcomes.deleteCandidates).toEqual(['以前の指標（試験）']);
    expect(s.outcomes.untouchedOtherOutcomes).toEqual(['別の経路の指標（試験）']);
    expect(res.studies.find((x) => x.pmid === PLAIN)!.outcomes.skippedVerified.length).toBeGreaterThan(0);
    expect(res.studies.find((x) => x.pmid === PLAIN)!.fields.skippedVerified).toBeGreaterThan(0);
    expect(res.articles.find((a) => a.asset_id === 'public-specimen-walk')!.plan).toBe('skip_human');
    expect(res.articles.find((a) => a.asset_id === 'clinician-specimen-cga-reading')!.plan).toBe('input_history_only');
    // 削除候補があれば、残すか消すかを明示するまで CLI は取り込まない
    expect(staleDecisionNeeded(res, undefined)).toMatch(/--keep-stale/);
    expect(staleDecisionNeeded(res, 'keep')).toBeNull();
    // 残すことを選べば残り、件数が報告される
    const { c } = await importAll(d, { removeStale: false });
    expect(c.keptStaleUnverified).toBe(1);
    expect(await n(`SELECT count(*)::int AS n FROM outcomes WHERE import_key='work-clinical/1:99900002:以前の指標'`)).toBe(1);
    // 消すことを選べば、未照合の行だけが消える。別の経路の行は残る
    const { c: c2 } = await importAll(d, { removeStale: true });
    expect(c2.removedStale).toBe(1);
    expect(await n(`SELECT count(*)::int AS n FROM outcomes WHERE evidence_id=$1 AND name='別の経路の指標（試験）'`, [id])).toBe(1);
  });

  it('after an import of the same folder, everything is unchanged and the runs are reused', async () => {
    const d = folder({ producer: 'p3', note: 'check (test)', input_source_kinds: ['metadata', 'abstract', 'fulltext'] });
    const res = await checkWorkImport(db, await loadWorkImport(d), d);
    expect(res.ai_runs).toEqual({ clinical: { input_source_kinds: ['metadata', 'abstract', 'fulltext'], reused: true }, articles: { input_source_kinds: ['metadata', 'abstract', 'fulltext'], reused: true } });
    for (const s of res.studies) {
      expect(s.fields.add + s.fields.update).toBe(0);
      expect(s.outcomes.add.length + s.outcomes.update.length + s.outcomes.deleteCandidates.length).toBe(0);
      expect(['unchanged', 'skip_human']).toContain(s.summary);
    }
  });

  it('flags an article whose evidence is neither in the DB nor in the folder', async () => {
    const d = folder();
    writeFileSync(join(d, 'article-manifest.json'), JSON.stringify([{ asset_id: 'clinician-specimen-missing', audience: 'clinician', path: 'articles/public/specimen-walk.md', evidence_ids: ['ev-99900099'] }]));
    const res = await checkWorkImport(db, await loadWorkImport(d), d);
    expect(res.valid).toBe(false);
    expect(res.articles[0]!.plan).toBe('evidence_missing');
  });
});
