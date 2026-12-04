import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildExport, dataExportEnabled, evidenceRecords, toCsv, type DataPolicy } from '../../src/lib/data-export';
import { verifyPublicBuild } from '../../scripts/verify-public-build.ts';
import { sha256 } from '../../pipeline/hash.ts';
import type { EvidenceView, Snapshot } from '../../pipeline/snapshot-types';

// 模式データ（実在の研究ではない）
const ev = (id: string, o: Partial<EvidenceView> = {}): EvidenceView => ({
  evidence_id: id, document_type: 'journal_article', design: { code: 'rct', label_ja: 'ランダム化比較試験', basis: 'x' },
  title_original: `Sample, "quoted" title ${id}`, title_ja: null, journal: 'Sample J', journal_abbr: null, volume: '1', issue: null, pages: null,
  authors: ['A B', 'C D'], author_count: 2, pub_date: { iso: '2025-03-01', precision: 'month' }, epub_date: null, languages: [], publication_types: [],
  identifiers: [{ type: 'doi', value: '10.0000/x', url: null }, { type: 'pmid', value: '1', url: null }], topics: ['frailty'],
  fields: {
    sample_size: { value: '120', human_verified: true } as never,
    followup: { value: '12か月', human_verified: false } as never,
  },
  outcomes: [], assessments: [], summary: null, card: { version_no: 1, human_approved: true, editorial_status: 'published' as never },
  related_articles: [], listed_at: '2026-11-20T00:00:00.000Z', integrity: [], retracted: false, notice_open: false, source_id: 's', retrieved_at: '', record_version_hash: 'h',
  ...o,
} as EvidenceView);

const body = (evidence: EvidenceView[]) => ({ evidence, topics: [{ topic_id: 'frailty', name_ja: 'フレイル', name_en: null, evidence_ids: evidence.map((e) => e.evidence_id), article_ids: [] }] as never, articles: [], concepts: [], concept_sources: [], perspectives: [], internal: null });
const snapOf = (evidence: EvidenceView[], channel: 'public' | 'preview' = 'public'): Snapshot => {
  const b = body(evidence);
  return { meta: { schema_version: 1, channel, generated_at: '2026-12-04T00:00:00.000Z', content_hash: sha256(b), counts: { evidence: evidence.length, topics: 1, articles: 0 } }, ...b } as Snapshot;
};
const url = (p: string) => `https://example.test${p}`;
const noLicense: DataPolicy = { license: null, attribution: '老年医学マガジン編集部' };
const licensed: DataPolicy = { license: { id: 'X', name: 'X', url: 'https://example.test/license' }, attribution: '老年医学マガジン編集部' };

describe('data export', () => {
  it('is off in the public build until a license is decided', () => {
    expect(dataExportEnabled(false, noLicense)).toBe(false);
    expect(dataExportEnabled(true, noLicense)).toBe(true);
    expect(dataExportEnabled(false, licensed)).toBe(true);
  });
  it('public: only approved, non-retracted studies and only verified values', () => {
    const snap = snapOf([ev('GME-000001'), ev('GME-000002', { card: null }), ev('GME-000003', { retracted: true })]);
    const rows = evidenceRecords(snap, url);
    expect(rows.map((r) => r.evidence_id)).toEqual(['GME-000001']);
    expect(rows[0]).toMatchObject({ sample_size: '120', sample_size_verified: true, followup: null, followup_verified: null, pub_date: '2025-03', doi: '10.0000/x', url: 'https://example.test/evidence/GME-000001/' });
  });
  it('preview keeps unverified values with their flag', () => {
    const rows = evidenceRecords(snapOf([ev('GME-000001')], 'preview'), url);
    expect(rows[0]).toMatchObject({ followup: '12か月', followup_verified: false });
  });
  it('every file carries the snapshot version', () => {
    const snap = snapOf([ev('GME-000001')]);
    const out = buildExport(snap, licensed, url);
    for (const f of ['index.json', 'evidence.json', 'topics.json'] as const) {
      const meta = JSON.parse(out[f].body).meta;
      expect(meta).toMatchObject({ content_hash: snap.meta.content_hash, generated_at: snap.meta.generated_at, channel: 'public', license: licensed.license });
    }
  });
  it('writes RFC 4180 CSV with a BOM', () => {
    const csv = toCsv([{ a: 'x,y', b: 'say "hi"', c: ['p', 'q'], d: null }], ['a', 'b', 'c', 'd']);
    expect(csv).toBe('﻿a,b,c,d\r\n"x,y","say ""hi""",p; q,\r\n');
  });
});

describe('leak check for /data/', () => {
  const dist = (files: Record<string, string>) => {
    const d = mkdtempSync(join(tmpdir(), 'gm-data-'));
    for (const [p, c] of Object.entries({ 'robots.txt': 'User-agent: *\nDisallow: /\n', ...files })) {
      mkdirSync(join(d, p, '..'), { recursive: true });
      writeFileSync(join(d, p), c);
    }
    return d;
  };
  // 公開スナップショットは照合済みの項目だけ（verifyPublicSnapshot が確かめる）
  const verifiedOnly = { fields: { sample_size: { value: '120', human_verified: true } as never } };
  const snap = snapOf([ev('GME-000001', verifiedOnly)]);
  const files = (s: Snapshot, p: DataPolicy) => Object.fromEntries(Object.entries(buildExport(s, p, url)).map(([k, v]) => [`data/${k}`, v.body]));
  it('fails when /data/ exists without a license', () => {
    expect(verifyPublicBuild(dist(files(snap, noLicense)), snap, false, noLicense).map((v) => v.rule)).toContain('data-without-license');
  });
  it('passes with a license and the same version', () => {
    expect(verifyPublicBuild(dist(files(snap, licensed)), snap, false, licensed)).toEqual([]);
  });
  it('fails on a stale version or a preview export', () => {
    const other = snapOf([ev('GME-000001', { ...verifiedOnly, title_original: 'changed' })]);
    expect(verifyPublicBuild(dist(files(other, licensed)), snap, false, licensed).map((v) => v.rule)).toContain('data-version');
    const pre = snapOf([ev('GME-000001')], 'preview');
    expect(verifyPublicBuild(dist(files(pre, licensed)), snap, false, licensed).map((v) => v.rule)).toEqual(expect.arrayContaining(['data-channel', 'data-unverified']));
  });
});
