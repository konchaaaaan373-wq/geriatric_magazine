import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { designSpecimen } from '../../scripts/design-specimen.ts';
import { primarySource } from '../../src/lib/source-link.ts';
import { verifyPublicSnapshot } from '../../pipeline/published-snapshot.ts';

it('isolates design data from real sources, human approvals and the public gate', () => {
  const s = designSpecimen();
  expect(s.meta.channel).toBe('preview');
  expect(s.evidence.every((e) => e.evidence_id.startsWith('SPECIMEN-') && e.identifiers.length === 0 && !e.summary?.human_approved)).toBe(true);
  expect(s.articles.every((a) => !a.human_approved && a.editorial_status === 'draft')).toBe(true);
  expect(verifyPublicSnapshot(s).some((p) => p.rule === 'channel')).toBe(true);
  const publicText = readFileSync(new URL('../../data/published/public/snapshot.json', import.meta.url), 'utf8');
  expect(publicText).not.toContain('SPECIMEN-');
});

it('offers DOI or PubMed links from identifiers without accepting arbitrary URLs', () => {
  expect(primarySource([{ type: 'pmid', value: '32453368' }, { type: 'doi', value: '10.1001/jama.2020.4871' }])).toEqual({ label: '原著（DOI）', href: 'https://doi.org/10.1001/jama.2020.4871' });
  expect(primarySource([{ type: 'pmid', value: '32453368' }])?.href).toBe('https://pubmed.ncbi.nlm.nih.gov/32453368/');
  expect(primarySource([{ type: 'doi', value: 'javascript:alert(1)' }, { type: 'pmid', value: '../secret' }])).toBeNull();
  expect(primarySource([{ type: 'isrctn', value: '32453368' }, { type: 'other', value: '10.1001/jama.2020.4871' }])).toBeNull();
  // 模式データ（架空の PMID・試験用 DOI。ADR-0016）は存在しない原典へリンクしない
  expect(primarySource([{ type: 'pmid', value: '99900002' }, { type: 'doi', value: '10.5555/gm-specimen.2' }])).toBeNull();
  expect(primarySource([{ type: 'pmid', value: '99900002' }])).toBeNull();
});
