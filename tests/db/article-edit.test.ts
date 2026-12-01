/**
 * 作業台での記事の構造の編集（段落・節の追加・削除・並べ替え、見出し・題・リード）。1回の操作で人の新しい版を1つ作る。
 */
import { request } from 'node:http';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../pipeline/db.ts';
import { importWorkClinical } from '../../pipeline/import/work-clinical.ts';
import { importWorkReview } from '../../pipeline/import/work-review.ts';
import { applyArticleEdit, editArticle, ReviewConflict } from '../../pipeline/review/actions.ts';
import { setPassphrase } from '../../pipeline/auth.ts';
import { startReviewServer } from '../../scripts/review-server.ts';
import { addHumanReviewer, freshDb, TEST_PASSPHRASE } from './helpers.ts';

const base = { title: '題', dek: 'リード', sections: [
  { heading: 'A', blocks: [{ type: 'paragraphs' as const, text: ['a1', 'a2'] }] },
  { heading: 'B', blocks: [{ type: 'paragraphs' as const, text: ['b1'] }] },
] };

describe('applyArticleEdit (pure)', () => {
  it('inserts, moves and deletes paragraphs; removes an emptied block but keeps the section', () => {
    expect(applyArticleEdit(base, { kind: 'insert_paragraph', s: 0, b: 0, after: 0, text: ' new ' }).sections[0]!.blocks[0]).toEqual({ type: 'paragraphs', text: ['a1', 'new', 'a2'] });
    expect(applyArticleEdit(base, { kind: 'insert_paragraph', s: 0, b: 0, after: -1, text: 'first' }).sections[0]!.blocks[0]).toEqual({ type: 'paragraphs', text: ['first', 'a1', 'a2'] });
    expect(applyArticleEdit(base, { kind: 'move_paragraph', s: 0, b: 0, p: 1, dir: 'up' }).sections[0]!.blocks[0]).toEqual({ type: 'paragraphs', text: ['a2', 'a1'] });
    expect(() => applyArticleEdit(base, { kind: 'move_paragraph', s: 0, b: 0, p: 0, dir: 'up' })).toThrow(/動かせません/);
    const del = applyArticleEdit(base, { kind: 'delete_paragraph', s: 1, b: 0, p: 0 });
    expect(del.sections[1]).toEqual({ heading: 'B', blocks: [] });
    expect(() => applyArticleEdit(base, { kind: 'insert_paragraph', s: 0, b: 0, after: 0, text: '  ' })).toThrow(/空/);
    expect(base.sections[0]!.blocks[0]!.type === 'paragraphs' && base.sections[0]!.blocks[0]!.text).toEqual(['a1', 'a2']); // 元は変えない
  });
  it('edits headings, adds, moves and deletes sections, and edits title/dek; refuses deleting the last section', () => {
    expect(applyArticleEdit(base, { kind: 'edit_heading', s: 1, heading: ' B2 ' }).sections[1]!.heading).toBe('B2');
    const added = applyArticleEdit(base, { kind: 'insert_section', after: 0, heading: 'N', text: 'n1' });
    expect(added.sections.map((x) => x.heading)).toEqual(['A', 'N', 'B']);
    expect(applyArticleEdit(base, { kind: 'move_section', s: 1, dir: 'up' }).sections.map((x) => x.heading)).toEqual(['B', 'A']);
    expect(applyArticleEdit(base, { kind: 'delete_section', s: 0 }).sections.map((x) => x.heading)).toEqual(['B']);
    expect(() => applyArticleEdit({ ...base, sections: [base.sections[0]!] }, { kind: 'delete_section', s: 0 })).toThrow(/最後の節/);
    expect(applyArticleEdit(base, { kind: 'edit_title', title: ' 新題 ', dek: ' ' })).toMatchObject({ title: '新題', dek: null });
  });
});

describe('editArticle in the canonical DB and the workbench', () => {
  let db: Db;
  let rev: string;
  let asset: string;
  let server: Server;
  let port: string;
  let csrf: string;
  beforeAll(async () => {
    db = await freshDb();
    await importWorkClinical(db);
    await importWorkReview(db);
    rev = await addHumanReviewer(db);
    asset = (await db.query(`SELECT asset_id FROM editorial_assets WHERE asset_kind='article' ORDER BY asset_id LIMIT 1`)).rows[0].asset_id;
    await setPassphrase(db, rev, TEST_PASSPHRASE);
    const s = await startReviewServer({ db, reviewerId: rev, passphrase: TEST_PASSPHRASE, port: 0 });
    server = s.server; port = new URL(s.url).port; csrf = s.csrf;
  }, 120_000);
  afterAll(async () => {
    await new Promise<void>((r) => server?.close(() => r()));
    await db?.end();
  });
  const cur = async () => (await db.query(`SELECT v.version_no, v.created_by_kind, v.body, a.editorial_status, (SELECT count(*) FROM asset_version_evidence e WHERE e.version_id=v.version_id)::int AS ev
    FROM editorial_assets a JOIN asset_versions v ON v.version_id=a.current_version_id WHERE a.asset_id=$1`, [asset])).rows[0];

  it('creates one human version per edit, keeps the evidence links, and refuses a stale version', async () => {
    const before = await cur();
    const v = await editArticle(db, { reviewerId: rev, assetId: asset, expectedVersionNo: Number(before.version_no), edit: { kind: 'insert_paragraph', s: 0, b: 0, after: -1, text: '試験で追加した段落。' } });
    const after = await cur();
    expect(v?.versionNo).toBe(Number(before.version_no) + 1);
    expect(after.created_by_kind).toBe('human');
    expect(after.ev).toBe(before.ev);
    expect(JSON.stringify(after.body.sections[0].blocks[0])).toContain('試験で追加した段落。');
    await expect(editArticle(db, { reviewerId: rev, assetId: asset, expectedVersionNo: Number(before.version_no), edit: { kind: 'delete_paragraph', s: 0, b: 0, p: 0 } })).rejects.toBeInstanceOf(ReviewConflict);
  });

  it('offers the structure controls on the article screen, requires a reason to delete, and saves edits from the form', async () => {
    const get = await new Promise<string>((resolve, reject) => {
      request({ host: '127.0.0.1', port, path: `/asset/${asset}`, headers: { host: `127.0.0.1:${port}` } }, (res) => { let o = ''; res.on('data', (c) => (o += c)); res.on('end', () => resolve(o)); }).on('error', reject).end();
    });
    expect(get).toContain('記事の構成を編集する');
    expect(get).toContain('value="move_paragraph"');
    const post = (body: Record<string, string>) => new Promise<string>((resolve, reject) => {
      const data = new URLSearchParams({ csrf, op: 'article_edit', asset_id: asset, back: `/asset/${asset}`, ...body }).toString();
      const req = request({ host: '127.0.0.1', port, path: '/action', method: 'POST', headers: { host: `127.0.0.1:${port}`, 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(data) } }, (res) => { res.resume(); res.on('end', () => resolve(decodeURIComponent(res.headers.location ?? ''))); });
      req.on('error', reject); req.write(data); req.end();
    });
    const vno = String((await cur()).version_no);
    expect(await post({ kind: 'delete_paragraph', version_no: vno, s: '0', b: '0', p: '0', note: '' })).toMatch(/err=.*理由/);
    expect(await post({ kind: 'delete_paragraph', version_no: vno, s: '0', b: '0', p: '0', note: '試験で追加した段落を戻す', opened: String(Date.now() - 30_000) })).toMatch(/ok=第\d+版として保存/);
    expect(JSON.stringify((await cur()).body.sections[0].blocks[0])).not.toContain('試験で追加した段落。');
    // 所要時間の実測（O02）：成功した送信だけを1行記録する（理由がなく失敗した送信は記録しない）
    const t = (await db.query(`SELECT op, asset_id, items, elapsed_ms FROM review_timings WHERE reviewer_id=$1 ORDER BY timing_id`, [rev])).rows;
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ op: 'article_edit', asset_id: asset, items: 1 });
    expect(t[0].elapsed_ms).toBeGreaterThanOrEqual(30_000);
    const page = await new Promise<string>((resolve, reject) => {
      request({ host: '127.0.0.1', port, path: '/metrics', headers: { host: `127.0.0.1:${port}` } }, (res) => { let o = ''; res.on('data', (c) => (o += c)); res.on('end', () => resolve(o)); }).on('error', reject).end();
    });
    expect(page).toContain('監修の所要時間');
    expect(page).toContain('記事：構成の編集');
  });

  it('divides batch timings by the items actually completed, not by the items selected', async () => {
    const { recordTiming } = await import('../../pipeline/review/metrics.ts');
    const form = new URLSearchParams([['opened', String(Date.now() - 10_000)], ['card', 'A:1'], ['card', 'B:2'], ['card', 'C:3']]);
    expect(await recordTiming(db, { reviewerId: rev, op: 'cards_approve', form, done: 1 })).toBe(true);
    expect(await recordTiming(db, { reviewerId: rev, op: 'cards_approve', form, done: 0 })).toBe(false);
    expect(await recordTiming(db, { reviewerId: rev, op: 'cards_approve', form })).toBe(true);
    const rows = (await db.query(`SELECT items FROM review_timings WHERE op='cards_approve' ORDER BY timing_id`)).rows.map((r) => r.items);
    expect(rows).toEqual([1, 3]);
  });
});
