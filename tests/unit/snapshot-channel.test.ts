import { describe, expect, it } from 'vitest';
import { selectForChannel, type AssetModel, type FullModel, type VersionModel } from '../../pipeline/snapshot.ts';
import type { FieldView, OutcomeView } from '../../pipeline/snapshot-types.ts';

const v = (title: string, evidence_ids: string[] = []): VersionModel => ({
  version_no: 1, title, dek: null, body: { sections: [], extra: {} }, evidence_ids, created_by_kind: 'ai', created_at: '2026-11-28T00:00:00Z',
});
const field = (human_verified: boolean): FieldView => ({ value: 'x', data_status: 'reported', statement_kind: 'fact', derived_from: null, human_verified });
const outcome = (human_verified: boolean): OutcomeView => ({
  name: 'o', comparison: null, population: null, timepoint: null, measure: 'RR', value: 1, ci_low: 0.9, ci_high: 1.1, ci_level: 0.95, ci_sided: 'two_sided', ci_lower_unbounded: false, ci_upper_unbounded: false,
  unit: null, absolute_effect: null, adjusted: null, data_status: 'reported', human_verified,
  locator: { section: 'Table 2', source_url: 'https://example.org/x', note: '抽出時のAIメモ', scope: 'abstract' },
});
const ev = (id: string, retracted = false, source_id = 'DB-PUBMED', notice_open = false) => ({
  evidence_id: id, document_type: 'journal_article', design: { code: 'rct', label_ja: 'ランダム化比較試験', basis: 'PubMed publication type（原文未照合）' }, title_original: `T ${id}`, journal: 'J', journal_abbr: 'J', volume: null, issue: null, pages: null,
  authors: [], author_count: null, pub_date: { iso: '2024-01-01', precision: 'day' as const }, epub_date: null, languages: ['en'], publication_types: [], identifiers: [],
  topics: ['cga'], fields: { population: field(true), limitations: field(false), study_design: field(false) }, outcomes: [outcome(true), outcome(false)], assessments: [], integrity: [], retracted, notice_open,
  source_id, retrieved_at: '2026-11-28T00:00:00Z', record_version_hash: 'h',
});
const asset = (o: Partial<AssetModel> & Pick<AssetModel, 'asset_id' | 'asset_kind'>): AssetModel => ({
  audience: 'public', slug: o.asset_id, topic_id: 'cga', primary_evidence_id: null, editorial_status: 'draft', hold_reason: null, current: null, live: null, ...o,
});

const model: FullModel = {
  evidence: [ev('GME-000001'), ev('GME-000002'), ev('GME-000003', true), ev('GME-000004', false, 'DB-NOPUB'), ev('GME-000005', false, 'DB-PUBMED', true)],
  metadataPublishable: { 'DB-PUBMED': true, 'DB-NOPUB': false },
  translations: { 'GME-000001': { text: 'AI訳', status: 'ai_draft' }, 'GME-000002': { text: '確認訳', status: 'verified' } },
  topics: [{ topic_id: 'cga', name_ja: 'CGA', name_en: null, sort_order: 1 }],
  referenceSources: [],
  assets: [
    // GME-000001: 公開中の要約（current は未承認の新版、live は旧承認版）
    asset({ asset_id: 's1', asset_kind: 'evidence_summary', primary_evidence_id: 'GME-000001', editorial_status: 'draft', current: v('新版・未承認'), live: v('承認済み旧版') }),
    // GME-000002: 要約は下書きのみ
    asset({ asset_id: 's2', asset_kind: 'evidence_summary', primary_evidence_id: 'GME-000002', current: v('下書き要約') }),
    // GME-000003: 撤回（live があっても public に出さない）
    asset({ asset_id: 's3', asset_kind: 'evidence_summary', primary_evidence_id: 'GME-000003', editorial_status: 'published', current: v('撤回研究'), live: v('撤回研究') }),
    // GME-000004: 承認済み要約があるが、情報源が書誌の公開を認めていない
    asset({ asset_id: 's4', asset_kind: 'evidence_summary', primary_evidence_id: 'GME-000004', editorial_status: 'published', current: v('非公開情報源'), live: v('非公開情報源') }),
    // GME-000005: 承認済み要約があるが、訂正通知の候補が裁定待ち
    asset({ asset_id: 's5', asset_kind: 'evidence_summary', primary_evidence_id: 'GME-000005', editorial_status: 'published', current: v('訂正裁定待ち'), live: v('訂正裁定待ち') }),
    asset({ asset_id: 'a-live', asset_kind: 'article', editorial_status: 'published', current: v('公開記事', ['GME-000001', 'GME-000002']), live: v('公開記事', ['GME-000001', 'GME-000002']) }),
    asset({ asset_id: 'a-draft', asset_kind: 'article', current: v('下書き記事') }),
    asset({ asset_id: 'a-excluded', asset_kind: 'article', editorial_status: 'excluded', current: v('除外記事') }),
    asset({ asset_id: 'a-hold', asset_kind: 'article', editorial_status: 'needs_recheck', hold_reason: 'retraction', current: v('保留記事') }),
    asset({ asset_id: 'tp', asset_kind: 'topic_page', audience: 'professional', current: v('テーマ下書き') }),
  ],
  internal: { review_queue: [], ingestion_runs: [], source_state: [], sources: [], integrity_events: [], identity_conflicts: 0, ai_runs: [] },
};

describe('public channel never contains unapproved material', () => {
  const pub = selectForChannel(model, 'public', 'T');
  it('only evidence with a live summary and not retracted', () => {
    expect(pub.evidence.map((e) => e.evidence_id)).toEqual(['GME-000001']);
  });
  it('shows the approved (live) version, not the newer draft', () => {
    expect(pub.evidence[0]!.summary!.title).toBe('承認済み旧版');
    expect(pub.evidence[0]!.summary!.human_approved).toBe(true);
    expect(JSON.stringify(pub)).not.toContain('新版・未承認');
  });
  it('excludes evidence with an unresolved correction/retraction notice', () => {
    expect(JSON.stringify(pub)).not.toContain('訂正裁定待ち');
  });
  it('excludes evidence whose source does not permit publishing metadata', () => {
    expect(pub.evidence.map((e) => e.evidence_id)).not.toContain('GME-000004');
  });
  it('drops unverified fields, outcomes, AI translations and an unverified design label', () => {
    const e = pub.evidence[0]!;
    expect(Object.keys(e.fields)).toEqual(['population']);
    expect(e.design).toBeNull();
    expect(e.outcomes).toHaveLength(1);
    // 公開版の原文位置は人が照合した位置と出典 URL だけ（抽出時の AI メモは出さない）
    expect(e.outcomes[0]!.locator).toEqual({ section: 'Table 2', source_url: 'https://example.org/x' });
    expect(e.title_ja).toBeNull();
  });
  it('only live articles, with evidence links pruned to public evidence', () => {
    expect(pub.articles.map((a) => a.asset_id)).toEqual(['a-live']);
    expect(pub.articles[0]!.evidence_ids).toEqual(['GME-000001']);
  });
  it('no draft topic page and no internal view', () => {
    expect(pub.topics[0]!.page).toBeNull();
    expect(pub.internal).toBeNull();
    const s = JSON.stringify(pub);
    for (const word of ['下書き要約', '下書き記事', '除外記事', '保留記事', 'テーマ下書き', '撤回研究']) expect(s).not.toContain(word);
  });
  it('content hash is stable across generation times', () => {
    expect(selectForChannel(model, 'public', 'other').meta.content_hash).toBe(pub.meta.content_hash);
  });
});

describe('preview channel labels drafts and excludes excluded', () => {
  const pre = selectForChannel(model, 'preview', 'T');
  it('includes drafts with their real status, never as approved', () => {
    const s2 = pre.evidence.find((e) => e.evidence_id === 'GME-000002')!;
    expect(s2.summary!.human_approved).toBe(false);
    expect(s2.summary!.editorial_status).toBe('draft');
    expect(pre.evidence.find((e) => e.evidence_id === 'GME-000001')!.summary!.title).toBe('新版・未承認');
  });
  it('excluded assets are not shown; held assets keep their reason', () => {
    expect(pre.articles.map((a) => a.asset_id)).not.toContain('a-excluded');
    expect(pre.articles.find((a) => a.asset_id === 'a-hold')!.hold_reason).toBe('retraction');
  });
  it('keeps the provisional design label and non-publishable sources in preview', () => {
    expect(pre.evidence.find((e) => e.evidence_id === 'GME-000001')!.design?.code).toBe('rct');
    expect(pre.evidence.map((e) => e.evidence_id)).toContain('GME-000004');
  });
  it('carries AI translations marked as drafts and the internal view', () => {
    expect(pre.evidence.find((e) => e.evidence_id === 'GME-000001')!.title_ja).toEqual({ text: 'AI訳', status: 'ai_draft' });
    expect(pre.internal).not.toBeNull();
  });
});

describe('listed_at (掲載日、docs/design/site-definition.md §4)', () => {
  const pubAt = (...ts: string[]) => ts.map((published_at, i) => ({ version_no: i + 1, published_at }));
  const m: FullModel = {
    ...model,
    evidence: [ev('GME-000001'), ev('GME-000002'), ev('GME-000006')],
    assets: [
      // 書誌カードが先に公開され、後から要約が公開された研究：最初の公開（カード）の日時
      asset({ asset_id: 'card1', asset_kind: 'evidence_card', primary_evidence_id: 'GME-000001', editorial_status: 'published', current: v('カード'), live: v('カード'), revisions: pubAt('2026-11-02T01:00:00.000Z') }),
      asset({ asset_id: 's1', asset_kind: 'evidence_summary', primary_evidence_id: 'GME-000001', editorial_status: 'published', current: v('要約'), live: v('要約'), revisions: pubAt('2026-11-20T01:00:00.000Z', '2026-11-25T01:00:00.000Z') }),
      // 要約だけ。改訂（第2版）しても掲載日は第1版の公開のまま
      asset({ asset_id: 's6', asset_kind: 'evidence_summary', primary_evidence_id: 'GME-000006', editorial_status: 'published', current: v('要約6'), live: v('要約6'), revisions: pubAt('2026-11-10T01:00:00.000Z', '2026-11-30T01:00:00.000Z') }),
      // 下書きだけ：掲載日なし
      asset({ asset_id: 's2', asset_kind: 'evidence_summary', primary_evidence_id: 'GME-000002', current: v('下書き') }),
    ],
  };
  it('is the first publication of the summary or the card, whichever came first', () => {
    const pub = selectForChannel(m, 'public', 'T');
    expect(Object.fromEntries(pub.evidence.map((e) => [e.evidence_id, e.listed_at]))).toEqual({ 'GME-000001': '2026-11-02T01:00:00.000Z', 'GME-000006': '2026-11-10T01:00:00.000Z' });
  });
  it('is the same in preview, and absent for studies never published', () => {
    const pre = selectForChannel(m, 'preview', 'T');
    const by = Object.fromEntries(pre.evidence.map((e) => [e.evidence_id, e.listed_at]));
    expect(by['GME-000001']).toBe('2026-11-02T01:00:00.000Z');
    expect(by['GME-000002']).toBeNull();
  });
});
