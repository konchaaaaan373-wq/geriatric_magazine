import { request } from 'node:http';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../pipeline/db.ts';
import { importWorkClinical, loadWorkImport } from '../../pipeline/import/work-clinical.ts';
import { importWorkReview, parseWorkArticle } from '../../pipeline/import/work-review.ts';
import {
  addOutcome, approveAsset, correctOutcome, raiseIssue, resolveIssue, reviseParagraph, submitAsset, syncAutoIssues, verifyField, verifyOutcome, ReviewConflict,
} from '../../pipeline/review/actions.ts';
import { assetDetail, evidenceDetail, reviewQueue } from '../../pipeline/review/model.ts';
import { verifyMany } from '../../pipeline/review/actions.ts';
import { renderEvidence, renderQueue } from '../../pipeline/review/render.ts';
import { recordReview, VersionConflict } from '../../pipeline/editorial.ts';
import { startReviewServer } from '../../scripts/review-server.ts';
import { addHumanReviewer, freshDb, TEST_PASSPHRASE } from './helpers.ts';
import { setPassphrase } from '../../pipeline/auth.ts';

let db: Db;
let rev: string;
const ALL = { source_checked: true, numbers_checked: true, wording_checked: true, applicability_checked: true };
// 模式データ（架空の研究・記事。ADR-0016）
const OPT = 'clinician-specimen-noninferiority';
const NONINF = '99900002'; // 記事 OPT の [1]。97.5% 片側の区間（0.98）
const SUMMARY_STUDY = '99900005'; // 自己検証の指摘あり・要約の本文に分母（参加者数）がある

async function evidenceByPmid(pmid: string): Promise<string> {
  return (await db.query(`SELECT evidence_id FROM identifiers WHERE id_type='pmid' AND value_normalized=$1`, [pmid])).rows[0].evidence_id;
}

beforeAll(async () => {
  db = await freshDb();
  await importWorkClinical(db);
  await importWorkReview(db);
  rev = await addHumanReviewer(db);
}, 120_000);
afterAll(async () => { await db?.end(); });

describe('Work article and quality review import', () => {
  it('imports the article drafts and the self-verification findings as blocking issues', async () => {
    const a = await db.query(`SELECT count(*)::int AS n FROM editorial_assets a JOIN asset_versions v ON v.version_id=a.current_version_id WHERE a.asset_kind='article' AND v.created_by_kind='ai' AND a.asset_id LIKE '%-%-%' AND a.asset_id NOT LIKE 'article-%'`);
    expect(a.rows[0].n).toBe(3);
    const i = await db.query(`SELECT count(*)::int AS n FROM review_issues WHERE origin='work_quality_review' AND severity='blocking' AND status='open'`);
    expect(i.rows[0].n).toBe(5);
  });

  it('is idempotent and does not reopen closed issues', async () => {
    const issue = (await db.query(`SELECT issue_id FROM review_issues WHERE issue_key='work-quality:Q-SPEC-REGISTER'`)).rows[0].issue_id;
    await resolveIssue(db, { reviewerId: rev, issueId: Number(issue), status: 'resolved', resolution: '登録番号の一次資料を確認した（試験）' });
    const r = await importWorkReview(db);
    expect(r).toMatchObject({ articleVersions: 0, issuesSkippedClosed: 1 });
    expect((await db.query(`SELECT status FROM review_issues WHERE issue_id=$1`, [issue])).rows[0].status).toBe('resolved');
  });

  it('removes stale unverified outcomes when a metric label changes upstream', async () => {
    const files = await loadWorkImport();
    const e = files.clinical.find((c) => c.metrics.length > 0)!;
    const id = await evidenceByPmid(e.identifiers.pmid!);
    const before = (await db.query(`SELECT count(*)::int AS n FROM outcomes WHERE evidence_id=$1`, [id])).rows[0].n;
    e.metrics[0]!.label = `${e.metrics[0]!.label}（名称変更の試験）`;
    const r = await importWorkClinical(db, files);
    expect(r.removedStale).toBe(1);
    expect((await db.query(`SELECT count(*)::int AS n FROM outcomes WHERE evidence_id=$1`, [id])).rows[0].n).toBe(before);
    await importWorkClinical(db); // 元に戻す
  });

  it('parses [n] references and the source list', () => {
    const a = parseWorkArticle('---\nx: 1\n---\n# 題\n\n本文[2]。\n\n## 出典\n\n1. A. [PubMed](https://pubmed.ncbi.nlm.nih.gov/111/)\n2. B. [PubMed](https://pubmed.ncbi.nlm.nih.gov/222/)\n');
    expect(a.title).toBe('題');
    expect(a.references).toEqual(['111', '222']);
    expect(a.paragraphs[0]).toMatchObject({ refs: [2] });
  });
});

describe('number matching on an article draft (specimen)', () => {
  it('maps [n] paragraphs to the cited study and flags unverified numbers', async () => {
    const d = (await assetDetail(db, OPT))!;
    const opt = await evidenceByPmid(NONINF);
    const p = d.paragraphs.find((x) => x.text.includes('86.4%'))!;
    expect(p.explicitRefs).toBe(true);
    expect(p.evidenceIds).toEqual([opt]);
    const n = p.numbers.find((x) => x.token.raw === '0.98')!;
    expect(n.status).toBe('unverified');
    const r = await syncAutoIssues(db, OPT);
    expect(r.blocking).toBeGreaterThan(0);
  });

  it('turns a number green after the outcome is verified, and closes the auto issue when it clears', async () => {
    const opt = await evidenceByPmid(NONINF);
    const o = (await evidenceDetail(db, opt))!.outcomes.find((x) => x.value === 0.98)!;
    await verifyOutcome(db, { reviewerId: rev, outcomeId: o.outcome_id, expectedHash: o.row_hash });
    const d = (await assetDetail(db, OPT))!;
    expect(d.paragraphs.flatMap((p) => p.numbers).find((x) => x.token.raw === '0.98')!.status).toBe('verified');
    const before = (await db.query(`SELECT count(*)::int AS n FROM review_issues WHERE asset_id=$1 AND origin='auto_check' AND status='open'`, [OPT])).rows[0].n;
    // 本文を直して、未照合の数値をなくす（人の新しい版になる）
    const p = d.paragraphs.find((x) => x.text.includes('架空の研究オ'))!;
    const v = await reviseParagraph(db, { reviewerId: rev, assetId: OPT, expectedVersionNo: d.header.version_no, sectionIndex: p.sectionIndex, blockIndex: p.blockIndex, paragraphIndex: p.paragraphIndex, text: '【模式】架空の研究オの結果は、別の指標として示された。[3]' });
    expect(v!.versionNo).toBe(d.header.version_no + 1);
    const after = (await db.query(`SELECT count(*)::int AS n FROM review_issues WHERE asset_id=$1 AND origin='auto_check' AND status='open'`, [OPT])).rows[0].n;
    expect(after).toBeLessThan(before);
    const st = (await db.query(`SELECT a.editorial_status, v.created_by_kind FROM editorial_assets a JOIN asset_versions v ON v.version_id=a.current_version_id WHERE a.asset_id=$1`, [OPT])).rows[0];
    expect(st).toEqual({ editorial_status: 'draft', created_by_kind: 'human' });
  });

  it('refuses to approve while blocking issues remain (app and DB)', async () => {
    await submitAsset(db, { actorId: rev, assetId: OPT });
    const d = (await assetDetail(db, OPT))!;
    await expect(approveAsset(db, { reviewerId: rev, assetId: OPT, expectedVersionNo: d.header.version_no, checklist: { source_checked: true } })).rejects.toThrow(/承認の前に確認/);
    await expect(approveAsset(db, { reviewerId: rev, assetId: OPT, expectedVersionNo: d.header.version_no, checklist: ALL })).rejects.toThrow(/open blocking review issue/);
    // CLI など作業台を通らない経路でも DB が拒否する
    await expect(db.query(`INSERT INTO review_events (asset_id, version_id, content_hash, reviewer_id, action) VALUES ($1,$2,$3,$4,'approve')`,
      [OPT, d.header.version_id, d.header.content_hash, rev])).rejects.toThrow(/open blocking review issue/);
  });
});

describe('verification actions', () => {
  it('rejects a stale screen and requires source and locator for corrections', async () => {
    const id = await evidenceByPmid(SUMMARY_STUDY);
    const o = (await evidenceDetail(db, id))!.outcomes[0]!;
    await expect(verifyOutcome(db, { reviewerId: rev, outcomeId: o.outcome_id, expectedHash: 'stale' })).rejects.toBeInstanceOf(ReviewConflict);
    await expect(correctOutcome(db, { reviewerId: rev, outcomeId: o.outcome_id, expectedHash: o.row_hash, patch: { value: 15.44 }, sourceUrl: 'https://example.org/specimen/99900005', locator: ' ' })).rejects.toThrow(/位置/);
    await expect(db.query(`INSERT INTO verification_events (evidence_id, target_kind, outcome_id, action, reviewer_id, before_value, after_value) VALUES ($1,'outcome',$2,'correct',$3,'{}','{}')`, [id, o.outcome_id, rev])).rejects.toThrow(/check constraint/);
  });

  it('records before and after values for a correction', async () => {
    const id = await evidenceByPmid(SUMMARY_STUDY);
    const o = (await evidenceDetail(db, id))!.outcomes[0]!;
    await correctOutcome(db, { reviewerId: rev, outcomeId: o.outcome_id, expectedHash: o.row_hash, patch: { ci_high: 109.63 }, sourceUrl: 'https://example.org/specimen/99900005', locator: 'Results, Table 2', note: '試験' });
    const d = (await evidenceDetail(db, id))!;
    expect(d.outcomes[0]).toMatchObject({ ci_high: 109.63, data_status: 'reported', verified_by: rev });
    expect(d.history[0]).toMatchObject({ action: 'correct', locator: 'Results, Table 2' });
    const f = d.fields.find((x) => x.field_key === 'study_design')!;
    await verifyField(db, { reviewerId: rev, evidenceId: id, fieldKey: 'study_design', expectedHash: f.row_hash, locator: 'Methods' });
    expect((await evidenceDetail(db, id))!.fields.find((x) => x.field_key === 'study_design')!.verified_by).toBe(rev);
  });

  it('lets a summary be approved once its study issues are resolved; another article\'s auto issue does not block it', async () => {
    const id = await evidenceByPmid(SUMMARY_STUDY);
    const sum = (await db.query(`SELECT asset_id FROM editorial_assets WHERE primary_evidence_id=$1 AND asset_kind='evidence_summary'`, [id])).rows[0].asset_id;
    await raiseIssue(db, { reviewerId: rev, evidenceId: id, severity: 'advisory', summary: '注意だけ（承認は止めない）' });
    await submitAsset(db, { actorId: rev, assetId: sum });
    const v = (await assetDetail(db, sum))!.header.version_no;
    await expect(approveAsset(db, { reviewerId: rev, assetId: sum, expectedVersionNo: v, checklist: ALL })).rejects.toThrow(/blocking/);
    const q = (await db.query(`SELECT issue_id FROM review_issues WHERE evidence_id=$1 AND origin='work_quality_review' AND status='open'`, [id])).rows;
    for (const r of q) await resolveIssue(db, { reviewerId: rev, issueId: Number(r.issue_id), status: 'resolved', resolution: '本文 Table 2 で確認し、区間を修正した（試験）' });
    // 要約の本文に出てくる数値（項目の文中の分母など）も照合する
    await expect(approveAsset(db, { reviewerId: rev, assetId: sum, expectedVersionNo: v, checklist: ALL })).rejects.toThrow(/blocking/);
    for (const f of (await evidenceDetail(db, id))!.fields.filter((x) => !x.verified_by)) {
      await verifyField(db, { reviewerId: rev, evidenceId: id, fieldKey: f.field_key, expectedHash: f.row_hash, locator: 'Methods' });
    }
    await approveAsset(db, { reviewerId: rev, assetId: sum, expectedVersionNo: v, checklist: ALL });
    expect((await db.query(`SELECT editorial_status FROM editorial_assets WHERE asset_id=$1`, [sum])).rows[0].editorial_status).toBe('approved');
  });

  it('refuses to record an approval against a version other than the one the reviewer checked', async () => {
    const d = (await assetDetail(db, OPT))!;
    const before = (await db.query(`SELECT current_version_id FROM editorial_assets WHERE asset_id=$1`, [OPT])).rows[0].current_version_id;
    // 確認の後に別の改稿が入り、現在の版が差し替わった状況
    const p = d.paragraphs[0]!;
    await reviseParagraph(db, { reviewerId: rev, assetId: OPT, expectedVersionNo: d.header.version_no, sectionIndex: p.sectionIndex, blockIndex: p.blockIndex, paragraphIndex: p.paragraphIndex, text: `${p.text}（確認後の改稿）` });
    const after = (await db.query(`SELECT current_version_id FROM editorial_assets WHERE asset_id=$1`, [OPT])).rows[0].current_version_id;
    expect(after).not.toBe(before);
    const count = async () => Number((await db.query(`SELECT count(*) FROM review_events WHERE asset_id=$1`, [OPT])).rows[0].count);
    const n = await count();
    await expect(recordReview(db, { assetId: OPT, reviewerId: rev, action: 'comment', expectedVersionId: before })).rejects.toBeInstanceOf(VersionConflict);
    expect(await count()).toBe(n);
    await recordReview(db, { assetId: OPT, reviewerId: rev, action: 'comment', expectedVersionId: after });
    expect(await count()).toBe(n + 1);
  });

  it('adds a missing outcome from the source and matches the article number', async () => {
    const opt = await evidenceByPmid(NONINF);
    await addOutcome(db, { reviewerId: rev, evidenceId: opt, patch: { name: '模式アウトカムB（達成割合）', measure: 'proportion', value: 86.4, unit: '%', population: '模式の解析集団' }, sourceUrl: 'https://example.org/specimen/99900002', locator: 'Abstract / Results' });
    const d = (await assetDetail(db, OPT))!;
    expect(d.paragraphs.flatMap((p) => p.numbers).find((x) => x.token.raw === '86.4')!.status).toBe('verified');
    await expect(addOutcome(db, { reviewerId: rev, evidenceId: opt, patch: { name: 'x', value: 1 }, sourceUrl: 'http://example.com', locator: 'x' })).rejects.toThrow(/https/);
  });

  it('cannot close an automatic issue by hand', async () => {
    const auto = (await db.query(`SELECT issue_id FROM review_issues WHERE origin='auto_check' AND status='open' LIMIT 1`)).rows[0];
    await expect(resolveIssue(db, { reviewerId: rev, issueId: Number(auto.issue_id), status: 'resolved', resolution: 'x' })).rejects.toThrow(/自動照合/);
  });

  it('shows the paragraph and character diff between versions (I05)', async () => {
    const { versionDiff } = await import('../../pipeline/review/model.ts');
    const d = (await versionDiff(db, OPT))!;
    expect(d.to).toBeGreaterThan(d.from);
    const changed = d.ops.filter((o) => o.op === 'change');
    expect(changed.length).toBeGreaterThan(0);
    expect(changed.some((o) => o.op === 'change' && o.chars.some((c) => c.op === 'add' && c.text.includes('確認後の改稿')))).toBe(true);
    expect((await versionDiff(db, OPT, 1, 1))!.ops.every((o) => o.op === 'same')).toBe(true);
  });

  it('lists the queue with counts', async () => {
    const q = await reviewQueue(db);
    expect(q.evidence.length).toBeGreaterThanOrEqual(20);
    expect(q.assets.some((a) => a.asset_id === OPT)).toBe(true);
  });
});

describe('review server', () => {
  let server: Server;
  let base: URL;
  let csrf: string;
  beforeAll(async () => {
    await setPassphrase(db, rev, TEST_PASSPHRASE);
    const s = await startReviewServer({ db, reviewerId: rev, passphrase: TEST_PASSPHRASE, port: 0 });
    server = s.server; base = new URL(s.url); csrf = s.csrf;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  function http(method: string, path: string, opts: { host?: string; origin?: string; body?: Record<string, string> } = {}): Promise<{ status: number; body: string; location?: string | undefined }> {
    const body = opts.body ? new URLSearchParams(opts.body).toString() : undefined;
    return new Promise((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port: base.port, path, method, headers: {
        host: opts.host ?? base.host, ...(opts.origin ? { origin: opts.origin } : {}),
        ...(body ? { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(body) } : {}) } }, (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => resolve({ status: res.statusCode!, body: data, location: res.headers.location }));
      });
      req.on('error', reject);
      if (body) req.write(body);
      req.end();
    });
  }

  it('refuses unknown host names, foreign origins and missing CSRF tokens', async () => {
    expect((await http('GET', '/', { host: 'evil.example:80' })).status).toBe(421);
    expect((await http('POST', '/action', { origin: 'https://evil.example', body: { csrf, op: 'sync_auto', asset_id: OPT } })).status).toBe(403);
    expect((await http('POST', '/action', { body: { op: 'sync_auto', asset_id: OPT } })).status).toBe(403);
  });

  it('lists notices and adjudicates one from the screen (reason required)', async () => {
    const page = await http('GET', '/integrity');
    expect(page.status).toBe(200);
    expect(page.body).toContain('公開を止める種類');
    const n = (await db.query(`SELECT integrity_id FROM integrity_events WHERE kind='source_version_change' AND status='candidate' ORDER BY integrity_id LIMIT 1`)).rows[0].integrity_id;
    const noReason = await http('POST', '/action', { body: { csrf, op: 'integrity_dismiss', integrity_id: String(n), reason: '', back: '/integrity' } });
    expect(decodeURIComponent(noReason.location!)).toMatch(/^\/integrity\?err=.*理由/);
    const ok = await http('POST', '/action', { body: { csrf, op: 'integrity_dismiss', integrity_id: String(n), reason: '書誌の表記の更新のみで内容に影響しない（試験）', back: '/integrity' } });
    expect(ok.location).toMatch(/^\/integrity\?ok=/);
    expect((await db.query(`SELECT status, adjudicated_by FROM integrity_events WHERE integrity_id=$1`, [n])).rows[0]).toEqual({ status: 'dismissed', adjudicated_by: rev });
  });

  it('renders the version diff page', async () => {
    const r = await http('GET', `/asset/${OPT}/diff`);
    expect(r.status).toBe(200);
    expect(r.body).toContain('版の差分');
    expect(r.body).toContain('<ins>');
  });

  it('renders the queue, a study and an article side by side', async () => {
    expect((await http('GET', '/')).body).toContain('監修の一覧');
    const opt = await evidenceByPmid(NONINF);
    const ev = await http('GET', `/evidence/${opt}`);
    expect(ev.status).toBe(200);
    expect(ev.body).toContain('原著の該当箇所');
    expect(ev.body).toContain('本文での記述');
    const art = await http('GET', `/asset/${OPT}`);
    expect(art.body).toContain('本文と根拠の照合');
    expect(art.body).not.toMatch(/<script/i);
  });

  it('verifies an outcome through the form', async () => {
    const id = await evidenceByPmid('99900001');
    const o = (await evidenceDetail(db, id))!.outcomes.find((x) => x.value != null && !x.verified_by)!;
    const r = await http('POST', '/action', { origin: `http://${base.host}`, body: { csrf, op: 'verify_outcome', outcome_id: String(o.outcome_id), expected: o.row_hash, back: `/evidence/${id}`, opened: String(Date.now() - 42_000) } });
    expect(r.status).toBe(303);
    // 所要時間の実測（O02）：画面を描いてから記録までの時間が照合記録に付く
    const t = (await db.query(`SELECT elapsed_ms FROM verification_events WHERE outcome_id=$1 ORDER BY verification_id DESC LIMIT 1`, [o.outcome_id])).rows[0].elapsed_ms;
    expect(t).toBeGreaterThanOrEqual(42_000);
    expect(t).toBeLessThan(120_000);
    const { reviewMetrics } = await import('../../pipeline/review/metrics.ts');
    const m = await reviewMetrics(db);
    expect(m.per_reviewer.find((x) => x.reviewer_id === rev)!.timed).toBeGreaterThanOrEqual(1);
    expect(m.estimate_hours).not.toBeNull();
    expect(r.location).toMatch(new RegExp(`^/evidence/${id}\\?ok=`));
    expect((await db.query(`SELECT verified_by FROM outcomes WHERE outcome_id=$1`, [o.outcome_id])).rows[0].verified_by).toBe(rev);
    const again = await http('POST', '/action', { body: { csrf, op: 'verify_outcome', outcome_id: String(o.outcome_id), expected: o.row_hash, back: `/evidence/${id}` } });
    expect(decodeURIComponent(again.location!)).toMatch(/err=.*変更されています/);
  });
});

describe('verifying several fields and numbers at once (fewer operations for one reviewer)', () => {
  it('records the selected items seen on the screen, uses the common locator, and reports the rest', async () => {
    const id = await evidenceByPmid('99900003');
    const d = (await evidenceDetail(db, id))!;
    const html = renderEvidence({ reviewerId: rev, reviewerName: 'x', csrf: 'x' }, d);
    expect(html).toContain('id="bulk-verify"');
    // キーボード操作（スクリプトなしの accesskey）：まとめて照合は v。承認にはキーを割り当てない
    expect(html).toContain('<button accesskey="v">選んだ項目・数値を照合済みにする</button>');
    expect(html).not.toMatch(/accesskey="[^"]*"[^>]*>この版を承認する/);
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain('form="bulk-verify"');
    const fields = d.fields.filter((f) => !f.verified_by && f.value != null).slice(0, 3);
    const outcome = d.outcomes.find((o) => !o.verified_by && o.value != null)!;
    const r = await verifyMany(db, rev, [
      ...fields.map((f) => ({ kind: 'field' as const, evidenceId: id, fieldKey: f.field_key, expectedHash: f.row_hash })),
      { kind: 'outcome', outcomeId: outcome.outcome_id, expectedHash: outcome.row_hash },
      { kind: 'outcome', outcomeId: outcome.outcome_id, expectedHash: 'stale' }, // 画面を開いた後に変わったもの
    ], { locator: 'Abstract / Results' });
    expect(r.ok).toBe(fields.length + 1);
    expect(r.failed).toHaveLength(1);
    const after = (await evidenceDetail(db, id))!;
    for (const f of fields) expect(after.fields.find((x) => x.field_key === f.field_key)!.verified_by).toBe(rev);
    expect(after.outcomes.find((o) => o.outcome_id === outcome.outcome_id)!.verified_by).toBe(rev);
    // 記録済みの原文位置は、共通の位置で上書きしない（Codex 指摘）
    expect(after.outcomes.find((o) => o.outcome_id === outcome.outcome_id)!.locator?.section).toBe(outcome.locator?.section);
    expect(outcome.locator?.section).toBeTruthy();
    for (const f of fields.filter((x) => x.locator?.section)) expect(after.fields.find((x) => x.field_key === f.field_key)!.locator?.section).toBe(f.locator?.section);
  });
});

describe('the queue puts studies that are ready to approve first', () => {
  it('marks a study whose fields and numbers are all verified, with no blocking issue, as ready', () => {
    const row = (id: string, done: boolean) => ({ evidence_id: id, pmid: '1', title: id, outcomes: 2, outcomes_verified: done ? 2 : 1, fields: 3, fields_verified: 3, blocking: 0, advisory: 0, summary_status: 'in_review' });
    const html = renderQueue({ reviewerId: 'x', reviewerName: 'x', csrf: 'x' }, { evidence: [row('GME-000001', false), row('GME-000002', true)] as never, assets: [] });
    expect(html.indexOf('GME-000002')).toBeLessThan(html.indexOf('GME-000001'));
    expect(html.match(/承認できる/g)).toHaveLength(1);
    // 要約に重大な未確認事項が残っていれば「承認できる」にしない（Codex 指摘）
    const held = renderQueue({ reviewerId: 'x', reviewerName: 'x', csrf: 'x' }, { evidence: [{ ...row('GME-000002', true), summary_blocking: 1 }] as never, assets: [] });
    expect(held).not.toContain('承認できる');
  });

  it('counts blocking issues on the study summary in the queue', async () => {
    const summary = (await db.query(`SELECT asset_id, primary_evidence_id FROM editorial_assets WHERE asset_kind='evidence_summary' ORDER BY asset_id LIMIT 1`)).rows[0];
    await raiseIssue(db, { reviewerId: rev, assetId: summary.asset_id, evidenceId: summary.primary_evidence_id, severity: 'blocking', summary: '試験：要約の数値が根拠と一致しない' });
    const q = await reviewQueue(db);
    const withSummaryBlocking = await db.query(`SELECT a.primary_evidence_id AS id, count(*)::int AS n FROM review_issues x JOIN editorial_assets a ON a.asset_id=x.asset_id
      WHERE a.asset_kind='evidence_summary' AND x.status='open' AND x.severity='blocking' GROUP BY 1`);
    expect(withSummaryBlocking.rows.length).toBeGreaterThan(0); // 試験データに要約の重大な事項がある（空振りにしない）
    for (const r of withSummaryBlocking.rows) expect(q.evidence.find((e) => e.evidence_id === r.id)?.summary_blocking).toBe(r.n);
  });
});


describe('submit and approve in one step (one reviewer)', () => {
  it('approves a draft version from the screen after submitting it (auto checks run first)', async () => {
    const { CHECKLIST } = await import('../../pipeline/review/actions.ts');
    const { createVersion } = await import('../../pipeline/editorial.ts');
    const { withTx } = await import('../../pipeline/db.ts');
    await db.query(`INSERT INTO editorial_assets (asset_id, asset_kind, audience, slug) VALUES ('one-step-article','article','public','one-step-article')`);
    await withTx(db, (tx) => createVersion(tx, { assetId: 'one-step-article', title: '試験の記事', body: [{ heading: '', blocks: [{ type: 'paragraphs', text: ['数値を含まない試験の本文'] }] }], evidence: [], createdByKind: 'human' }));
    const s = await startReviewServer({ db, reviewerId: rev, passphrase: TEST_PASSPHRASE, port: 0 });
    const u = new URL(s.url);
    try {
      const page = await (await fetch(new URL('/asset/one-step-article', s.url), { headers: { host: u.host } })).text();
      expect(page).toContain('この版を承認する');
      const body = new URLSearchParams({ csrf: s.csrf, op: 'approve', asset_id: 'one-step-article', version_no: '1', back: '/asset/one-step-article' });
      for (const [k] of CHECKLIST) body.append(k, '1');
      const res = await fetch(new URL('/action', s.url), { method: 'POST', redirect: 'manual', headers: { host: u.host, 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString() });
      expect(decodeURIComponent(res.headers.get('location') ?? '')).toContain('承認しました');
      expect((await db.query(`SELECT editorial_status FROM editorial_assets WHERE asset_id='one-step-article'`)).rows[0].editorial_status).toBe('approved');
    } finally {
      await new Promise((r) => s.server.close(r));
    }
  });
});

describe('moving to the next study', () => {
  it('the study page links to the next study in queue order', async () => {
    const q = (await reviewQueue(db)).evidence;
    const { queueOrder } = await import('../../pipeline/review/render.ts');
    const order = queueOrder(q).map((e) => e.evidence_id);
    const s = await startReviewServer({ db, reviewerId: rev, passphrase: TEST_PASSPHRASE, port: 0 });
    const u = new URL(s.url);
    try {
      const html = await (await fetch(new URL(`/evidence/${order[0]}`, s.url), { headers: { host: u.host } })).text();
      expect(html).toContain(`href="/evidence/${order[1]}">次の研究へ`);
    } finally {
      await new Promise((r) => s.server.close(r));
    }
  });
});
