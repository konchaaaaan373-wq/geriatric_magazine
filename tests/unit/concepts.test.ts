import { describe, expect, it } from 'vitest';
import { sha256 } from '../../pipeline/hash.ts';
import { snapshotHashBody, type AssetView, type CriterionView } from '../../pipeline/snapshot-types.ts';
import { selectConcepts, type FullModel } from '../../pipeline/snapshot.ts';
import { conceptOf, referenceBody, sourceIdentifiers } from '../../pipeline/reference/import.ts';
import { referenceMap } from '../../pipeline/review/model.ts';
import { criterionNumberSources } from '../../pipeline/review/concepts.ts';
import { thresholdText } from '../../src/lib/labels.ts';
import { referenceSpecimen } from '../fixtures/reference-specimen.ts';

const crit = (over: Partial<CriterionView> = {}): CriterionView => ({
  criterion_key: 'k', edition: '模式版', role: 'assessment', component: '模式値', population: '模式集団', age: '—', sex: 'all', method: '模式', normalization: '—',
  threshold_kind: 'numeric', comparator: '<=', value: 1, unit: '模式単位', note: null, locator_section: '表1', data_status: 'reported', human_verified: true,
  check_scope: 'primary', source: { evidence_id: 'GME-000001', title: 't', document_type: 'journal_article', identifiers: [], url: null }, ...over,
});
const view = (approved: boolean): AssetView => ({
  asset_id: 'reference-c', asset_kind: 'reference_page', audience: 'professional', slug: 'c', topic_id: null, title: 'c', dek: null, sections: [], extra: {},
  evidence_ids: [], editorial_status: approved ? 'published' : 'draft', human_approved: approved, version_no: 1, created_by_kind: 'ai', updated_at: '', hold_reason: null,
});
function model(criteria: CriterionView[]): FullModel {
  return {
    evidence: [], translations: {}, metadataPublishable: {}, topics: [], internal: {} as FullModel['internal'],
    assets: [{ asset_id: 'reference-c', asset_kind: 'reference_page', audience: 'professional', slug: 'c', topic_id: null, primary_evidence_id: null, concept_id: 'c', editorial_status: 'published', hold_reason: null, current: null, live: null }],
    concepts: [{ concept_id: 'c', name_ja: 'c', name_en: null, taxonomy: 'concept', topic_id: null, aliases: [], sort_order: 1, criteria }],
  };
}

describe('snapshot hash compatibility', () => {
  it('keeps the old content hash when there are no concepts', () => {
    const body = { evidence: [], topics: [], articles: [], internal: null };
    expect(sha256(snapshotHashBody({ ...body, concepts: [] }))).toBe(sha256(body));
    expect(sha256(snapshotHashBody(body))).toBe(sha256(body));
    expect(sha256(snapshotHashBody({ ...body, concepts: [{} as never] }))).not.toBe(sha256(body));
  });
});

describe('selectConcepts', () => {
  it('public: only live pages whose criteria are all human-verified with complete boundaries', () => {
    const live = new Map([['reference-c', view(true)]]);
    expect(selectConcepts(model([crit()]), live, 'public').map((c) => c.concept_id)).toEqual(['c']);
    expect(selectConcepts(model([crit(), crit({ human_verified: false, data_status: 'not_verified' })]), live, 'public')).toEqual([]);
    expect(selectConcepts(model([crit({ unit: null })]), live, 'public')).toEqual([]);
    expect(selectConcepts(model([crit({ threshold_kind: 'categorical', comparator: null, value: null, unit: null })]), live, 'public')).toHaveLength(1);
    expect(selectConcepts(model([crit()]), new Map([['reference-c', view(false)]]), 'public')).toEqual([]);
    expect(selectConcepts(model([]), live, 'public')).toEqual([]);
  });
  it('preview: drafts and unverified rows are kept (with their status)', () => {
    const r = selectConcepts(model([crit({ human_verified: false, data_status: 'not_verified' })]), new Map([['reference-c', view(false)]]), 'preview');
    expect(r[0]!.criteria[0]!.human_verified).toBe(false);
  });
});

describe('work-reference/1 → DB shapes', () => {
  it('derives the concept name from the title and validates optional aliases', () => {
    const p = referenceSpecimen().pages[0]!;
    expect(conceptOf(p).name_ja).toBe('表示見本');
    expect(conceptOf({ ...p, name_ja: '模式概念', aliases: ['略語', ' 略語 '] } as never)).toMatchObject({ name_ja: '模式概念', aliases: ['略語'] });
    expect(() => conceptOf({ ...p, aliases: [''] } as never)).toThrow(/aliases/);
  });
  it('uses PMID/DOI as identifiers and URL only when neither exists', () => {
    const s = referenceSpecimen().sources[0]!;
    expect(sourceIdentifiers(s)).toEqual([{ type: 'url', raw: s.url, normalized: s.url }]);
    expect(sourceIdentifiers({ ...s, pmid: '012345', doi: '10.1000/ABC' }).map((i) => `${i.type}:${i.normalized}`)).toEqual(['pmid:12345', 'doi:10.1000/abc']);
  });
  it('numbers citations in order of use and lists every cited source, criteria included', () => {
    const b = referenceSpecimen();
    const { body, cited } = referenceBody(b, b.pages[0]!);
    expect(cited).toEqual(['specimen-source', 'specimen-source-b']);
    const src = body.find((s) => s.heading === '出典')!.blocks[0]!;
    expect(src.type === 'list' && src.items.length).toBe(2);
    expect(body[0]!.blocks[0]!.type === 'paragraphs' && body[0]!.blocks[0]!.text[0]).toMatch(/\[1\]$/);
  });
  it('maps [n] in the workbench by PMID, then DOI, then registered URL', () => {
    const sections = [{ heading: '出典', blocks: [{ type: 'list' as const, items: [
      'A https://pubmed.ncbi.nlm.nih.gov/123/ https://example.org/a',
      'B https://doi.org/10.1000/xyz https://example.org/b',
      'C https://example.org/c',
    ] }] }];
    const ids = new Map([['pmid:123', 'GME-1'], ['doi:10.1000/xyz', 'GME-2'], ['url:https://example.org/c', 'GME-3']]);
    expect([...referenceMap(sections, ids).entries()]).toEqual([[1, 'GME-1'], [2, 'GME-2'], [3, 'GME-3']]);
  });
});

describe('criteria display and number matching', () => {
  it('shows missing boundaries explicitly instead of guessing', () => {
    expect(thresholdText({ threshold_kind: 'numeric', comparator: '<=', value: 12.5, unit: 'kg' })).toBe('≤ 12.5 kg');
    expect(thresholdText({ threshold_kind: 'numeric', comparator: null, value: 20, unit: null })).toBe('不等号未確認 20（単位未確認）');
    expect(thresholdText({ threshold_kind: 'categorical', comparator: null, value: null, unit: null })).toBe('区分（数値の境界なし）');
  });
  it('offers criterion values as number sources, verified only when a human verified them as reported', () => {
    const base = { criterion_id: 1, concept_id: 'c', criterion_key: 'k', edition: '2019年版', role: 'assessment' as const, component: '模式値', population: '65歳以上', age: '—', sex: 'all',
      method: '模式', normalization: '—', threshold_kind: 'numeric' as const, comparator: '<=' as const, value: 12.5, unit: 'kg', note: null, evidence_id: 'GME-1', locator: {},
      check_scope: 'primary', data_status: 'not_verified', extracted_by_kind: 'ai', verified_by: null, verified_at: null, sort_order: 1, row_hash: 'x' };
    const s = criterionNumberSources([base]);
    expect(s.map((x) => x.value).sort((a, b) => a - b)).toEqual([12.5, 65]); // 年（2019）は主張の数値として扱わない（numbers.ts）
    expect(s.every((x) => !x.verified && x.criterionId === 1)).toBe(true);
    expect(criterionNumberSources([{ ...base, verified_by: 'r', data_status: 'reported' }]).every((x) => x.verified)).toBe(true);
  });
});

describe('primary source links (PR #6)', () => {
  it('offers DOI or PubMed links from identifiers without accepting arbitrary URLs', async () => {
    const { primarySource } = await import('../../src/lib/source-link.ts');
    expect(primarySource([{ type: 'pmid', value: '32453368' }, { type: 'doi', value: '10.1001/jama.2020.4871' }])).toEqual({ label: '原著（DOI）', href: 'https://doi.org/10.1001/jama.2020.4871' });
    expect(primarySource([{ type: 'pmid', value: '32453368' }])?.href).toBe('https://pubmed.ncbi.nlm.nih.gov/32453368/');
    expect(primarySource([{ type: 'doi', value: 'javascript:alert(1)' }, { type: 'pmid', value: '../secret' }])).toBeNull();
    expect(primarySource([{ type: 'isrctn', value: '32453368' }, { type: 'other', value: '10.1001/jama.2020.4871' }])).toBeNull();
  });
});

describe('structured data (U06)', () => {
  it('is emitted only for approved pages, without internal ids or invented reviewers', async () => {
    const { conceptLd, evidenceLd, websiteLd, ldJson } = await import('../../src/lib/structured-data.ts');
    const c = { concept_id: 'c', name_ja: '模式', name_en: 'specimen', taxonomy: 'concept' as const, topic_id: null, aliases: ['別名'], sort_order: 1,
      page: view(true), criteria: [crit({ source: { evidence_id: 'GME-000123', title: '模式出典', document_type: 'report', identifiers: [{ type: 'url', value: 'https://example.org/s', url: null }], url: 'https://example.org/s' } })] };
    const ld = conceptLd(c, 'https://example.org')!;
    expect(ld).toMatchObject({ '@type': 'MedicalWebPage', url: 'https://example.org/concepts/c/', about: { '@type': 'DefinedTerm', name: '模式', alternateName: ['specimen', '別名'] } });
    expect(JSON.stringify(ld)).not.toMatch(/GME-\d{6}|reviewedBy|author|publisher/);
    expect(conceptLd({ ...c, page: view(false) })).toBeNull();
    expect(evidenceLd({ summary: null, retracted: false } as never)).toBeNull();
    expect(websiteLd()).not.toHaveProperty('potentialAction');
    expect(ldJson({ x: '</script><b>' })).not.toContain('</script>');
  });
});

describe('version diff (I05)', () => {
  it('finds changed, added and removed paragraphs with character-level changes', async () => {
    const { charDiff, diffUnits, units, diffSummary } = await import('../../pipeline/review/diff.ts');
    expect(charDiff('高齢者の転倒', '高齢者の転倒予防')).toEqual([{ op: 'same', text: '高齢者の転倒' }, { op: 'add', text: '予防' }]);
    const a = units([{ heading: '定義', blocks: [{ type: 'paragraphs', text: ['第一段落。', '第二段落。'] }] }]);
    const b = units([{ heading: '定義', blocks: [{ type: 'paragraphs', text: ['第一段落を直した。', '第三段落。'] }] }, { heading: '出典', blocks: [{ type: 'list', items: ['A'] }] }]);
    const ops = diffUnits(a, b);
    expect(diffSummary(ops)).toEqual({ changed: 2, added: 2, removed: 0 });
    expect(diffSummary(diffUnits(a, a))).toEqual({ changed: 0, added: 0, removed: 0 });
  });
});

describe('workbench wording', () => {
  it('shows DB blockers in Japanese without losing the ids', async () => {
    const { blockerJa } = await import('../../pipeline/review/render.ts');
    expect(blockerJa('rights not decided by a human: GME-000040')).toBe('利用条件を人が判断していない文献：GME-000040');
    expect(blockerJa('criteria not human-verified as reported: a, b')).toBe('人の照合（記載あり）が済んでいない基準行：a, b');
    expect(blockerJa('something else')).toBe('something else');
  });
});
