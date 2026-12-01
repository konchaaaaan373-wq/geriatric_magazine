import { describe, expect, it } from 'vitest';
import { checkProvenance, numbersIn, type AbstractRecord } from '../../scripts/check-draft-provenance.ts';
import type { ClinicalEvidence } from '../../pipeline/import/work-types.ts';

// 模式データ（実在の研究ではない）
const abstracts: Record<string, AbstractRecord> = {
  '1': { title: 'A synthetic trial of walking', abstract: [
    { label: 'Methods', text: 'We randomised 1,204 synthetic participants aged 70 years or older.' },
    { label: 'Results', text: 'The mean difference was 0·85 points (95% CI 0.44 to 1.26); risk ratio 0.93 (95% CI 0.66−1.19).' },
  ] },
};
const entry = (patch: Partial<ClinicalEvidence> = {}): ClinicalEvidence => ({
  evidence_id: 'ev-1', identifiers: { pmid: '1' }, population: { sample_size: 1204 },
  research_question: '問い', scientific_importance: '意義', interpretation: '解釈', applicability_to_older_adults: '適用', practice_boundary: '境界',
  bias_and_limitations: ['限界'], pico: { population: '対象', intervention: '介入', comparator: '対照', outcomes: ['x'] },
  metrics: [
    { label: '差', measure: 'MD', estimate: 0.85, ci95: [0.44, 1.26], source_locator: 'Abstract / Results' },
    { label: '比', measure: 'RR', estimate: 0.93, ci95: [0.66, 1.19], source_locator: 'Abstract / Results' },
  ],
  ...patch,
} as unknown as ClinicalEvidence);

describe('numbersIn', () => {
  it('normalises thousands separators, middle-dot decimals and minus signs', () => {
    expect(numbersIn('1,204 people; 0·85; −2.02')).toEqual([1204, 0.85, -2.02]);
    expect(numbersIn('206\u2008693 and 12\u00a0345 participants')).toEqual([206693, 12345]);
    expect(numbersIn('ages 70 100 years')).toEqual([70, 100]); // 普通の空白は桁区切りにしない
  });
});

describe('checkProvenance', () => {
  it('passes when every number appears in the abstract and locators name real sections', () => {
    expect(checkProvenance([entry()], abstracts)).toEqual([]);
  });
  it('flags computed or rounded numbers, unknown sections and copied English text', () => {
    const bad = entry({
      population: { sample_size: 1200 } as ClinicalEvidence['population'],
      metrics: [{ label: '差', measure: 'MD', estimate: 0.9, ci95: [0.44, 1.26], source_locator: 'Abstract / Main results' }] as ClinicalEvidence['metrics'],
      interpretation: 'We randomised 1,204 synthetic participants aged 70 years or older.',
    });
    const rules = checkProvenance([bad], abstracts).map((i) => `${i.rule}:${i.detail}`);
    expect(rules).toContain('number-not-in-abstract:sample_size 1200');
    expect(rules.some((r) => r.startsWith('number-not-in-abstract:差: estimate 0.9'))).toBe(true);
    expect(rules.some((r) => r.startsWith('unknown-locator'))).toBe(true);
    expect(rules.some((r) => r.startsWith('copied-text'))).toBe(true);
  });
  it('reports a draft whose abstract was not provided', () => {
    expect(checkProvenance([entry({ identifiers: { pmid: '2' } } as Partial<ClinicalEvidence>)], abstracts)[0]!.rule).toBe('missing-abstract');
  });
});

describe('drafts:prepare helpers', async () => {
  const { abstractsFromXml, assertPrivateOutDir } = await import('../../pipeline/drafts-prepare.ts');
  it('extracts labelled abstract sections, decoding entities and inline tags', () => {
    const x = '<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID Version="1">123</PMID><Article><ArticleTitle>Effect of <i>exercise</i> &amp; diet</ArticleTitle>'
      + '<Abstract><AbstractText Label="METHODS">We randomised 1&#160;204 adults.</AbstractText><AbstractText Label="RESULTS">RR 0.86 (95% CI 0.75&#x2013;0.89)</AbstractText></Abstract>'
      + '<PublicationTypeList><PublicationType UI="D1">Randomized Controlled Trial</PublicationType></PublicationTypeList></Article></MedlineCitation></PubmedArticle></PubmedArticleSet>';
    expect(abstractsFromXml(x)['123']).toEqual({
      title: 'Effect of exercise & diet',
      abstract: [{ label: 'METHODS', text: 'We randomised 1 204 adults.' }, { label: 'RESULTS', text: 'RR 0.86 (95% CI 0.75–0.89)' }],
      publication_types: ['Randomized Controlled Trial'],
    });
  });
  it('writes only outside the repository or under the git-ignored private-reference/', () => {
    expect(() => assertPrivateOutDir('data/drafts')).toThrow(/リポジトリの外/);
    expect(() => assertPrivateOutDir('.')).toThrow(/リポジトリの外/);
    expect(assertPrivateOutDir('private-reference/drafts')).toMatch(/private-reference\/drafts$/);
    expect(assertPrivateOutDir('/tmp/x-drafts')).toBe('/tmp/x-drafts');
  });
});
