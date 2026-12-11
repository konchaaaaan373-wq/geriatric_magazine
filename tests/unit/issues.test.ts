/** 月号（ADR-0017）：号の定義の検査、公開用スナップショットとの整合、収録の解決、サイトマップ・漏えい検査 */
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  formatPartialDate, issueShapeErrors, issueSnapshotErrors, latestPublishedIssue, loadIssues, originalDate, resolveIssue, type Issue, type IssueEntry,
} from '../../pipeline/issues.ts';
import type { AssetView, EvidenceView, Snapshot } from '../../pipeline/snapshot-types.ts';
import { PUBLISHED_PUBLIC_SNAPSHOT } from '../../pipeline/published-snapshot.ts';
import { readFileSync } from 'node:fs';
import { sitemapEntries } from '../../src/lib/sitemap.ts';
import { verifyPublicBuild } from '../../scripts/verify-public-build.ts';
import { sha256 } from '../../pipeline/hash.ts';
import { designSpecimen } from '../../scripts/design-specimen.ts';
import { designSpecimenIssues } from '../../scripts/design-specimen-issues.ts';

const entry = (kind: IssueEntry['ref']['kind'], id: string, o: Partial<IssueEntry> = {}): IssueEntry => ({ ref: { kind, id }, version_no: 1, added_at: '2026-12-03', reason: '編集上の理由', ...o });
const issue = (o: Partial<Issue> = {}): Issue => ({
  schema: 'issue/1', issue_id: '2026-12', title: '2026年12月号', issue_date: '2026-12-01', status: 'published', published_at: '2026-12-03',
  corners: { concepts: [], recent: [], latest: [] }, history: [{ date: '2026-12-03', change: '公開' }], ...o,
});
const asset = (asset_id: string, slug: string, version_no: number, revisions: string[] = []) => ({
  asset_id, slug, title: `題 ${slug}`, version_no, human_approved: true, evidence_ids: [] as string[], updated_at: '2026-12-01T00:00:00Z',
  revisions: revisions.map((published_at, i) => ({ version_no: i + 1, published_at })),
}) as unknown as AssetView;
const ev = (evidence_id: string, pub: string | null, o: Partial<EvidenceView> = {}) => ({
  evidence_id, title_original: `Study ${evidence_id}`, title_ja: { text: `研究 ${evidence_id}`, status: 'verified' },
  pub_date: pub ? { iso: pub, precision: 'month' } : null, epub_date: null, listed_at: '2026-12-02T01:00:00.000Z', retracted: false,
  summary: { ...asset(`sum-${evidence_id}`, `sum-${evidence_id}`, 2, ['2026-12-02T01:00:00Z', '2026-12-05T01:00:00Z']) }, card: null, ...o,
}) as unknown as EvidenceView;
const snap = (o: Partial<Snapshot> = {}) => ({ meta: { channel: 'public' }, evidence: [], topics: [], articles: [], concepts: [], perspectives: [], ...o }) as unknown as Snapshot;

describe('issue definition (issue/1)', () => {
  it('accepts every committed issue (loadIssues validates and throws), including 2026-12; the publication date follows the status', () => {
    const issues = loadIssues('data/issues');
    expect(issues.find((i) => i.issue_id === '2026-12')).toBeDefined();
    for (const i of issues) {
      if (i.status === 'in_preparation') expect(i.published_at, i.issue_id).toBeNull();
      else expect(i.published_at, i.issue_id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('rejects wrong ids, dates, statuses, corners, kinds, duplicates and history order', () => {
    expect(issueShapeErrors(issue())).toEqual([]);
    expect(issueShapeErrors(issue(), '2026-11.json').join()).toMatch(/does not match the file name/);
    expect(issueShapeErrors(issue({ issue_id: '2026-13' })).join()).toMatch(/issue_id must be YYYY-MM/);
    expect(issueShapeErrors(issue({ issue_date: '2026-11-01' })).join()).toMatch(/month of issue_id/);
    expect(issueShapeErrors(issue({ published_at: null })).join()).toMatch(/needs published_at/);
    expect(issueShapeErrors(issue({ status: 'in_preparation' })).join()).toMatch(/published_at null/);
    expect(issueShapeErrors({ ...issue(), corners: { concepts: [], recent: [] } }).join()).toMatch(/exactly concepts, recent, latest/);
    expect(issueShapeErrors(issue({ corners: { concepts: [entry('evidence', 'GME-000001')], recent: [], latest: [] } })).join()).toMatch(/kind: concept, id/);
    expect(issueShapeErrors(issue({ corners: { concepts: [], recent: [entry('evidence', 'GME-000001')], latest: [entry('evidence', 'GME-000001')] } })).join()).toMatch(/appears once per issue/);
    expect(issueShapeErrors(issue({ corners: { concepts: [], recent: [entry('evidence', 'GME-000001', { reason: '' })], latest: [] } })).join()).toMatch(/reason is required/);
    expect(issueShapeErrors(issue({ corners: { concepts: [], recent: [entry('evidence', 'GME-000001', { latest_basis: 'x' })], latest: [] } })).join()).toMatch(/only for the latest corner/);
    expect(issueShapeErrors(issue({ corners: { concepts: [], recent: [entry('evidence', '../x')], latest: [] } })).join()).toMatch(/ref must be/);
    expect(issueShapeErrors(issue({ history: [{ date: '2026-12-05', change: 'a' }, { date: '2026-12-03', change: 'b' }] })).join()).toMatch(/date order/);
    expect(issueShapeErrors(issue({ history: [] })).join()).toMatch(/at least one/);
  });

  it('stops the build on a broken issue file instead of publishing a broken table of contents', () => {
    const d = mkdtempSync(join(tmpdir(), 'gm-issues-'));
    writeFileSync(join(d, '2026-12.json'), JSON.stringify({ ...issue(), status: 'released' }));
    expect(() => loadIssues(d)).toThrow(/2026-12\.json:[\s\S]*status must be/);
    writeFileSync(join(d, '2026-12.json'), '{');
    expect(() => loadIssues(d)).toThrow(/invalid JSON/);
    expect(loadIssues(join(d, 'missing'))).toEqual([]);
  });
});

describe('issue entries resolved against the public snapshot', () => {
  const s = snap({
    evidence: [ev('GME-000001', '2026-09-01'), ev('GME-000002', '2014-06-01'), ev('GME-000003', '2026-10-01', { retracted: true })],
    articles: [asset('art-1', 'walk', 3, ['2026-11-01T00:00:00Z', '2026-12-04T00:00:00Z'])],
    concepts: [asset('concept-frailty', 'frailty', 1, ['2026-12-01T00:00:00Z'])],
  });

  it('takes titles, links, versions and the separate dates from the snapshot; marks revised and retracted items', () => {
    const i = issue({ corners: {
      concepts: [entry('concept', 'concept-frailty')],
      recent: [entry('article', 'art-1', { version_no: 2 }), entry('evidence', 'GME-000003')],
      latest: [entry('evidence', 'GME-000001')],
    } });
    const r = resolveIssue(s, i);
    expect(r.map((x) => x.state)).toEqual(['available', 'available', 'retracted', 'available']);
    const [concept, article, , latest] = r as Extract<(typeof r)[number], { title: string }>[];
    expect(concept!.href).toBe('/reference/frailty/');
    expect(article).toMatchObject({ href: '/learn/walk/', currentVersion: 3, revised: true });
    expect(article!.dates).toEqual({ first_published: '2026-11-01T00:00:00Z', content_updated: '2026-12-04T00:00:00Z' });
    expect(latest).toMatchObject({ title: '研究 GME-000001', href: '/evidence/GME-000001/', currentVersion: 2, revised: true });
    expect(latest!.dates).toMatchObject({ pub_date: { iso: '2026-09-01' }, listed_at: '2026-12-02T01:00:00.000Z', content_updated: '2026-12-05T01:00:00Z' });
    expect(issueSnapshotErrors(i, s)).toEqual([]);
  });

  it('never shows the title or reason of an item that is not in the public snapshot', () => {
    const i = issue({ corners: { concepts: [], recent: [entry('article', 'draft-article', { reason: '未承認の題名を含む理由', withdrawn: { date: '2026-12-06', note: '公開を取り下げました' } })], latest: [] } });
    const [r] = resolveIssue(s, i);
    expect(r).toEqual({ state: 'unavailable', corner: 'recent', entry: i.corners.recent[0] });
    expect(JSON.stringify(r)).not.toContain('題 ');
  });

  it('refuses unapproved items, future versions, and an old study in the latest corner because it was listed recently', () => {
    const errors = issueSnapshotErrors(issue({ corners: {
      concepts: [entry('concept', 'concept-frailty', { version_no: 2 })],
      recent: [entry('article', 'draft-article')],
      latest: [entry('evidence', 'GME-000002'), entry('evidence', 'GME-000004', { withdrawn: { date: '2026-12-05', note: '取り下げ' } })],
    } }), s).join('\n');
    expect(errors).toMatch(/concept:concept-frailty: version_no 2 is newer than the published version 1/);
    expect(errors).toMatch(/article:draft-article: not in the public snapshot/);
    expect(errors).toMatch(/evidence:GME-000002: published 2014-06-01, more than 12 months.*A recent listing date does not make a study the latest/);
    expect(errors).not.toMatch(/GME-000004/);
    // 時間のたった研究も、理由を記録すれば最新に置ける（境界は年数だけで決めない）。近年のコーナーには理由なしで置ける
    expect(issueSnapshotErrors(issue({ corners: { concepts: [], recent: [], latest: [entry('evidence', 'GME-000002', { latest_basis: '長期追跡の結果が今月新たに報告されたため' })] } }), s)).toEqual([]);
    expect(issueSnapshotErrors(issue({ corners: { concepts: [], recent: [entry('evidence', 'GME-000002')], latest: [] } }), s)).toEqual([]);
  });

  it('dates the latest corner by the original publication (earlier of print and online), not by the listing date', () => {
    expect(originalDate({ pub_date: { iso: '2026-03-01', precision: 'month' }, epub_date: { iso: '2025-12-20', precision: 'day' } })).toBe('2025-12-20');
    expect(originalDate({ pub_date: null, epub_date: null })).toBeNull();
    const article = asset('art-old', 'old', 1);
    article.evidence_ids = ['GME-000002'];
    expect(issueSnapshotErrors(issue({ corners: { concepts: [], recent: [], latest: [entry('article', 'art-old')] } }), snap({ ...s, articles: [article] })).join()).toMatch(/published 2014-06-01/);
    expect(formatPartialDate({ iso: '2022-05-01', precision: 'month' })).toBe('2022年5月');
    expect(formatPartialDate({ iso: '2022-05-06', precision: 'day' })).toBe('2022年5月6日');
    expect(formatPartialDate({ iso: '2022-01-01', precision: 'year' })).toBe('2022年');
  });

  it('every committed issue is consistent with the committed public snapshot (no unapproved ids in the public repository)', () => {
    const pub = JSON.parse(readFileSync(PUBLISHED_PUBLIC_SNAPSHOT, 'utf8')) as Snapshot;
    for (const i of loadIssues('data/issues')) expect(issueSnapshotErrors(i, pub), i.issue_id).toEqual([]);
  });

  it('the design specimen issues are consistent with the design specimen snapshot', () => {
    const spec = designSpecimen();
    for (const i of designSpecimenIssues()) {
      expect(issueShapeErrors(i, `${i.issue_id}.json`)).toEqual([]);
      expect(issueSnapshotErrors(i, spec), i.issue_id).toEqual([]);
    }
  });
});

describe('sitemap and public build check', () => {
  const preparing = issue({ status: 'in_preparation', published_at: null });
  it('lists only published issues (and the issue index only when one is published)', () => {
    const base = { reference: [], hubs: [], perspectives: [], evidence: [], topics: [], articles: [] };
    const none = sitemapEntries({ ...base, issues: [preparing] }).map((e) => e.path);
    expect(none.some((p) => p.startsWith('/issues/'))).toBe(false);
    const pub = sitemapEntries({ ...base, issues: [issue({ issue_id: '2026-11', issue_date: '2026-11-01', history: [{ date: '2026-11-02', change: '公開' }, { date: '2026-11-20', change: '追加' }] }), preparing] });
    expect(pub.filter((e) => e.path.startsWith('/issues/'))).toEqual([{ path: '/issues/' }, { path: '/issues/2026-11/', lastmod: '2026-11-20' }]);
  });

  it('fails the public build when an issue in preparation gets a page, a link or a sitemap entry, or an unapproved article is linked', () => {
    const empty = { meta: { schema_version: 1, channel: 'public', generated_at: '', content_hash: sha256({ evidence: [], topics: [], articles: [], concepts: [], concept_sources: [], perspectives: [], internal: null }), counts: { evidence: 0, topics: 0, articles: 0 } }, evidence: [], topics: [], articles: [], concepts: [], concept_sources: [], perspectives: [], internal: null } as Snapshot;
    const page = (b: string) => `<html><head><meta name="robots" content="noindex, nofollow"></head><body>${b}</body></html>`;
    const d = mkdtempSync(join(tmpdir(), 'gm-dist-'));
    const files: Record<string, string> = {
      'robots.txt': 'User-agent: *\nDisallow: /\n',
      'issues/index.html': page('<a href="/issues/2026-12/">準備中</a><a href="/learn/draft/">x</a>'),
      'issues/2026-12/index.html': page(''),
      'sitemap.xml': '<urlset><url><loc>https://x/issues/2026-12/</loc></url></urlset>',
    };
    for (const [p, c] of Object.entries(files)) { mkdirSync(join(d, p, '..'), { recursive: true }); writeFileSync(join(d, p), c); }
    const rules = verifyPublicBuild(d, empty, false, { license: null }, [preparing]).map((v) => v.rule);
    for (const k of ['unpublished-issue-page', 'unpublished-issue-link', 'sitemap-unpublished-issue', 'unapproved-article-link']) expect(rules).toContain(k);
    expect(verifyPublicBuild(d, empty, false, { license: null }, [issue()]).map((v) => v.rule).filter((r) => r.includes('issue'))).toEqual([]);
  });
});

describe('latest published issue (home page link)', () => {
  const i = (issue_id: string, status: Issue['status']) => ({ issue_id, status }) as Issue;
  it('picks the newest published issue whatever the order, and nothing when none is published', () => {
    expect(latestPublishedIssue([i('2027-02', 'in_preparation'), i('2027-01', 'published'), i('2026-12', 'published')])?.issue_id).toBe('2027-01');
    expect(latestPublishedIssue([i('2026-12', 'published'), i('2027-01', 'published')])?.issue_id).toBe('2027-01');
    expect(latestPublishedIssue([i('2026-12', 'in_preparation')])).toBeUndefined();
  });
});

