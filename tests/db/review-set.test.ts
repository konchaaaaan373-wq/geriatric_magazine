/** 監修のまとまり（/set）：指定した研究・記事の版・承認・公開・照合の状態と、既存画面へのリンク。模式データ（ADR-0016） */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../pipeline/db.ts';
import { importWorkClinical } from '../../pipeline/import/work-clinical.ts';
import { importWorkReview } from '../../pipeline/import/work-review.ts';
import { reviseParagraph } from '../../pipeline/review/actions.ts';
import { assetDetail } from '../../pipeline/review/model.ts';
import { parseSetQuery, renderReviewSet, reviewSet } from '../../pipeline/review/review-set.ts';
import { addHumanReviewer, freshDb } from './helpers.ts';

let db: Db;
let rev: string;
const ctx = { reviewerId: 'rev-test', reviewerName: '試験', csrf: 'x' };

beforeAll(async () => {
  db = await freshDb();
  rev = await addHumanReviewer(db);
  await importWorkClinical(db);
  await importWorkReview(db);
});
afterAll(async () => { await db.end(); });

describe('review set (/set)', () => {
  it('reads only digits for PMIDs and route-safe asset ids, without duplicates', () => {
    const q = parseSetQuery(new URL('http://127.0.0.1/set?pmid=99900005&pmid=99900005&pmid=x1&asset=public-specimen-walk&asset=../etc'));
    expect(q).toEqual({ pmids: ['99900005'], assets: ['public-specimen-walk'] });
  });

  it('shows each study with its summary and each article, and reports what is missing', async () => {
    const s = await reviewSet(db, { pmids: ['99900005', '99999999'], assets: ['public-specimen-walk', 'no-such-asset'] });
    expect(s.studies[0]!.detail?.header.evidence_id).toMatch(/^GME-/);
    expect(s.studies[0]!.summary?.detail.header.asset_kind).toBe('evidence_summary');
    expect(s.studies[0]!.summary?.inputSourceKinds).toEqual(['metadata', 'abstract']);
    expect(s.studies[1]!.detail).toBeNull();
    expect(s.assets[1]).toEqual({ missing: 'no-such-asset' });
    const html = renderReviewSet(ctx, s);
    expect(html).toContain(`/evidence/${s.studies[0]!.detail!.header.evidence_id}#o`);
    expect(html).toContain('PMID 99999999');
    expect(html).toContain('承認なし');
    expect(html).toContain('原著抄録');
    expect(html).toContain('版は1つだけ');
    expect(html).not.toContain('<script');
  });

  it('after a new version, links the diff from the last approved (or previous) version and says it is not approved', async () => {
    const a = (await assetDetail(db, 'public-specimen-walk'))!;
    const sec = a.sections.findIndex((x) => x.blocks[0]?.type === 'paragraphs');
    await reviseParagraph(db, { reviewerId: rev, assetId: 'public-specimen-walk', expectedVersionNo: a.header.version_no, sectionIndex: sec, blockIndex: 0, paragraphIndex: 0, text: '人が直した段落（試験）' });
    const s = await reviewSet(db, { pmids: [], assets: ['public-specimen-walk'] });
    const html = renderReviewSet(ctx, s);
    expect(html).toContain('/asset/public-specimen-walk/diff?from=1&amp;to=2');
    expect(html).toContain('人が編集');
    expect(html).toContain('公開していない');
  });
});
