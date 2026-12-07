/**
 * 結合試験：Work の収集コネクタ・臨床データ下書きと、共通DBの重複排除・既存書誌の保護・
 * 訂正/撤回の候補・公開ゲートが一緒に働くことを確かめる。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../pipeline/db.ts';
import { runIngestion } from '../../pipeline/ingest.ts';
import { importWorkClinical, loadWorkImport, type WorkImportResult } from '../../pipeline/import/work-clinical.ts';
import { pubmedAbstractAcquisitionPermitted, pubmedFetcher } from '../../pipeline/daily.ts';
import { addByPmid } from '../../pipeline/collect-add.ts';
import { publish, recordReview, submitForReview } from '../../pipeline/editorial.ts';
import { correctOutcome, verifyField } from '../../pipeline/review/actions.ts';
import { DESIGN_LABELS } from '../../pipeline/design.ts';
import { resolveIntegrity } from '../../pipeline/integrity.ts';
import { loadModel, selectForChannel } from '../../pipeline/snapshot.ts';
import { makeIdentifier, type Identifier } from '../../pipeline/ids.ts';
import { addHumanReviewer, addTestArticles, freshDb } from './helpers.ts';
import { json, mockHttp, xml } from '../unit/collect-helpers.ts';

let db: Db;
let first: WorkImportResult;
const n = async (sql: string, p: unknown[] = []) => Number((await db.query(sql, p)).rows[0].n);
// 模式データ（架空の研究。ADR-0016）。PMID は架空の範囲
const OPERAM = '99900003'; // 訂正の候補あり
const SENATOR = '99900004'; // 訂正の候補あり
const OPTIMISE = '99900002'; // 97.5% 片側の区間（非劣性）
const OVERLAP = '99900001'; // 先に PubMed の書誌（著者・巻号あり）として入っている
const PLAIN = '99900005'; // 訂正の候補なし・先に入った書誌なし
const SEED_RECORDS = 21 + 18; // PubMed 書誌21件＋書誌シード20件（書誌だけ。2件は PubMed 書誌と同じ論文）

beforeAll(async () => {
  db = await freshDb();
  // 取込より前に、同じ論文の書誌が PubMed から著者・巻号つきで入っている状況
  await runIngestion(db, {
    sourceId: 'DB-PUBMED', queryVersion: 'test-overlap', window: { start: new Date('2026-11-01'), end: new Date('2026-11-02') }, mode: 'manual_import',
    fetchRecords: async () => [{ sourceId: 'DB-PUBMED', retrievedAt: '2026-11-28T00:00:00Z', identifiers: [makeIdentifier('pmid', OVERLAP) as Identifier], documentType: 'journal_article',
      titleOriginal: 'SPECIMEN 1 (synthetic test data, not a real study): intervention A versus usual care', journal: 'Specimen Journal of Synthetic Test Data',
      volume: '12', pages: '1-9', authors: ['Specimen A', 'Specimen B'], topicHints: [] }],
  });
  first = await importWorkClinical(db);
  await addTestArticles(db);
});
afterAll(async () => { await db.end(); });

describe('importing the specimen study drafts', () => {
  it('every study resolves to exactly one GME record; overlapping seed records are not duplicated', async () => {
    expect(Object.keys(first.evidence)).toHaveLength(5);
    expect(new Set(Object.values(first.evidence)).size).toBe(5);
    expect(first.ingestion.conflicts).toBe(0);
    expect(first.ingestion.inserted).toBe(4); // 1件は先に入っていた書誌と同じ論文
    expect(await n(`SELECT count(*)::int n FROM records`)).toBe(SEED_RECORDS + 1 + 4);
  });

  it('re-importing is idempotent (records, outcomes, fields, summaries, notices)', async () => {
    const counts = async () => Promise.all(['records', 'outcomes', 'study_fields', 'asset_versions', 'integrity_events'].map((t) => n(`SELECT count(*)::int n FROM ${t}`)));
    const before = await counts();
    const again = await importWorkClinical(db);
    expect(again.ingestion.inserted).toBe(0);
    expect(again.summaries).toBe(0);
    expect(await counts()).toEqual(before);
  });

  it('everything imported is an unverified AI draft; nothing is approved or live', async () => {
    expect(await n(`SELECT count(*)::int n FROM outcomes WHERE import_key IS NOT NULL AND (verified_by IS NOT NULL OR data_status <> 'not_verified' OR extracted_by_kind <> 'ai')`)).toBe(0);
    expect(await n(`SELECT count(*)::int n FROM study_fields WHERE extracted_by_kind='ai' AND verified_by IS NOT NULL`)).toBe(0);
    expect(await n(`SELECT count(*)::int n FROM review_events`)).toBe(0);
    expect(await n(`SELECT count(*)::int n FROM live_assets`)).toBe(0);
    expect(await n(`SELECT count(*)::int n FROM asset_versions v JOIN editorial_assets a USING (asset_id) WHERE a.asset_kind='evidence_summary' AND v.created_by_kind <> 'ai'`)).toBe(0);
  });

  it('the non-inferiority specimen keeps a 97.5% lower one-sided interval with no upper bound value', async () => {
    const r = (await db.query(`SELECT ci_level, ci_sided, ci_low, ci_high, ci_upper_unbounded FROM outcomes WHERE evidence_id=$1`, [first.evidence[OPTIMISE]])).rows[0];
    expect({ ...r, ci_level: Number(r.ci_level), ci_low: Number(r.ci_low) }).toEqual({ ci_level: 0.975, ci_sided: 'lower_one_sided', ci_low: 0.92, ci_high: null, ci_upper_unbounded: true });
  });
});

describe('provenance of imported drafts', () => {
  it('records who produced the drafts when the bundle carries an import manifest; defaults to the Work collaborator', async () => {
    const files = await loadWorkImport();
    const def = (await db.query(`SELECT provider FROM ai_runs WHERE note LIKE '%Work collaborator%' LIMIT 1`)).rows[0];
    expect(def?.provider).toBe('work-session');
    const one = { clinical: files.clinical.slice(0, 1), metadata: files.metadata, manifest: { producer: 'claude-code-session', note: 'AI draft from PubMed abstracts (test)' } };
    await importWorkClinical(db, one, 'test');
    const r = (await db.query(`SELECT provider, model, note FROM ai_runs WHERE note LIKE '%PubMed abstracts (test)%'`)).rows[0];
    expect(r.provider).toBe('claude-code-session'); // モデル名は記録しない（DB が unspecified に揃える）
    expect(r.note).toContain('AI draft from PubMed abstracts (test)');
  });
});

describe('interval and verification constraints', () => {
  const ins = (cols: string) => db.query(`INSERT INTO outcomes (evidence_id, name, value, data_status, ${cols.split('=')[0]}) VALUES ($1,'x',1,'reported',${cols.split('=')[1]})`, [first.evidence[OPTIMISE]]);
  it('rejects an unbounded side that still carries a value, and mismatched sidedness', async () => {
    await expect(db.query(`INSERT INTO outcomes (evidence_id, name, value, data_status, ci_low, ci_high, ci_sided, ci_upper_unbounded) VALUES ($1,'x',1,'reported',0.9,999,'lower_one_sided',true)`, [first.evidence[OPTIMISE]])).rejects.toThrow(/unbounded_has_no_value/);
    await expect(db.query(`INSERT INTO outcomes (evidence_id, name, value, data_status, ci_low, ci_sided, ci_upper_unbounded) VALUES ($1,'x',1,'reported',0.9,'two_sided',true)`, [first.evidence[OPTIMISE]])).rejects.toThrow(/sidedness/);
    await expect(ins('ci_level=95')).rejects.toThrow(/ci_level_range/);
  });
  it('requires verified_by and verified_at together', async () => {
    const rev = await addHumanReviewer(db);
    await expect(db.query(`UPDATE outcomes SET verified_by=$1 WHERE evidence_id=$2`, [rev, first.evidence[OPTIMISE]])).rejects.toThrow(/verified_pair/);
  });
});

describe('protecting existing bibliographic data', () => {
  it('the Work import (no authors/volume) left the earlier authors, volume and pages in place', async () => {
    const r = (await db.query(`SELECT authors, volume, pages, primary_source_id FROM records WHERE evidence_id=$1`, [first.evidence[OVERLAP]])).rows[0];
    expect(r.authors.length).toBeGreaterThan(0);
    expect(r.volume).toBeTruthy();
    expect(r.primary_source_id).toBe('DB-PUBMED');
  });

  it('a non-primary source only fills blanks and never overwrites the primary source', async () => {
    await db.query(`UPDATE source_permissions SET acquire='allowed', store='allowed' WHERE source_id='DB-CROSSREF' AND data_kind='metadata'`);
    const id = first.evidence[OPTIMISE]!;
    const before = (await db.query(`SELECT title_original, journal, volume FROM records WHERE evidence_id=$1`, [id])).rows[0];
    expect(before.volume).toBeNull();
    const ident = makeIdentifier('pmid', OPTIMISE) as Identifier;
    const r = await runIngestion(db, {
      sourceId: 'DB-CROSSREF', queryVersion: 't', window: { start: new Date('2026-11-01'), end: new Date('2026-11-02') }, mode: 'manual_import',
      fetchRecords: async () => [{ sourceId: 'DB-CROSSREF', retrievedAt: '2026-11-28T00:00:00Z', identifiers: [ident], documentType: 'journal_article', titleOriginal: 'DIFFERENT TITLE FROM ANOTHER SOURCE', journal: 'Other', volume: '323', topicHints: [] }],
    });
    expect(r.status).toBe('succeeded');
    const after = (await db.query(`SELECT title_original, journal, volume FROM records WHERE evidence_id=$1`, [id])).rows[0];
    expect(after.title_original).toBe(before.title_original);
    expect(after.journal).toBe(before.journal);
    expect(after.volume).toBe('323');
  });

  it('a human-verified value is not overwritten by a re-import', async () => {
    const rev = await addHumanReviewer(db);
    const id = first.evidence[OPTIMISE]!;
    await verifyField(db, { evidenceId: id, fieldKey: 'question', reviewerId: rev, value: '人が照合した値', sourceUrl: 'https://example.org/source', locator: 'Methods' });
    const outcomeId = Number((await db.query(`SELECT outcome_id FROM outcomes WHERE evidence_id=$1 ORDER BY outcome_id LIMIT 1`, [id])).rows[0].outcome_id);
    await correctOutcome(db, { outcomeId, reviewerId: rev, patch: { value: 0.97 }, sourceUrl: 'https://example.org/source', locator: 'Results' });
    const r = await importWorkClinical(db, await loadWorkImport());
    expect(r.skippedVerified).toBeGreaterThan(0);
    expect((await db.query(`SELECT value FROM study_fields WHERE evidence_id=$1 AND field_key='question'`, [id])).rows[0].value).toBe('人が照合した値');
    expect(Number((await db.query(`SELECT value FROM outcomes WHERE outcome_id=$1`, [outcomeId])).rows[0].value)).toBe(0.97);
  });
});

describe('corrections, retractions and the publication gate', () => {
  it('OPERAM and SENATOR carry correction candidates and their summaries are held', async () => {
    for (const p of [OPERAM, SENATOR]) {
      const id = first.evidence[p]!;
      expect(await n(`SELECT count(*)::int n FROM integrity_events WHERE evidence_id=$1 AND kind='correction' AND status='candidate'`, [id])).toBe(1);
      const a = (await db.query(`SELECT editorial_status, hold_reason FROM editorial_assets WHERE asset_id=$1`, [`summary-${id}`])).rows[0];
      expect(a.hold_reason).toMatch(/correction candidate/);
    }
  });

  it('an older-version link whose target is not in the DB is not attached to some other study', async () => {
    expect(await n(`SELECT count(*)::int n FROM integrity_events WHERE detail LIKE 'UpdateOf%'`)).toBe(0);
  });

  it('a held summary cannot be published even after a human approval', async () => {
    const rev = await addHumanReviewer(db);
    const asset = `summary-${first.evidence[OPERAM]}`;
    await db.query(`UPDATE editorial_assets SET editorial_status='draft' WHERE asset_id=$1`, [asset]);
    await submitForReview(db, asset, 'editor');
    await recordReview(db, { assetId: asset, reviewerId: rev, action: 'approve' });
    await expect(publish(db, asset, rev)).rejects.toThrow(/unresolved correction\/retraction notice/);
    expect(await n(`SELECT count(*)::int n FROM live_assets WHERE asset_id=$1`, [asset])).toBe(0);
    const pub = selectForChannel(await loadModel(db), 'public');
    expect(pub.evidence.map((e) => e.evidence_id)).not.toContain(first.evidence[OPERAM]);
  });

  it('after a human dismisses the notice and re-approves, it can be published (never automatically)', async () => {
    const rev = await addHumanReviewer(db);
    const id = first.evidence[OPERAM]!;
    const asset = `summary-${id}`;
    const iid = Number((await db.query(`SELECT integrity_id FROM integrity_events WHERE evidence_id=$1 AND kind='correction'`, [id])).rows[0].integrity_id);
    await resolveIntegrity(db, iid, rev, '訂正通知を確認し、要約に影響しないことを確かめた');
    expect(await n(`SELECT count(*)::int n FROM live_assets WHERE asset_id=$1`, [asset])).toBe(0); // 裁定だけでは公開されない
    await publish(db, asset, rev);
    expect(await n(`SELECT count(*)::int n FROM live_assets WHERE asset_id=$1`, [asset])).toBe(1);
  });

  it('an approved, unaffected summary does publish, and the preview shows every draft with its status', async () => {
    const rev = await addHumanReviewer(db);
    const id = first.evidence[PLAIN]!;
    await verifyField(db, {
      evidenceId: id, fieldKey: 'study_design', reviewerId: rev, sourceUrl: 'https://example.org/source', locator: 'Abstract / Methods',
      value: { code: 'systematic_review', label_ja: DESIGN_LABELS.systematic_review, basis: '人が原文と照合' },
    });
    await submitForReview(db, `summary-${id}`, 'editor');
    await recordReview(db, { assetId: `summary-${id}`, reviewerId: rev, action: 'approve' });
    await publish(db, `summary-${id}`, rev);
    const model = await loadModel(db);
    const pub = selectForChannel(model, 'public');
    const e = pub.evidence.find((x) => x.evidence_id === id)!;
    expect(e.summary?.human_approved).toBe(true);
    expect(e.outcomes).toHaveLength(0); // 結果の数値は人の照合前なので公開しない
    expect(e.title_ja).toBeNull();
    const pre = selectForChannel(model, 'preview');
    expect(pre.evidence.filter((x) => Object.values(first.evidence).includes(x.evidence_id))).toHaveLength(5);
    expect(pre.evidence.find((x) => x.evidence_id === first.evidence[OPTIMISE])!.outcomes[0]).toMatchObject({ ci_sided: 'lower_one_sided', ci_upper_unbounded: true });
  });
});

describe('the scheduled PubMed path (EFetch connector, network mocked)', () => {
  it('without a recorded abstract-acquisition permission, EFetch is never requested', async () => {
    expect(await pubmedAbstractAcquisitionPermitted(db)).toBe(false); // 種データでは unknown
    const rev = await addHumanReviewer(db);
    await db.query(`UPDATE sources SET enabled=true, enabled_by=$1, enabled_at=now() WHERE source_id='DB-PUBMED'`, [rev]);
    const { http, calls } = mockHttp('pubmed', () => json({}));
    const w = { start: new Date('2026-11-19T00:00:00Z'), end: new Date('2026-11-20T00:00:00Z') };
    const r = await runIngestion(db, { sourceId: 'DB-PUBMED', queryVersion: 'pubmed-topics-v2', window: w, mode: 'connector', fetchRecords: pubmedFetcher(http, w) }, true);
    expect(r).toMatchObject({ status: 'failed', error: 'permission' });
    expect(calls).toHaveLength(0);
  });

  it('collects by topic, dedupes across topics, and records a RetractionIn notice once', async () => {
    const rev = await addHumanReviewer(db); // 情報源の有効化は人だけができる（DB制約）
    await db.query(`UPDATE sources SET enabled=true, enabled_by=$1, enabled_at=now() WHERE source_id='DB-PUBMED'`, [rev]);
    const { http } = mockHttp('pubmed', (u) =>
      u.pathname.endsWith('esearch.fcgi')
        ? json({ esearchresult: { count: '1', idlist: ['900001'], querytranslation: 'fixture' } })
        : new Response(xml(['900001'], 'RetractionIn'), { status: 200 }));
    const w = { start: new Date('2026-11-20T00:00:00Z'), end: new Date('2026-11-27T00:00:00Z') };
    const r = await runIngestion(db, { sourceId: 'DB-PUBMED', queryVersion: 'pubmed-topics-v2', window: w, mode: 'connector', fetchRecords: pubmedFetcher(http, w, true) }, true);
    expect(r).toMatchObject({ status: 'succeeded', fetched: 3, inserted: 1, duplicates: 2 });
    const id = r.evidenceIds[0]!;
    expect(await n(`SELECT count(*)::int n FROM record_topics WHERE evidence_id=$1`, [id])).toBe(3);
    expect(await n(`SELECT count(*)::int n FROM integrity_events WHERE evidence_id=$1 AND kind='retraction' AND status='candidate'`, [id])).toBe(1);
    expect(JSON.stringify((await db.query(`SELECT metadata FROM record_versions WHERE evidence_id=$1`, [id])).rows)).not.toContain('PROTECTED-TEXT');
  });

  it('a second correction after the first was resolved is a new candidate and holds again', async () => {
    const rev = await addHumanReviewer(db);
    const w = { start: new Date('2026-11-20T00:00:00Z'), end: new Date('2026-11-27T00:00:00Z') };
    const run = async (noticePmid: string) => {
      const doc = xml(['900010']).replace('</MedlineCitation>', `<CommentsCorrectionsList><CommentsCorrections RefType="ErratumIn"><PMID>${noticePmid}</PMID></CommentsCorrections></CommentsCorrectionsList></MedlineCitation>`);
      const { http } = mockHttp('pubmed', (u) =>
        u.pathname.endsWith('esearch.fcgi') ? json({ esearchresult: { count: '1', idlist: ['900010'] } }) : new Response(doc, { status: 200 }));
      return runIngestion(db, { sourceId: 'DB-PUBMED', queryVersion: 'pubmed-topics-v2', window: w, mode: 'connector', fetchRecords: pubmedFetcher(http, w, true) }, true);
    };
    const r1 = await run('800001');
    const id = r1.evidenceIds[0]!;
    const iid = Number((await db.query(`SELECT integrity_id FROM integrity_events WHERE evidence_id=$1`, [id])).rows[0].integrity_id);
    await resolveIntegrity(db, iid, rev, '訂正文を確認した');
    await run('800001'); // 同じ通知の再取得では増えない
    expect(await n(`SELECT count(*)::int n FROM integrity_events WHERE evidence_id=$1 AND kind='correction'`, [id])).toBe(1);
    await run('800002'); // 別の訂正文
    expect(await n(`SELECT count(*)::int n FROM integrity_events WHERE evidence_id=$1 AND kind='correction' AND status='candidate'`, [id])).toBe(1);
    expect(await n(`SELECT count(*)::int n FROM evidence_with_open_notice WHERE evidence_id=$1`, [id])).toBe(1);
  });

  it('a malformed or incomplete batch fails the run without advancing the success window', async () => {
    const before = (await db.query(`SELECT last_success_window_end FROM source_state WHERE source_id='DB-PUBMED'`)).rows[0].last_success_window_end;
    const { http } = mockHttp('pubmed', (u) =>
      u.pathname.endsWith('esearch.fcgi')
        ? json({ esearchresult: { count: '2', idlist: ['900002', '900003'] } })
        : new Response(xml(['900002']), { status: 200 }));
    const w = { start: new Date('2026-11-27T00:00:00Z'), end: new Date('2030-01-01T00:00:00Z') };
    const r = await runIngestion(db, { sourceId: 'DB-PUBMED', queryVersion: 'pubmed-topics-v2', window: w, mode: 'connector', fetchRecords: pubmedFetcher(http, w, true) }, true);
    expect(r).toMatchObject({ status: 'failed', error: 'truncated' });
    const after = (await db.query(`SELECT last_success_window_end FROM source_state WHERE source_id='DB-PUBMED'`)).rows[0].last_success_window_end;
    expect(after.toISOString()).toBe(before.toISOString());
  });
});

describe('adding important studies by PMID (manual, one-shot)', () => {
  it('needs the abstract permission and known topics, then ingests and queues a bibliographic card', async () => {
    const { http } = mockHttp('pubmed', () => new Response(xml(['900777']), { status: 200 }));
    await db.query(`UPDATE source_permissions SET acquire='unknown' WHERE source_id='DB-PUBMED' AND data_kind='abstract'`);
    await expect(addByPmid(db, ['900777'], { topics: ['frailty'], http })).rejects.toThrow(/抄録の取得許可/);
    await db.query(`UPDATE source_permissions SET acquire='conditional' WHERE source_id='DB-PUBMED' AND data_kind='abstract'`);
    await expect(addByPmid(db, ['900777'], { topics: ['nope'], http })).rejects.toThrow(/不明なテーマ/);
    await expect(addByPmid(db, ['12a'], { topics: ['frailty'], http })).rejects.toThrow(/数字だけ/);
    const r = await addByPmid(db, ['900777'], { topics: ['frailty'], http });
    expect(r.ingestion).toMatchObject({ status: 'succeeded', inserted: 1 });
    const id = r.ingestion.evidenceIds[0]!;
    expect(r.cards.created).toContain(`card-${id}`);
    expect(await n(`SELECT count(*)::int n FROM record_topics WHERE evidence_id=$1 AND topic_id='frailty'`, [id])).toBe(1);
  });
});


describe('preparing inputs for summary drafts (drafts:prepare)', () => {
  it('writes the abstracts, metadata and drafting input for the requested study into a private folder', async () => {
    const { prepareDrafts } = await import('../../pipeline/drafts-prepare.ts');
    const { mkdtempSync, readFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { http } = mockHttp('pubmed', () => new Response(xml(['900777']), { status: 200 }));
    await expect(prepareDrafts(db, 'data/drafts', { pmids: ['900777'], http })).rejects.toThrow(/リポジトリの外/);
    await expect(prepareDrafts(db, join(tmpdir(), 'x'), { pmids: ['1'], http })).rejects.toThrow(/正本DBにない PMID/);
    const dir = mkdtempSync(join(tmpdir(), 'gm-drafts-'));
    const r = await prepareDrafts(db, dir, { pmids: ['900777'], http });
    expect(r.studies).toBe(1);
    const input = JSON.parse(readFileSync(join(dir, 'input.json'), 'utf8'));
    expect(input[0]).toMatchObject({ pmid: '900777', topics: ['frailty'] });
    expect(input[0].abstract[0].text).toBe('PROTECTED-TEXT-MUST-NOT-PERSIST'); // 非公開のフォルダにだけ書く（DB には保存しない）
    expect(JSON.parse(readFileSync(join(dir, 'curated-metadata.json'), 'utf8'))[0].identifiers.pmid).toBe('900777');
    expect(JSON.parse(readFileSync(join(dir, 'import-manifest.json'), 'utf8')).producer).toBe('claude-code-session');
  });
});

describe('article candidates (npm run candidates)', () => {
  it('lists, per topic, studies that no article uses yet', async () => {
    const { articleCandidates, formatCandidates } = await import('../../pipeline/article-candidates.ts');
    const rows = await articleCandidates(db, 50);
    expect(rows.length).toBeGreaterThan(0);
    const cited = new Set((await db.query(`SELECT DISTINCT e.evidence_id FROM asset_version_evidence e JOIN asset_versions v ON v.version_id=e.version_id
      JOIN editorial_assets a ON a.asset_id=v.asset_id WHERE a.asset_kind='article'`)).rows.map((r) => r.evidence_id));
    expect(cited.size).toBeGreaterThan(0);
    for (const r of rows) expect(cited.has(r.evidence_id)).toBe(false);
    expect(formatCandidates(rows)).toMatch(/^■ /);
  });
});
