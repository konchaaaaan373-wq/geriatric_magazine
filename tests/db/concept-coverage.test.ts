import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../pipeline/db.ts';
import { importReferenceBundle } from '../../pipeline/import/reference.ts';
import { checkConceptItem, conceptDetail, conceptQueue, setCriteriaCoverage } from '../../pipeline/concept/review.ts';
import { renderConceptQueueTable } from '../../pipeline/review/render-concept.ts';
import type { ReferenceBundle } from '../../pipeline/reference/types.ts';
import { referenceFixture } from '../unit/reference-fixture.ts';
import { addHumanReviewer, freshDb } from './helpers.ts';

const ASSET = 'concept-specimen-page';

/** 目録の順の試験用：実在のページIDに、医学的な意味のない模式の本文を入れる（試験用の使い捨てDBだけ） */
function catalogPages(): ReferenceBundle {
  const b = referenceFixture();
  const base = b.pages[0]!;
  const page = (id: string, n: number) => ({
    ...structuredClone(base), id, title: `模式 ${id}`,
    definition: { ...base.definition, id: `${id}-def` }, sections: [], timeline: [], criteria: [], review_questions: [], related: [],
    dek: `模式${n}`,
  });
  return { ...b, pages: [page('sarcopenia-awgs-2014', 1), page('frailty', 2), page('sarcopenia-awgs-2025', 3), page('sarcopenia', 4)] };
}

describe('concept review: catalog order and criteria coverage (ADR-0013)', () => {
  let db: Db;
  let rev: string;
  beforeAll(async () => {
    db = await freshDb({ seed: false });
    rev = await addHumanReviewer(db);
    await addHumanReviewer(db, 'rights-only', ['rights_reviewer']);
    await importReferenceBundle(db, referenceFixture(), 'test');
    await importReferenceBundle(db, catalogPages(), 'test');
  });
  afterAll(async () => { await db.end(); });

  it('orders the queue by catalog cluster and priority, uncatalogued pages last', async () => {
    const q = await conceptQueue(db);
    expect(q.map((r) => r.slug)).toEqual(['sarcopenia', 'sarcopenia-awgs-2025', 'sarcopenia-awgs-2014', 'frailty', 'specimen-page']);
    expect(q[1]!.catalog).toMatchObject({ cluster: 'sarcopenia', priority: 1, path: '/reference/sarcopenia/awgs-2025/', criteria_set: 'AWGS 2025' });
    expect(q.at(-1)!.catalog).toBeNull();
    const html = renderConceptQueueTable(q);
    expect(html.indexOf('サルコペニア')).toBeLessThan(html.indexOf('フレイル'));
    expect(html).toContain('目録にないページ');
  });

  it('records criteria coverage as a human version and carries unchanged item checks', async () => {
    const d1 = (await conceptDetail(db, ASSET))!;
    for (const i of d1.items) await checkConceptItem(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: d1.header.version_no, itemId: i.id, action: 'verify', locator: '模式表' });
    await expect(setCriteriaCoverage(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: d1.header.version_no, coverage: 'complete', note: ' ' })).rejects.toThrow(/根拠/);
    await expect(setCriteriaCoverage(db, { reviewerId: 'rights-only', assetId: ASSET, expectedVersionNo: d1.header.version_no, coverage: 'complete', note: '模式表と照合' })).rejects.toThrow(/役割/);
    const v = await setCriteriaCoverage(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: d1.header.version_no, coverage: 'complete', note: '模式表1の全行と照合' });
    expect(v?.versionNo).toBe(d1.header.version_no + 1);
    const d2 = (await conceptDetail(db, ASSET))!;
    expect(d2.header.created_by_kind).toBe('human');
    expect(d2.concept.criteria_coverage).toBe('complete');
    expect(d2.items.every((i) => i.verified)).toBe(true); // 内容は同じなので照合は引き継がれる
    // 同じ指定は版を作らない。取り消すと partial（項目なし）に戻る
    expect(await setCriteriaCoverage(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: d2.header.version_no, coverage: 'complete', note: '再確認' })).toBeNull();
    await setCriteriaCoverage(db, { reviewerId: rev, assetId: ASSET, expectedVersionNo: d2.header.version_no, coverage: 'partial', note: '原典の改訂で再確認が必要' });
    expect((await conceptDetail(db, ASSET))!.concept.criteria_coverage).toBeUndefined();
  });

  it('refuses coverage on pages without criteria rows', async () => {
    const d = (await conceptDetail(db, 'concept-sarcopenia'))!;
    await expect(setCriteriaCoverage(db, { reviewerId: rev, assetId: 'concept-sarcopenia', expectedVersionNo: d.header.version_no, coverage: 'complete', note: 'x' })).rejects.toThrow(/基準の行がない/);
  });
});
