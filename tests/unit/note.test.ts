/** note への受け渡し（ADR-0018）：公開用スナップショットだけから下書きを作り、台帳で版・出典・URL・訂正の対象を追う。模式データ */
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ledgerErrors, ledgerShapeErrors, noteMarkdown, noteStatus, noteTarget, type NoteLedger, type NoteLedgerEntry } from '../../pipeline/note.ts';
import type { AssetView, EvidenceView, Snapshot } from '../../pipeline/snapshot-types.ts';
import { PUBLISHED_PUBLIC_SNAPSHOT } from '../../pipeline/published-snapshot.ts';
import { draft, parseRef, readLedger } from '../../scripts/note.ts';
import { checkFile } from '../../scripts/verify-repo-boundary.ts';

const asset = (o: Partial<AssetView>): AssetView => ({
  asset_id: 'art-walk', asset_kind: 'article', audience: 'public', slug: 'walk', topic_id: null, title: '【模式】歩く習慣の記事', dek: '模式の記事の説明',
  sections: [
    { heading: '最初の見出し', blocks: [{ type: 'paragraphs', text: ['模式の段落です。', '# 行頭の記号を含む段落'] }, { type: 'list', items: ['項目A', '項目B'] }] },
  ],
  extra: {}, evidence_ids: ['GME-990001'], editorial_status: 'published', human_approved: true, version_no: 2, created_by_kind: 'human',
  updated_at: '2026-12-04T00:00:00Z', hold_reason: null, revisions: [{ version_no: 1, published_at: '2026-11-01T00:00:00Z' }, { version_no: 2, published_at: '2026-12-04T03:00:00Z' }], ...o,
});
const ev = (o: Partial<EvidenceView> = {}) => ({
  evidence_id: 'GME-990001', title_original: 'Specimen trial of walking', title_ja: { text: '【模式】歩行の試験', status: 'verified' },
  authors: ['A Author', 'B Author', 'C Author', 'D Author'], journal: 'Specimen Journal', journal_abbr: 'Spec J', pub_date: { iso: '2026-05-01', precision: 'month' }, epub_date: null,
  identifiers: [{ type: 'pmid', value: '99900001', url: 'https://pubmed.ncbi.nlm.nih.gov/99900001/' }, { type: 'doi', value: '10.5555/gm-specimen.1', url: 'https://doi.org/10.5555/gm-specimen.1' }],
  retracted: false, summary: asset({ asset_id: 'sum-1', asset_kind: 'evidence_summary', slug: 'sum-1', version_no: 1, revisions: [{ version_no: 1, published_at: '2026-12-02T00:00:00Z' }] }), card: null, ...o,
}) as unknown as EvidenceView;
const snap = (o: Partial<Snapshot> = {}) => ({
  meta: { channel: 'public' }, evidence: [ev()], topics: [], articles: [asset({})],
  concepts: [asset({ asset_id: 'concept-x', asset_kind: 'concept', slug: 'specimen', title: '【模式】概念', sections: [], extra: { source_keys: ['src-1'] }, evidence_ids: [] })],
  concept_sources: [{ source_key: 'src-1', title: '模式の原典', url: 'https://example.org/src', doi: null, pmid: null, kind: 'guideline', edition: '第1版', scope: 'definition', rights_decision: 'approved_for_summary' }],
  perspectives: [], ...o,
}) as unknown as Snapshot;
const entry = (o: Partial<NoteLedgerEntry> = {}): NoteLedgerEntry => ({
  note_id: 'article-art-walk', ref: { kind: 'article', id: 'art-walk' }, version_no: 2, site_path: '/learn/walk/', sources: ['GME-990001'],
  status: 'posted', note_url: 'https://note.com/example/n/n0000', drafted_at: '2026-12-05', posted_at: '2026-12-06', updated_at: null, corrections: [], ...o,
});
const ledger = (entries: NoteLedgerEntry[]): NoteLedger => ({ schema: 'note-ledger/1', entries });

describe('note drafts come from published pages only', () => {
  it('refuses the preview snapshot, unpublished or unapproved pages, retracted studies and studies without a published summary', () => {
    expect(noteTarget(snap({ meta: { channel: 'preview' } as Snapshot['meta'] }), { kind: 'article', id: 'art-walk' })).toEqual({ error: expect.stringMatching(/public snapshot only/) });
    expect(noteTarget(snap(), { kind: 'article', id: 'draft-article' })).toEqual({ error: expect.stringMatching(/not published/) });
    expect(noteTarget(snap({ articles: [asset({ human_approved: false })] }), { kind: 'article', id: 'art-walk' })).toEqual({ error: expect.stringMatching(/not published/) });
    expect(noteTarget(snap({ evidence: [ev({ retracted: true })] }), { kind: 'evidence', id: 'GME-990001' })).toEqual({ error: expect.stringMatching(/retracted/) });
    expect(noteTarget(snap({ evidence: [ev({ summary: null })] }), { kind: 'evidence', id: 'GME-990001' })).toEqual({ error: expect.stringMatching(/no published summary/) });
  });

  it('writes the page as Markdown with the version, update date, permanent URL, sources, rights and the medical-advice notice', () => {
    const t = noteTarget(snap(), { kind: 'article', id: 'art-walk' });
    if ('error' in t) throw new Error(t.error);
    const md = noteMarkdown(t, 'https://example.org');
    expect(md).toContain('# 【模式】歩く習慣の記事');
    expect(md).toContain('## 最初の見出し');
    expect(md).toContain('- 項目A');
    expect(md).toContain('\\# 行頭の記号を含む段落');
    expect(md).toContain('（第2版、2026年12月4日更新）');
    expect(md).toContain('https://example.org/learn/walk/');
    expect(md).toContain('A Author, B Author, C Author, et al. Specimen trial of walking. Spec J 2026. doi:10.5555/gm-specimen.1 https://doi.org/10.5555/gm-specimen.1');
    expect(md).toContain('老年医学マガジンの利用条件は原著には及びません');
    expect(md).toContain('医学的助言ではありません');
    expect(md).not.toMatch(/CC BY/);
  });

  it('does not copy concept pages (criteria tables and figures belong to the sources); it links to the site', () => {
    const t = noteTarget(snap(), { kind: 'concept', id: 'concept-x' });
    if ('error' in t) throw new Error(t.error);
    const md = noteMarkdown(t, 'https://example.org');
    expect(t.linkOnly).toBe(true);
    expect(md).toContain('基準表と図は原典の権利のため、ここには転載しません');
    expect(md).toContain('模式の原典（第1版）');
    expect(md).toContain('https://example.org/reference/specimen/');
  });

  it('the CLI writes the draft and its management record outside the repository and nothing for an unpublished page', () => {
    const out = mkdtempSync(join(tmpdir(), 'gm-note-'));
    const r = draft(snap(), ['article:art-walk', '--out', out], '2026-12-07');
    expect(r.files.map((f) => f.replace(out, ''))).toEqual(['/article-art-walk-v2.md', '/article-art-walk-v2.meta.json']);
    const meta = JSON.parse(readFileSync(r.files[1]!, 'utf8'));
    expect(meta).toMatchObject({ schema: 'note-draft/1', version_no: 2, site_url: expect.stringMatching(/\/learn\/walk\/$/), ledger_entry: { note_id: 'article-art-walk', status: 'draft', note_url: null, drafted_at: '2026-12-07', sources: ['GME-990001'] } });
    expect(ledgerShapeErrors(ledger([meta.ledger_entry]))).toEqual([]);
    const empty = mkdtempSync(join(tmpdir(), 'gm-note-'));
    expect(() => draft(snap(), ['article:draft-article', '--out', empty])).toThrow(/Nothing was written/);
    expect(readdirSync(empty)).toEqual([]);
    expect(() => parseRef('article:../x')).toThrow(/article:<asset id>/);
  });

  it('the repository boundary check refuses committed note drafts and the default draft folder', () => {
    expect(checkFile('docs/n.meta.json', '{ "schema": "note-draft/1" }').map((v) => v.rule)).toContain('note-draft-tracked');
    expect(checkFile('private-note-drafts/a.md', 'x').map((v) => v.rule)).toContain('private-output-tracked');
  });
});

describe('note ledger: versions, sources, URLs and correction targets', () => {
  it('reports what to fix on note when the site is revised, moved, re-sourced, retracted or taken down', () => {
    const rows = noteStatus(ledger([
      entry(),
      entry({ note_id: 'old-version', version_no: 1 }),
      entry({ note_id: 'moved', site_path: '/learn/old/' }),
      entry({ note_id: 'resourced', sources: ['GME-990002'] }),
      entry({ note_id: 'retracted', ref: { kind: 'evidence', id: 'GME-990001' }, site_path: '/evidence/GME-990001/', version_no: 1 }),
      entry({ note_id: 'gone', ref: { kind: 'article', id: 'art-gone' } }),
      entry({ note_id: 'draft-old', status: 'draft', note_url: null, posted_at: null, version_no: 1 }),
      entry({ note_id: 'withdrawn', ref: { kind: 'article', id: 'art-gone' }, status: 'withdrawn' }),
    ]), snap({ evidence: [ev({ retracted: true })] }));
    const by = Object.fromEntries(rows.map((r) => [r.entry.note_id, r]));
    expect(by['article-art-walk']!.actions).toEqual(['出典の研究 GME-990001 が撤回された：note に撤回の注記を加え、本文の該当箇所を見直す']);
    expect(by['old-version']!.actions.join()).toMatch(/第2版に改訂：note の本文を更新/);
    expect(by['moved']!.actions.join()).toMatch(/URL が \/learn\/walk\/ に変わった/);
    expect(by['resourced']!.actions.join()).toMatch(/出典が変わった/);
    expect(by['retracted']!).toMatchObject({ siteState: 'retracted' });
    expect(by['retracted']!.actions.join()).toMatch(/撤回の注記/);
    expect(by['gone']!.actions.join()).toMatch(/取り下げ、台帳を withdrawn/);
    expect(by['draft-old']!.actions.join()).toMatch(/下書きを作り直す/);
    expect(by['withdrawn']!.actions).toEqual([]);
  });

  it('flags a note post or draft whose cited study was retracted, as an action and not as a ledger error', () => {
    const l = ledger([entry(), entry({ note_id: 'walk-draft', status: 'draft', note_url: null, posted_at: null })]);
    const s = snap({ evidence: [ev({ retracted: true })] });
    const rows = noteStatus(l, s);
    expect(rows[0]!).toMatchObject({ siteState: 'published' });
    expect(rows[0]!.actions.join()).toMatch(/GME-990001 が撤回された：note に撤回の注記/);
    expect(rows[1]!.actions.join()).toMatch(/GME-990001 が撤回された：下書きを作り直すか破棄する/);
    expect(ledgerErrors(l, s)).toEqual([]);
    expect(noteStatus(l, snap())[0]!.actions).toEqual([]);
  });

  it('rejects malformed rows and rows the public repository must not hold', () => {
    expect(ledgerShapeErrors({ schema: 'x' })).toHaveLength(1);
    const bad = ledgerShapeErrors(ledger([
      entry({ status: 'draft' }),
      entry({ note_id: 'bbb', note_url: null }),
      entry({ note_id: 'bbb', posted_at: null }),
      entry({ note_id: 'Bad Id', site_path: 'learn/walk', drafted_at: '12/07' }),
    ])).join('\n');
    expect(bad).toMatch(/a draft has note_url null/);
    expect(bad).toMatch(/needs note_url/);
    expect(bad).toMatch(/note_id repeats bbb/);
    expect(bad).toMatch(/needs posted_at/);
    expect(bad).toMatch(/note_id must be/);
    expect(bad).toMatch(/site_path must be/);
    expect(bad).toMatch(/drafted_at must be/);
    // 改訂は対応であって誤りではない。公開していないページの下書き・投稿は誤り
    expect(ledgerErrors(ledger([entry({ version_no: 1 })]), snap())).toEqual([]);
    expect(ledgerErrors(ledger([entry({ status: 'draft', note_url: null, posted_at: null, ref: { kind: 'article', id: 'draft-article' } })]), snap()).join()).toMatch(/not_published on the site/);
  });

  it('the committed ledger is well formed and consistent with the committed public snapshot', () => {
    const pub = JSON.parse(readFileSync(PUBLISHED_PUBLIC_SNAPSHOT, 'utf8')) as Snapshot;
    expect(ledgerErrors(readLedger(), pub)).toEqual([]);
  });
});
