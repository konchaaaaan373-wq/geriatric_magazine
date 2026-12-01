/**
 * 記事の下書きの準備（article:prepare）と取込（import:articles）。人が承認した要約と照合済みの数値だけを入力にし、
 * 出力はリポジトリの外か private-reference/ だけ。取り込んだ記事は AI の版として監修の待ち行列に並ぶ。
 */
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../pipeline/db.ts';
import { importWorkClinical } from '../../pipeline/import/work-clinical.ts';
import { recordReview, submitForReview } from '../../pipeline/editorial.ts';
import { prepareArticleInput, writeArticleInput } from '../../pipeline/article-prepare.ts';
import { importArticleFolder } from '../../pipeline/import/articles.ts';
import { addHumanReviewer, freshDb } from './helpers.ts';

let db: Db;
let approved: { asset_id: string; evidence_id: string; topic_id: string };
let other: string;
const dir = mkdtempSync(join(tmpdir(), 'gm-article-'));

beforeAll(async () => {
  db = await freshDb();
  await importWorkClinical(db); // 記事（と自己検証の指摘）は取り込まない：どの研究もまだ記事に使っていない状態
  const rev = await addHumanReviewer(db);
  // 記事にまだ使っていない研究の要約を1件、人が照合して承認した状態にする
  const a = (await db.query(`
    SELECT a.asset_id, a.primary_evidence_id AS evidence_id, t.topic_id FROM editorial_assets a JOIN record_topics t ON t.evidence_id=a.primary_evidence_id
     WHERE a.asset_kind='evidence_summary' AND a.primary_evidence_id NOT IN (
       SELECT e.evidence_id FROM asset_version_evidence e JOIN asset_versions v USING (version_id) JOIN editorial_assets x ON x.asset_id=v.asset_id WHERE x.asset_kind='article')
     ORDER BY a.asset_id LIMIT 1`)).rows[0];
  expect(a).toBeDefined();
  approved = a;
  await db.query(`UPDATE outcomes SET verified_by=$1, verified_at=now(), data_status='reported', locator=COALESCE(locator,'{}'::jsonb) || '{"section":"Results"}' WHERE evidence_id=$2 AND value IS NOT NULL`, [rev, a.evidence_id]);
  await db.query(`UPDATE study_fields SET verified_by=$1, verified_at=now(), data_status='reported', locator=COALESCE(locator,'{}'::jsonb) || '{"section":"Methods"}' WHERE evidence_id=$2 AND field_key='study_design'`, [rev, a.evidence_id]);
  await submitForReview(db, a.asset_id, 'editor');
  await recordReview(db, { assetId: a.asset_id, reviewerId: rev, action: 'approve', checklist: { source_checked: true } });
  other = (await db.query(`SELECT primary_evidence_id FROM editorial_assets WHERE asset_kind='evidence_summary' AND editorial_status NOT IN ('approved','published') AND primary_evidence_id<>$1 ORDER BY asset_id LIMIT 1`, [a.evidence_id])).rows[0].primary_evidence_id;
}, 120_000);
afterAll(async () => { await db?.end(); rmSync(dir, { recursive: true, force: true }); });

describe('article:prepare', () => {
  it('collects only human-approved summaries and verified numbers, choosing unused studies when no ID is given', async () => {
    const input = await prepareArticleInput(db, { topic: approved.topic_id, now: new Date('2026-12-01T00:00:00Z') });
    expect(input.evidence.map((e) => e.evidence_id)).toEqual([approved.evidence_id]);
    const e = input.evidence[0]!;
    expect(e.summary.status).toBe('approved');
    expect(e.outcomes.length).toBeGreaterThan(0);
    const verified = Number((await db.query(`SELECT count(*) FROM outcomes WHERE evidence_id=$1 AND verified_by IS NOT NULL AND data_status='reported'`, [approved.evidence_id])).rows[0].count);
    expect(e.outcomes).toHaveLength(verified);
    expect(JSON.stringify(input)).not.toContain('rev-test'); // 監修者の ID は入力に入れない
  });

  it('refuses studies whose summary is not approved, unknown topics, and output folders inside the repository', async () => {
    await expect(prepareArticleInput(db, { topic: approved.topic_id, evidenceIds: [other] })).rejects.toThrow(/承認を経ていません/);
    await expect(prepareArticleInput(db, { topic: 'no-such-topic' })).rejects.toThrow(/不明なテーマ/);
    const input = await prepareArticleInput(db, { topic: approved.topic_id });
    await expect(writeArticleInput(input, 'data/drafts', process.cwd())).rejects.toThrow(/リポジトリの外か private-reference/);
  });

  it('writes the private folder that import:articles reads, and the imported article waits for review as an AI version', async () => {
    const input = await prepareArticleInput(db, { topic: approved.topic_id, now: new Date('2026-12-01T00:00:00Z') });
    const w = await writeArticleInput(input, dir);
    expect(w.files).toEqual(['input.json', 'article-manifest.json', 'quality-review.json']);
    const manifest = JSON.parse(readFileSync(join(dir, 'article-manifest.json'), 'utf8'));
    expect(manifest[0].evidence_ids).toEqual([`ev-${input.evidence[0]!.pmid}`]);
    expect(manifest[0].asset_id).toMatch(new RegExp(`^clinician-${approved.topic_id}-draft-20261201-[0-9a-f]{8}$`));
    // 研究の組が違えば ID も違う（同じ日・同じテーマの2本目が1本目を上書きしない）
    const other2 = await writeArticleInput({ ...input, evidence: [{ ...input.evidence[0]!, evidence_id: 'GME-999999' }] }, join(dir, 'second'));
    expect(JSON.parse(readFileSync(join(other2.dir, 'article-manifest.json'), 'utf8'))[0].asset_id).not.toBe(manifest[0].asset_id);
    expect(input.evidence[0]!.outcomes[0]).toHaveProperty('ci_sided');
    // 下書き（AI が書く想定）を置いて取り込む
    writeFileSync(join(dir, manifest[0].path), `# 試験の記事\n\n試験の段落。[1]\n\n## 出典\n\n1. 試験. [PubMed](https://pubmed.ncbi.nlm.nih.gov/${input.evidence[0]!.pmid}/)\n`);
    const r = await importArticleFolder(db, dir, 'test');
    expect(r.articles).toBe(1);
    const a = (await db.query(`SELECT a.asset_kind, a.editorial_status, v.created_by_kind FROM editorial_assets a JOIN asset_versions v ON v.version_id=a.current_version_id WHERE a.asset_id=$1`, [manifest[0].asset_id])).rows[0];
    expect(a).toMatchObject({ asset_kind: 'article', created_by_kind: 'ai' });
    expect(a.editorial_status).not.toBe('approved');
  });
});
