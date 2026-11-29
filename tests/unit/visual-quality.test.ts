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
  expect(primarySource(['32453368', '10.1001/jama.2020.4871'])).toEqual({ label: '原著（DOI）', href: 'https://doi.org/10.1001/jama.2020.4871' });
  expect(primarySource(['32453368'])?.href).toBe('https://pubmed.ncbi.nlm.nih.gov/32453368/');
  expect(primarySource(['javascript:alert(1)', 'https://example.test', '../secret'])).toBeNull();
});
