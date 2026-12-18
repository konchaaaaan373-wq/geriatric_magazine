/**
 * 公開の経路を一続きで確かめる回帰試験（優先⑤、ADR-0013・0015）。
 * 模式の研究（実在しない書誌）を試験用の使い捨てDBに入れ、書誌カードの承認 → 公開 → 公開用スナップショット →
 * 実際の公開ビルド（astro build）→ サイトマップ・検索索引・構造化データ・漏えい検査 までを通す。
 *
 * - A：カードを承認して公開 → 公開版に出る
 * - B：カードを承認したが公開していない → 出ない
 * - C：公開した後に書誌が変わった（承認した中身と一致しない）→ 出ない
 * ビルドの出力は一時ディレクトリだけに書き、リポジトリには残さない。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../pipeline/db.ts';
import { withTx } from '../../pipeline/db.ts';
import { normalizeDoi } from '../../pipeline/ids.ts';
import { applyBibliographicUpdate, upsertRawRecords } from '../../pipeline/ingest.ts';
import type { RawRecord } from '../../pipeline/types.ts';
import { approveCards, publishApproved, syncEvidenceCards } from '../../pipeline/evidence-card.ts';
import { CARD_CHECKLIST, cardAssetId } from '../../pipeline/evidence-card-content.ts';
import { loadModel, selectForChannel } from '../../pipeline/snapshot.ts';
import { verifyPublicSnapshot } from '../../pipeline/published-snapshot.ts';
import { loadEditorialPublication } from '../../pipeline/editorial-publication.ts';
import { loadToolRelease } from '../../pipeline/tools/publication.ts';
import { loadRevisionRecord } from '../../pipeline/editorial-revision.ts';
import type { Snapshot } from '../../pipeline/snapshot-types.ts';
import { verifyPublicBuild } from '../../scripts/verify-public-build.ts';
import { addHumanReviewer, freshDb } from './helpers.ts';

const ALL_CHECKED = Object.fromEntries(CARD_CHECKLIST.map(([k]) => [k, true]));

/** 模式の書誌。10.5555 は例示用の DOI 接頭辞で、実在の論文を指さない */
function specimen(n: number, title: string): RawRecord {
  const doi = `10.5555/gm-specimen-${String(n).padStart(3, '0')}`;
  return {
    sourceId: 'DB-PUBMED', retrievedAt: '2026-12-01T00:00:00Z',
    identifiers: [{ type: 'doi', raw: doi, normalized: normalizeDoi(doi)! }],
    documentType: 'journal_article', titleOriginal: `[Specimen ${n}] ${title} (not a real study)`, titleLanguage: 'en',
    journal: 'Specimen Journal of Display Tests', journalAbbr: 'Specimen J', volume: '1', issue: String(n), pages: `${n}-${n + 9}`,
    authors: [`Specimen ${String.fromCharCode(64 + n)}`], authorCount: 1, publicationTypes: ['Journal Article'],
    pubDate: { iso: `2026-0${n}-01`, precision: 'month' }, languages: ['eng'], topicHints: ['frailty'],
  };
}

/** 公開ビルド（一時ディレクトリに出力）。失敗したら標準出力ごと投げる */
function buildPublic(snapshotFile: string, outDir: string) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('VITEST')));
  const build = spawnSync('npx', ['astro', 'build'], {
    cwd: process.cwd(), encoding: 'utf8', timeout: 240_000,
    env: { ...env, ASTRO_TELEMETRY_DISABLED: '1', SNAPSHOT_CHANNEL: 'public', SNAPSHOT_FILE: snapshotFile, ASTRO_OUT_DIR: outDir, ALLOW_INDEXING: '' },
  });
  if (build.status !== 0) throw new Error(`astro build failed:\n${build.stdout}\n${build.stderr}`);
}

describe('publishing path from a bibliographic card to the public build (regression)', () => {
  let db: Db;
  let rev: string;
  let ids: { a: string; b: string; c: string };
  let snap: Snapshot;
  let work: string;
  let dist: string;

  beforeAll(async () => {
    db = await freshDb();
    rev = await addHumanReviewer(db);
    const raws = [specimen(1, 'Published card'), specimen(2, 'Approved but not published'), specimen(3, 'Bibliography changed after publication')];
    const r = await withTx(db, (tx) => upsertRawRecords(tx, null, raws));
    const [a, b, c] = r.evidenceIds as [string, string, string];
    ids = { a, b, c };
    await syncEvidenceCards(db, 'test');
    const ver = async (id: string) => String((await db.query(`SELECT current_version_id FROM editorial_assets WHERE asset_id=$1`, [cardAssetId(id)])).rows[0].current_version_id);
    const approved = await approveCards(db, rev, await Promise.all([a, b, c].map(async (id) => ({ assetId: cardAssetId(id), expectedVersionId: await ver(id) }))), ALL_CHECKED);
    expect(approved.failed).toEqual([]);
    const published = await publishApproved(db, rev, { assetIds: [cardAssetId(a), cardAssetId(c)] });
    expect(published.failed).toEqual([]);
    // C：公開の後に書誌（巻号）が変わる。承認した中身と一致しなくなるので、公開版から外れるはず
    await withTx(db, (tx) => applyBibliographicUpdate(tx, c, { ...raws[2]!, volume: '2' }));
    snap = selectForChannel(await loadModel(db), 'public', '2026-12-01T00:00:00Z');

    work = mkdtempSync(join(tmpdir(), 'gm-publish-path-'));
    dist = join(work, 'dist');
    const file = join(work, 'snapshot.json');
    writeFileSync(file, JSON.stringify(snap));
    buildPublic(file, dist);
  }, 300_000);
  afterAll(async () => {
    await db?.end();
    if (work) rmSync(work, { recursive: true, force: true });
  });

  const read = (path: string) => readFileSync(join(dist, path), 'utf8');

  it('selects only the published card whose content still matches the bibliography', () => {
    expect(snap.evidence.map((e) => e.evidence_id)).toEqual([ids.a]);
    expect(snap.evidence[0]!.card).toMatchObject({ human_approved: true });
    expect(snap.evidence[0]!.summary).toBeNull();
    // 掲載日は、書誌カードの公開の記録（publication_events）から付く（site-definition.md §4）
    expect(snap.evidence[0]!.listed_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(verifyPublicSnapshot(snap)).toEqual([]);
  });

  it('passes the public leak check on the real build', () => {
    expect(verifyPublicBuild(dist, snap, false, undefined, undefined, loadEditorialPublication().pages, loadToolRelease(), loadRevisionRecord())).toEqual([]);
  });

  it('lists the study in the sitemap and the search index, and nothing else from the specimen set', () => {
    const sitemap = read('sitemap.xml');
    expect(sitemap).toContain(`/evidence/${ids.a}/</loc>`);
    for (const id of [ids.b, ids.c]) expect(sitemap).not.toContain(id);
    const index = JSON.parse(read('evidence/index.json')) as { id: string; r: boolean; c: boolean }[];
    expect(index.map((x) => x.id)).toEqual([ids.a]);
    expect(index[0]).toMatchObject({ r: false, c: true }); // 要約は未承認・書誌はカードで照合済み
  });

  it('renders the study page with its status, canonical URL, breadcrumb data and noindex', () => {
    const html = read(`evidence/${ids.a}/index.html`);
    expect(html).toContain('書誌は人が原典と照合済み・要約は準備中');
    expect(html).toMatch(new RegExp(`<link rel="canonical" href="[^"]*/evidence/${ids.a}/"`));
    expect(html).toMatch(/<meta name="robots" content="noindex/);
    const lds = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]!) as { '@type': string; itemListElement?: { name: string }[] });
    const crumbs = lds.find((x) => x['@type'] === 'BreadcrumbList')!.itemListElement!.map((x) => x.name);
    expect(crumbs).toEqual(['ホーム', '最新研究', snap.evidence[0]!.title_original]);
    for (const id of [ids.b, ids.c]) expect(existsSync(join(dist, 'evidence', id))).toBe(false);
  });

  it('does not show the deferred Perspective pillar while no op-ed is approved (2026-12-01 policy)', () => {
    const home = read('index.html');
    expect(home).not.toContain('href="/perspectives/"');
    expect(home).not.toContain('pillar--perspective');
    expect(read('sitemap.xml')).not.toContain('/perspectives/');
  });

  it('still builds from an older snapshot that lacks fields added later (cards, concepts, op-eds, credits)', () => {
    // 本人が正本DBから作ってコミットした公開用スナップショットは、セッション側で作り直せない（C12）。
    // 後から足した項目がない古い形式でも、サイトのビルドが通ること
    const legacy = structuredClone(snap) as unknown as Record<string, unknown> & { evidence: Record<string, unknown>[]; articles: Record<string, unknown>[] };
    delete legacy['concepts']; delete legacy['concept_sources']; delete legacy['perspectives'];
    for (const e of legacy.evidence) delete e['card'];
    for (const a of legacy.articles) { delete a['credits']; delete a['revisions']; }
    const file = join(work, 'legacy.json');
    writeFileSync(file, JSON.stringify(legacy));
    const out = join(work, 'dist-legacy');
    buildPublic(file, out);
    expect(existsSync(join(out, 'index.html'))).toBe(true);
    expect(existsSync(join(out, 'reference', 'index.html'))).toBe(true);
  }, 300_000);

  it('the leak check notices a study whose card is not approved', () => {
    const tampered = structuredClone(snap);
    tampered.evidence[0]!.card = { ...tampered.evidence[0]!.card!, human_approved: false };
    expect(verifyPublicBuild(dist, tampered, false, undefined, undefined, loadEditorialPublication().pages, loadToolRelease(), loadRevisionRecord()).map((v) => v.rule)).toEqual(expect.arrayContaining(['snapshot-unapproved-evidence']));
  });
});
