import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../pipeline/db.ts';
import { withTx } from '../../pipeline/db.ts';
import { createVersion, publish, recordReview, submitForReview } from '../../pipeline/editorial.ts';
import { importReferenceBundle } from '../../pipeline/import/reference.ts';
import { importPerspectiveBundle, signPerspective } from '../../pipeline/import/perspective.ts';
import { loadModel, selectForChannel } from '../../pipeline/snapshot.ts';
import { verifyPublicSnapshot } from '../../pipeline/published-snapshot.ts';
import { referenceFixture } from '../unit/reference-fixture.ts';
import { perspectiveContent, perspectiveFixture } from '../unit/perspective-fixture.ts';
import { addHumanReviewer, freshDb } from './helpers.ts';
import type { PerspectiveContent } from '../../pipeline/perspective/content.ts';

const ASSET = 'perspective-specimen-review';

async function blockers(db: Db, asset = ASSET): Promise<string[]> {
  const r = await db.query(`SELECT kind FROM perspective_blockers($1, (SELECT current_version_id FROM editorial_assets WHERE asset_id=$1))`, [asset]);
  return r.rows.map((x) => x.kind as string).sort();
}
async function humanVersion(db: Db, content: PerspectiveContent, kind: 'human' | 'ai' = 'human'): Promise<void> {
  await withTx(db, (tx) => createVersion(tx, { assetId: ASSET, title: '模式の論説：表示と規則の確認', dek: '模式', body: [], extra: { perspective: content, source_keys: ['specimen-source'] }, evidence: [], createdByKind: kind }));
}
async function approve(db: Db, rev: string) {
  const st = (await db.query(`SELECT editorial_status FROM editorial_assets WHERE asset_id=$1`, [ASSET])).rows[0].editorial_status;
  if (st !== 'in_review') await submitForReview(db, ASSET, rev);
  return recordReview(db, { assetId: ASSET, reviewerId: rev, action: 'approve', checklist: { source_checked: true } });
}

describe('perspectives (ADR-0013)', () => {
  let db: Db;
  let rev: string;
  beforeAll(async () => {
    db = await freshDb({ seed: false });
    rev = await addHumanReviewer(db);
    await db.query(`INSERT INTO reviewers (reviewer_id, display_name) VALUES ('author-1', '模式の執筆者'), ('outsider', '執筆者ではない人')`);
    await importReferenceBundle(db, referenceFixture(), 'test'); // 原典 specimen-source を登録
  });
  afterAll(async () => { await db.end(); });

  it('rejects drafts that claim named authors, approvals or opinions without authors', async () => {
    await expect(importPerspectiveBundle(db, perspectiveFixture(perspectiveContent({ byline: { kind: 'named_authors', authors: [{ reviewer_id: 'author-1', role: 'author' }] } })))).rejects.toThrow(/editorial board/);
    const withOpinion = perspectiveContent();
    withOpinion.sections[0]!.statements.push({ id: 'pv-op', kind: 'expert_opinion', text: '模式', citations: [] });
    await expect(importPerspectiveBundle(db, perspectiveFixture(withOpinion))).rejects.toThrow(/expert_opinion requires named authors/);
    const noCite = perspectiveContent();
    noCite.sections[0]!.statements[0]!.citations = [];
    await expect(importPerspectiveBundle(db, perspectiveFixture(noCite))).rejects.toThrow(/needs a citation/);
    const approved = { ...perspectiveFixture(), perspectives: [{ ...perspectiveFixture().perspectives[0]!, human_approved: true }] };
    await expect(importPerspectiveBundle(db, approved)).rejects.toThrow(/approval/);
  });

  it('imports an editorial-board AI draft; approval waits for the source rights decision', async () => {
    const r = await importPerspectiveBundle(db, perspectiveFixture(), 'test');
    expect(r).toMatchObject({ perspectives: 1, versions: 1 });
    expect((await importPerspectiveBundle(db, perspectiveFixture(), 'test')).versions).toBe(0);
    expect(await blockers(db)).toEqual(['rights_pending']);
    await expect(approve(db, rev)).rejects.toThrow(/cannot approve perspective/);
  });

  it('publishes an editorial-board perspective after the rights decision, without personal names', async () => {
    await db.query(`UPDATE reference_sources SET rights_decision='approved_for_summary', rights_decided_by=$1, rights_decided_at=now(), rights_decision_note='模式' WHERE source_key='specimen-source'`, [rev]);
    expect(await blockers(db)).toEqual([]);
    await approve(db, rev);
    await publish(db, ASSET, rev);
    const pub = selectForChannel(await loadModel(db), 'public');
    expect(pub.perspectives.map((p) => p.asset_id)).toEqual([ASSET]);
    expect(pub.perspectives[0]!.credits).toEqual([]); // 監修者は公開表示に同意していない
    expect(pub.perspectives[0]!.revisions).toHaveLength(1);
    expect(pub.concept_sources.map((s) => s.source_key)).toContain('specimen-source');
    expect(verifyPublicSnapshot(pub)).toEqual([]);
  });

  it('blocks an expert opinion in an editorial-board version even if inserted directly', async () => {
    const c = perspectiveContent();
    c.sections[0]!.statements.push({ id: 'pv-op', kind: 'expert_opinion', text: '模式', citations: [] });
    await humanVersion(db, c);
    expect(await blockers(db)).toContain('opinion_without_author');
  });

  it('never lets an AI version be published under named authors', async () => {
    await humanVersion(db, perspectiveContent({ byline: { kind: 'named_authors', authors: [{ reviewer_id: 'author-1', role: 'author' }] } }), 'ai');
    expect(await blockers(db)).toEqual(expect.arrayContaining(['ai_version_named', 'author_credit_not_allowed', 'author_not_signed']));
  });

  it('requires public-credit consent and the author\'s own sign-off on the exact version', async () => {
    const named = perspectiveContent({ format: 'expert_opinion', byline: { kind: 'named_authors', authors: [{ reviewer_id: 'author-1', role: 'author' }] } });
    named.sections[0]!.statements.push({ id: 'pv-op', kind: 'expert_opinion', text: '模式文：署名した執筆者の意見を表す文です。', citations: [] });
    await humanVersion(db, named);
    expect(await blockers(db)).toEqual(['author_credit_not_allowed', 'author_not_signed']);
    await expect(signPerspective(db, ASSET, 'author-1', '本人が執筆し同意する')).rejects.toThrow(/credited publicly/);
    await expect(signPerspective(db, ASSET, 'outsider', '同意する')).rejects.toThrow(/not an author/);
    await expect(signPerspective(db, ASSET, 'ai-bot', '同意する')).rejects.toThrow(/active human reviewer/);
    await db.query(`UPDATE reviewers SET public_credit_allowed = true WHERE reviewer_id = 'author-1'`);
    await signPerspective(db, ASSET, 'author-1', '本人が執筆し、この版を自分の意見として公開することに同意する');
    await expect(db.query(`UPDATE perspective_signoffs SET statement='x'`)).rejects.toThrow(/append-only/);
    expect(await blockers(db)).toEqual([]);
    await approve(db, rev);
    await publish(db, ASSET, rev);
    const pub = selectForChannel(await loadModel(db), 'public');
    const p = pub.perspectives.find((x) => x.asset_id === ASSET)!;
    expect(p.credits).toEqual([{ role: 'author', display_name: '模式の執筆者' }]);
    expect(p.revisions).toHaveLength(2);
    expect(verifyPublicSnapshot(pub)).toEqual([]);
  });

  it('a new version needs a new sign-off; the published version stays until then', async () => {
    const named = perspectiveContent({ format: 'expert_opinion', byline: { kind: 'named_authors', authors: [{ reviewer_id: 'author-1', role: 'author' }] }, coi_statement: '模式：改訂した申告' });
    await humanVersion(db, named);
    expect(await blockers(db)).toEqual(['author_not_signed']);
    const pub = selectForChannel(await loadModel(db), 'public');
    expect(pub.perspectives.find((x) => x.asset_id === ASSET)?.version_no).toBe(4); // 公開中の第4版のまま
  });

  it('withdrawing the author\'s consent holds the perspective (removed from the public snapshot)', async () => {
    await db.query(`UPDATE reviewers SET public_credit_allowed = false WHERE reviewer_id = 'author-1'`);
    const a = (await db.query(`SELECT editorial_status, hold_reason FROM editorial_assets WHERE asset_id=$1`, [ASSET])).rows[0];
    expect(a.editorial_status).toBe('needs_recheck');
    expect(a.hold_reason).toMatch(/author-1/);
    const pub = selectForChannel(await loadModel(db), 'public');
    expect(pub.perspectives.find((x) => x.asset_id === ASSET)).toBeUndefined();
  });
});
