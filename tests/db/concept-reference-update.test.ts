/**
 * 既存の基本概念を更新する受け渡し（L1-001 と同じ形：共有原典の確認範囲の修正・段落の追加・年表は不変）を、
 * 取り込む前の読み取り専用の確認（--check）と既存の取込で扱う。模式データだけを使う（医学的な内容ではない）。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../pipeline/db.ts';
import { publish } from '../../pipeline/editorial.ts';
import { checkReferenceBundle, importReferenceBundle } from '../../pipeline/import/reference.ts';
import { approveConcept, checkConceptItem, conceptDetail, decideSourceRights, reviseConceptText, submitConcept } from '../../pipeline/concept/review.ts';
import type { ReferenceBundle, ReferenceParagraph } from '../../pipeline/reference/types.ts';
import { loadModel, selectForChannel } from '../../pipeline/snapshot.ts';
import { verifyPublicSnapshot } from '../../pipeline/published-snapshot.ts';
import { addHumanReviewer, freshDb } from './helpers.ts';

const A = 'concept-specimen-update-a';
const B = 'concept-specimen-update-b';
const ALL = { items_checked: true, editions_checked: true, rights_checked: true, wording_checked: true };
const cite = (source_id: string): ReferenceParagraph['citations'] => [{ source_id, locator: '模式位置' }];
const para = (id: string, source: string): ReferenceParagraph => ({ id, text: `模式の段落 ${id}（医学的な内容ではありません）`, citations: cite(source) });

/** 版1：共有原典を2ページが引用する。値・本文はすべて模式 */
function bundleV1(): ReferenceBundle {
  const page = (id: string, paragraphs: ReferenceParagraph[], timeline: number) => ({
    id, title: `模式ページ ${id}`, dek: '表示と取込の試験用。実在の定義ではありません。', taxonomy: 'concept' as const,
    definition: para(`${id}-definition`, 'specimen-shared'),
    sections: paragraphs.length ? [{ id: `${id}-section`, heading: '模式の節', paragraphs }] : [],
    timeline: Array.from({ length: timeline }, (_, n) => ({ year: `模式${n + 1}`, text: `模式の年表 ${n + 1}`, citations: cite('specimen-shared') })),
    criteria: [], review_questions: ['模式の問い'], related: [],
  });
  return {
    schema_version: 'work-reference/1', visibility: 'private_review', not_human_medical_approval: true, checked_on: '2026-11-30',
    created_by: { kind: 'ai', provider: 'test', model: 'synthetic' },
    sources: [
      { id: 'specimen-shared', title: '模式の共有原典（実在しません）', url: 'https://example.org/specimen-shared', kind: 'official', edition: '模式版', checked_on: '2026-11-30', scope: 'official_document', rights: { status: 'link_only', basis_url: 'https://example.org/specimen-shared', note: '模式' } },
      { id: 'specimen-abstract', title: '模式の抄録原典（実在しません）', url: 'https://example.org/specimen-abstract', kind: 'original', edition: '模式版', checked_on: '2026-11-30', scope: 'abstract', rights: { status: 'pending', basis_url: 'https://example.org/specimen-abstract', note: '模式' } },
    ],
    pages: [page('specimen-update-a', [para('specimen-update-a-p1', 'specimen-abstract')], 2), page('specimen-update-b', [], 0)],
  };
}

/** 版2：ページ A だけの更新。共有原典の確認範囲を狭め（同一性の変更）、段落1件を変え、2件を足す。年表は不変 */
function bundleV2(): ReferenceBundle {
  const b = bundleV1();
  b.checked_on = '2026-12-05';
  b.pages = b.pages.filter((p) => p.id === 'specimen-update-a');
  const shared = b.sources.find((s) => s.id === 'specimen-shared')!;
  shared.scope = 'official_summary';
  shared.rights = { ...shared.rights, note: '模式（範囲を修正）' };
  b.sources.find((s) => s.id === 'specimen-abstract')!.checked_on = '2026-12-05';
  const p = b.pages[0]!;
  p.sections[0]!.paragraphs[0]!.text = '模式の段落（書き換え）';
  p.sections[0]!.paragraphs.push(para('specimen-update-a-p2', 'specimen-abstract'), para('specimen-update-a-p3', 'specimen-shared'));
  return b;
}

async function verifyAll(db: Db, rev: string, assetId: string) {
  const d = (await conceptDetail(db, assetId))!;
  for (const i of d.items) if (!i.verified) await checkConceptItem(db, { reviewerId: rev, assetId, expectedVersionNo: d.header.version_no, itemId: i.id, action: 'verify', locator: '模式位置' });
}

async function fingerprint(db: Db) {
  return (await db.query(`SELECT (SELECT count(*) FROM audit_events) a, (SELECT count(*) FROM asset_versions) v, (SELECT count(*) FROM ai_runs) r,
    (SELECT count(*) FROM review_issues) i, (SELECT max(updated_at) FROM reference_sources) u,
    (SELECT string_agg(asset_id || ':' || editorial_status, ',' ORDER BY asset_id) FROM editorial_assets) s,
    (SELECT string_agg(source_key || ':' || rights_decision || ':' || scope, ',' ORDER BY source_key) FROM reference_sources) d`)).rows[0];
}

describe('updating an existing concept from a private bundle (L1-001 shape)', () => {
  let db: Db;
  let rev: string;
  beforeAll(async () => {
    db = await freshDb({ seed: false });
    rev = await addHumanReviewer(db);
    await importReferenceBundle(db, bundleV1(), 'test');
    for (const k of ['specimen-shared', 'specimen-abstract']) await decideSourceRights(db, { reviewerId: rev, sourceKey: k, decision: 'approved_for_summary', note: '模式の判断' });
    await verifyAll(db, rev, A);
    await verifyAll(db, rev, B);
    await submitConcept(db, { actorId: rev, assetId: B });
    await approveConcept(db, { reviewerId: rev, assetId: B, expectedVersionNo: 1, checklist: ALL });
    await publish(db, B, rev);
  });
  afterAll(async () => { await db.end(); });

  it('--check writes nothing and predicts the effect of the shared source on another, published page', async () => {
    const before = await fingerprint(db);
    const r = await checkReferenceBundle(db, bundleV2());
    expect(await fingerprint(db)).toEqual(before);
    expect(r.read_only).toBe(true);
    expect(r.errors).toEqual([]);
    const shared = r.sources.find((s) => s.source_key === 'specimen-shared')!;
    expect(shared).toMatchObject({ status: 'update', identity_change: true, rights_decision: 'approved_for_summary', rights_reset: true, cited_by: [A, B], holds: [A, B] });
    expect(shared.changed).toEqual(['scope', 'rights_note']);
    expect(shared.expiring_checks).toEqual({ [A]: 3, [B]: 1 }); // A：定義と年表2件（段落は別の原典）
    // 確認日だけの変更は同一性の変更ではない（照合・利用判断はそのまま）
    expect(r.sources.find((s) => s.source_key === 'specimen-abstract')).toMatchObject({ status: 'update', changed: ['checked_on'], identity_change: false, rights_reset: false, holds: [] });
    expect(r.pages).toEqual([{
      asset_id: A, current: { version_no: 1, created_by_kind: 'ai', editorial_status: 'draft' }, action: 'new_version',
      diff_vs_current: { added: ['specimen-update-a-p2', 'specimen-update-a-p3'], removed: [], changed: ['specimen-update-a-p1'] },
    }]);
    expect(r.input_source_kinds).toEqual(['metadata', 'abstract']);
  });

  it('the import then does what --check said; unchanged old items stay unverified; nothing unapproved goes public', async () => {
    const r = await importReferenceBundle(db, bundleV2(), 'test');
    expect(r).toMatchObject({ sources: 2, sourcesUpdated: 2, concepts: 1, versions: 1, skippedHuman: [] });
    const a = (await conceptDetail(db, A))!;
    expect(a.header).toMatchObject({ version_no: 2, created_by_kind: 'ai' });
    expect(a.versions[0]!.diff).toEqual({ added: ['specimen-update-a-p2', 'specimen-update-a-p3'], removed: [], changed: ['specimen-update-a-p1'] });
    // 年表は内容も順序も変わらないが、AI の新しい版では照合を引き継がない（旧稿も未承認のまま扱う）
    expect(a.items.map((i) => i.id)).toEqual(['specimen-update-a-definition', 'specimen-update-a-p1', 'specimen-update-a-p2', 'specimen-update-a-p3', 'specimen-update-a-timeline-1', 'specimen-update-a-timeline-2']);
    expect(a.items.filter((i) => i.verified)).toEqual([]);
    expect(a.sources.find((s) => s.source_key === 'specimen-shared')!.rights_decision).toBe('pending');
    const b = (await conceptDetail(db, B))!;
    expect(b.header).toMatchObject({ version_no: 1, editorial_status: 'needs_recheck' });
    expect(b.items.every((i) => !i.verified)).toBe(true);
    const pub = selectForChannel(await loadModel(db), 'public');
    expect(pub.concepts).toEqual([]);
    expect(verifyPublicSnapshot(pub)).toEqual([]);
    // 版1は公式文書（本文）を、版2は公式の解説と抄録だけを使った。以前の固定値 ['metadata','abstract'] では版1を誤って記録していた
    const runs = (await db.query(`SELECT input_source_kinds FROM ai_runs ORDER BY ai_run_id`)).rows.map((x) => x.input_source_kinds);
    expect(runs).toEqual([['metadata', 'abstract', 'fulltext'], ['metadata', 'abstract']]);
  });

  it('re-importing the same file adds no version and changes no source; --check then reports nothing to do', async () => {
    const before = await fingerprint(db);
    expect(await importReferenceBundle(db, bundleV2(), 'test')).toMatchObject({ sourcesUpdated: 0, versions: 0, issues: 0 });
    expect((await fingerprint(db)).v).toEqual(before.v);
    const r = await checkReferenceBundle(db, bundleV2());
    expect(r.sources.map((s) => s.status)).toEqual(['unchanged', 'unchanged']);
    expect(r.pages[0]).toMatchObject({ action: 'unchanged', diff_vs_current: { added: [], removed: [], changed: [] } });
  });

  it('keeps a human-edited version, and --check shows the candidate against it before the shared source is touched', async () => {
    const d = (await conceptDetail(db, A))!;
    await reviseConceptText(db, { reviewerId: rev, assetId: A, expectedVersionNo: d.header.version_no, itemId: 'specimen-update-a-p1', text: '模式の段落（人の編集）', locator: '模式位置' });
    const human = (await conceptDetail(db, A))!;
    expect(human.header).toMatchObject({ version_no: 3, created_by_kind: 'human' });
    const v3 = bundleV2();
    v3.sources.find((s) => s.id === 'specimen-shared')!.edition = '模式版 第2版';
    const r = await checkReferenceBundle(db, v3);
    expect(r.pages[0]).toMatchObject({ action: 'skip_human', current: { version_no: 3, created_by_kind: 'human' }, diff_vs_current: { changed: ['specimen-update-a-p1'] } });
    expect(r.sources.find((s) => s.source_key === 'specimen-shared')).toMatchObject({ identity_change: true, holds: [A, B] });
    const imported = await importReferenceBundle(db, v3, 'test');
    expect(imported.skippedHuman).toEqual([A]);
    const after = (await conceptDetail(db, A))!;
    expect(after.header).toMatchObject({ version_no: 3, created_by_kind: 'human', content_hash: human.header.content_hash, editorial_status: 'needs_recheck' });
  });

  it('reports a page whose generated timeline id collides, and still reports the sources', async () => {
    const b = bundleV2();
    b.pages[0]!.sections[0]!.paragraphs.push(para('specimen-update-a-timeline-1', 'specimen-abstract'));
    const r = await checkReferenceBundle(db, b);
    expect(r.errors).toEqual([expect.stringMatching(/item ids are not unique/)]);
    expect(r.pages).toEqual([]);
    expect(r.sources.map((s) => s.source_key)).toEqual(['specimen-shared', 'specimen-abstract']);
    await expect(importReferenceBundle(db, b, 'test')).rejects.toThrow(/item ids are not unique/);
  });

  it('does not count checks by an inactive reviewer as expiring (they no longer count for approval)', async () => {
    await addHumanReviewer(db, 'rev-gone', ['verifier']);
    const d = (await conceptDetail(db, B))!;
    for (const i of d.items) await checkConceptItem(db, { reviewerId: 'rev-gone', assetId: B, expectedVersionNo: d.header.version_no, itemId: i.id, action: 'verify', locator: '模式位置' });
    const v = bundleV2();
    v.sources.find((s) => s.id === 'specimen-shared')!.edition = '模式版 第3版';
    expect((await checkReferenceBundle(db, v)).sources[0]!.expiring_checks).toEqual({ [B]: 1 });
    await db.query(`UPDATE reviewers SET active=false WHERE reviewer_id='rev-gone'`);
    expect((await checkReferenceBundle(db, v)).sources[0]!.expiring_checks).toEqual({});
  });

  it('reports identifier conflicts instead of failing, while the import refuses them', async () => {
    await db.query(`INSERT INTO records (evidence_id, document_type, title_original) VALUES ('GME-999911','journal_article','identifier conflict fixture')`);
    await db.query(`INSERT INTO identifiers (evidence_id, id_type, value_normalized, value_raw) VALUES
      ('GME-999911','pmid','99999911','99999911'), ('GME-999911','doi','10.9999/fixture.c','10.9999/fixture.c')`);
    try {
      const b = bundleV2();
      Object.assign(b.sources.find((s) => s.id === 'specimen-abstract')!, { pmid: '99999911', doi: '10.9999/fixture.d' });
      const before = await fingerprint(db);
      const r = await checkReferenceBundle(db, b);
      expect(r.errors).toEqual([expect.stringMatching(/DOI 10\.9999\/fixture\.d conflicts with GME-999911/)]);
      expect(r.sources.find((s) => s.source_key === 'specimen-abstract')!.error).toMatch(/conflicts/);
      await expect(importReferenceBundle(db, b, 'test')).rejects.toThrow(/conflicts with GME-999911/);
      expect(await fingerprint(db)).toEqual(before);
    } finally {
      await db.query(`DELETE FROM identifiers WHERE evidence_id='GME-999911'`);
      await db.query(`DELETE FROM records WHERE evidence_id='GME-999911'`);
    }
  });
});
