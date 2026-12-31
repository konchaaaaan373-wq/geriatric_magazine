import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { EditorialArticle, EditorialPage, EditorialSource } from '../../pipeline/editorial-publication.ts';
import {
  REVISION_PREVIEW_LABEL, loadEditorialRevisions, loadRevisionRecord, parseRevision, parseBodyRevision, bodySegments, revisionApprovalFor, revisionBase,
} from '../../pipeline/editorial-revision.ts';
import { sha256 } from '../../pipeline/hash.ts';
import { verifyPublicBuild } from '../../scripts/verify-public-build.ts';
import type { Snapshot } from '../../pipeline/snapshot-types.ts';

// 編集初版の改訂（ADR-0021）。値はすべて模式（実在の基準値ではない）。

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
const tmp = () => { const d = mkdtempSync(join(tmpdir(), 'editorial-revision-')); dirs.push(d); return d; };

const source: EditorialSource = { source_id: 'DOC', citation: '模式の出典。', url: 'https://example.org/', checked_scope: '指定箇所', doi: null, pmid: null, fulltext_locator_url: null };
const sources = new Map([[source.source_id, source]]);
const paragraph = { heading: null, text: '模式の本文。', citations: [{ source_id: 'DOC', locator: 'p.1' }] };
const article: EditorialArticle = {
  slug: 'sample-article', title: '模式', theme: 'sample', theme_ja: '模式', kind: '基準',
  reference_id: null, paragraphs: [paragraph, paragraph, paragraph], related_slugs: [], flow: null,
};
const page: EditorialPage = { article, path: '/articles/sample-article/', approvedOn: '2026-12-13' };
const cite = [{ source_id: 'DOC', locator: 'p.1、模式の表' }];
const content = () => ({
  slug: 'sample-article',
  thresholds: {
    title: '基準値',
    groups: [
      { id: 'grip', label: '模式の握力', condition: '次の値未満とします（模式）。', unit: 'kg', comparator: 'lt', method: null, adjustment: null, rows: [{ age: '模式A', male: '22', female: '11' }], citations: cite },
      { id: 'mass', label: '模式の筋量', condition: null, unit: null, comparator: null, method: '模式', adjustment: '模式', rows: [{ age: '模式A', male: '2.2', female: '1.1' }, { age: '模式B', male: '3.3', female: '2.2' }], citations: cite },
    ],
    lines: [{ text: '模式の注記。', citations: cite }],
  },
});

/** 内容ファイルと承認の記録を書く。records を省くと記録なし。 */
function setup(body: unknown, records?: unknown[]) {
  const d = tmp();
  const dir = join(d, 'revisions');
  mkdirSync(dir);
  const text = JSON.stringify(body, null, 2);
  writeFileSync(join(dir, 'sample-article.json'), text);
  const record = join(d, 'revisions.json');
  if (records) writeFileSync(record, JSON.stringify({ schema: 'owner-editorial-revision/1', revisions: records }));
  return { d, dir, record, sha: sha256(text) };
}
const approval = (sha: string, over: Record<string, unknown> = {}) => ({ slug: 'sample-article', sha256: sha, base_sha256: revisionBase(article), approved_on: '2026-12-18', ...over });

describe('parseRevision', () => {
  it('模式の内容を通す', () => {
    expect(parseRevision(content(), sources).thresholds.groups).toHaveLength(2);
  });
  it('余分なキー・行なし・出典の一覧にない出典・比較の向きの誤り・重複を拒む', () => {
    const bad = (f: (c: ReturnType<typeof content>) => void) => { const c = content(); f(c); return () => parseRevision(c, sources); };
    expect(bad((c) => { (c as Record<string, unknown>).extra = 1; })).toThrow();
    expect(bad((c) => { (c.thresholds.groups[0] as Record<string, unknown>).note = 'x'; })).toThrow();
    expect(bad((c) => { c.thresholds.groups[0]!.rows = []; })).toThrow();
    expect(bad((c) => { c.thresholds.groups = []; })).toThrow();
    expect(bad((c) => { c.thresholds.groups[0]!.citations = [{ source_id: 'NONE', locator: 'p.1' }]; })).toThrow();
    expect(bad((c) => { c.thresholds.groups[0]!.citations = []; })).toThrow();
    expect(bad((c) => { c.thresholds.groups[0]!.comparator = 'le'; })).toThrow();
    expect(bad((c) => { c.thresholds.groups[1]!.id = 'grip'; })).toThrow();
    expect(bad((c) => { c.thresholds.groups[1]!.rows[1]!.age = '模式A'; })).toThrow();
    expect(bad((c) => { (c.thresholds.groups[0]!.rows[0] as Record<string, unknown>).male = 22; })).toThrow();
    expect(bad((c) => { c.thresholds.lines[0]!.citations = []; })).toThrow();
  });
});

describe('承認の記録', () => {
  it('ファイルがなければ承認なし。形の違う記録は誤り', () => {
    expect(loadRevisionRecord(join(tmp(), 'none.json'))).toEqual([]);
    const d = tmp();
    const f = join(d, 'r.json');
    writeFileSync(f, JSON.stringify({ schema: 'x', revisions: [] }));
    expect(() => loadRevisionRecord(f)).toThrow();
    writeFileSync(f, JSON.stringify({ schema: 'owner-editorial-revision/1', revisions: [{ slug: 'sample-article', sha256: 'abc', base_sha256: 'abc', approved_on: '2026-12-18' }] }));
    expect(() => loadRevisionRecord(f)).toThrow();
  });

  it('承認がなければ読まない', () => {
    const { dir, record } = setup(content());
    expect(loadEditorialRevisions([page], sources, { dir, record }).size).toBe(0);
    const empty = setup(content(), []);
    expect(loadEditorialRevisions([page], sources, { dir: empty.dir, record: empty.record }).size).toBe(0);
  });

  it('内容と初版の指紋がそろえば、ページに基準値と改訂日が付く', () => {
    const s = setup(content());
    const { dir, record, sha } = setup(content(), [approval(s.sha)]);
    const got = loadEditorialRevisions([page], sources, { dir, record }).get('sample-article');
    expect(got).toMatchObject({ sha256: sha, revisedOn: '2026-12-18' });
    expect(got && 'thresholds' in got ? got.thresholds.groups[0]?.rows[0] : null).toEqual({ age: '模式A', male: '22', female: '11' });
  });

  it('内容の指紋が違う・内容ファイルがない・ページがないときはビルドを止める', () => {
    const { dir, record } = setup(content(), [approval('f'.repeat(64))]);
    expect(() => loadEditorialRevisions([page], sources, { dir, record })).toThrow(/指紋/);
    const s = setup(content());
    const missing = setup(content(), [approval(s.sha, { slug: 'other-article' })]);
    expect(() => loadEditorialRevisions([page], sources, { dir: missing.dir, record: missing.record })).toThrow();
    expect(() => loadEditorialRevisions([], sources, { dir: s.dir, record: setup(content(), [approval(s.sha)]).record })).toThrow();
  });

  it('初版が変わると古い承認は使わない（知らせるだけ）', () => {
    const s = setup(content());
    const { dir, record } = setup(content(), [approval(s.sha)]);
    const changed: EditorialPage = { ...page, article: { ...article, title: '模式（差し替え後）' } };
    const warnings: string[] = [];
    expect(loadEditorialRevisions([changed], sources, { dir, record, warn: (m) => warnings.push(m) }).size).toBe(0);
    expect(warnings).toHaveLength(1);
    expect(revisionApprovalFor([approval(s.sha)], changed.article)).toBeUndefined();
    expect(revisionApprovalFor([approval(s.sha)], article)).toBeDefined();
  });

  it('確認用のビルドだけ、承認前の内容を改訂日なしで読む', () => {
    const preview = setup(content());
    const none = setup(content(), []);
    const got = loadEditorialRevisions([page], sources, { dir: none.dir, record: none.record, previewDir: preview.dir });
    expect(got.get('sample-article')).toMatchObject({ sha256: preview.sha, revisedOn: null });
    expect(loadEditorialRevisions([page], sources, { dir: none.dir, record: none.record, previewDir: null }).size).toBe(0);
  });

  it('いまの公開ファイルの承認の記録は形どおり', () => {
    expect(Array.isArray(loadRevisionRecord())).toBe(true);
  });
});

describe('verifyPublicBuild: 編集初版の改訂', () => {
  const snap = { meta: { schema_version: 1, channel: 'public', generated_at: '', content_hash: sha256({ evidence: [], topics: [], articles: [], concepts: [], concept_sources: [], perspectives: [], internal: null }), counts: { evidence: 0, topics: 0, articles: 0 } }, evidence: [], topics: [], articles: [], concepts: [], concept_sources: [], perspectives: [], internal: null } as Snapshot;
  const sha = 'a'.repeat(64);
  const html = (extra: string) => `<html><head><meta name="robots" content="noindex, nofollow"></head><body><article data-editorial-edition="first">編集初版（医学監修前）${extra}<section id="sources"></section></article></body></html>`;
  const check = (extra: string, records: { slug: string; sha256: string; base_sha256: string; approved_on: string }[]) => {
    const d = tmp();
    mkdirSync(join(d, 'articles', 'sample-article'), { recursive: true });
    writeFileSync(join(d, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
    writeFileSync(join(d, 'articles', 'sample-article', 'index.html'), html(extra));
    return verifyPublicBuild(d, snap, false, { license: null }, [], [page], [], records).filter((v) => v.rule.includes('revision')).map((v) => v.rule);
  };
  const ok = { slug: 'sample-article', sha256: sha, base_sha256: revisionBase(article), approved_on: '2026-12-18' };

  it('承認がなければ、改訂の節は違反。承認があれば通る', () => {
    expect(check(`<section id="thresholds" data-revision="${sha}"></section>`, [])).toEqual(['unapproved-editorial-revision']);
    expect(check(`<section id="thresholds" data-revision="${sha}"></section>`, [ok])).toEqual([]);
    expect(check(`<div data-revision="${sha}">模式の本文改訂</div>`, [])).toEqual(['unapproved-editorial-revision']);
    expect(check(`<div data-revision="${sha}">模式の本文改訂</div>`, [ok])).toEqual([]);
    expect(check('', [])).toEqual([]);
  });
  it('指紋の違う節・初版の変わった古い承認・節の欠落・確認用の表示は違反', () => {
    expect(check(`<section data-revision="${'b'.repeat(64)}"></section>`, [ok])).toEqual(['unapproved-editorial-revision', 'editorial-revision-missing']);
    expect(check(`<section data-revision="${sha}"></section>`, [{ ...ok, base_sha256: 'c'.repeat(64) }])).toEqual(['unapproved-editorial-revision']);
    expect(check('', [ok])).toEqual(['editorial-revision-missing']);
    expect(check(`<section data-revision="${sha}"></section>${REVISION_PREVIEW_LABEL}`, [ok])).toEqual(['editorial-revision-preview']);
  });
});

describe('本文改訂：初版の段落・出典を保ち、既存の承認ゲートを使う', () => {
  const extra: EditorialSource = { ...source, source_id: 'ADDED', citation: '追加の模式資料。' };
  const makeBody = () => ({
    slug: article.slug,
    body: {
      patches: [{ index: 1, paragraphs: [{ heading: '模式の改訂', text: '模式の改訂段落。', citations: [{ source_id: 'ADDED', locator: 'p.2' }] }, paragraph] }],
      sources: [extra],
    },
  });
  it('追加出典を含む段落の差し替えを通し、初版そのものは変えない', () => {
    const before = revisionBase(article);
    expect(parseBodyRevision(makeBody(), sources, article).body.patches[0]?.paragraphs).toHaveLength(2);
    expect(revisionBase(article)).toBe(before);
    const segments = bodySegments(article, { body: makeBody().body, sha256: 'a'.repeat(64), revisedOn: '2026-12-22' });
    expect(segments.map((s) => [s.index, s.revised, s.paragraphs.length])).toEqual([[1, true, 2], [2, false, 1]]);
    expect(segments[1]?.paragraphs[0]).toEqual(paragraph);
  });
  it('導入・不正な位置・重複・未参照の追加出典・既存出典の上書き・出典不明・余分なキーを拒む', () => {
    const bad = (mutate: (r: ReturnType<typeof makeBody>) => void) => {
      const candidate = makeBody();
      mutate(candidate);
      expect(() => parseBodyRevision(candidate, sources, article)).toThrow();
    };
    bad((r) => { r.body.patches[0]!.index = 0; });
    bad((r) => { r.body.patches[0]!.index = 3; });
    bad((r) => { r.body.patches.push(r.body.patches[0]!); });
    bad((r) => { r.body.patches[0]!.paragraphs = []; });
    bad((r) => { r.body.sources.push(source); });
    bad((r) => { r.body.sources.push({ ...extra, source_id: 'UNUSED' }); });
    bad((r) => { r.body.patches[0]!.paragraphs[0]!.citations = [{ source_id: 'UNKNOWN', locator: 'p.2' }]; });
    bad((r) => { (r as Record<string, unknown>).extra = true; });
  });
  it('未承認・改ざんは公開せず、確認用ディレクトリからだけ読める。承認済みの同一内容だけ公開する', () => {
    const candidate = makeBody();
    const privateDraft = setup(candidate);
    const none = setup(candidate, []);
    expect(loadEditorialRevisions([page], sources, { dir: none.dir, record: none.record }).size).toBe(0);
    expect(loadEditorialRevisions([page], sources, { dir: none.dir, record: none.record, previewDir: privateDraft.dir }).get(article.slug)).toMatchObject({ body: candidate.body, revisedOn: null });
    const approved = setup(candidate, [approval(privateDraft.sha)]);
    expect(loadEditorialRevisions([page], sources, { dir: approved.dir, record: approved.record }).get(article.slug)).toMatchObject({ body: candidate.body, revisedOn: '2026-12-18', sha256: approved.sha });
    const wrong = setup(candidate, [approval('f'.repeat(64))]);
    expect(() => loadEditorialRevisions([page], sources, { dir: wrong.dir, record: wrong.record })).toThrow(/指紋/);
    const changed = { ...page, article: { ...article, paragraphs: article.paragraphs.slice(0, 2) } };
    expect(loadEditorialRevisions([changed], sources, { dir: approved.dir, record: approved.record, warn: () => {} }).size).toBe(0);
  });
});
