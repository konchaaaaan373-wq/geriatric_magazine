import { describe, expect, it } from 'vitest';
import { parseEsummaryDoc } from '../../pipeline/collect/esummary-file.ts';

const doc = {
  uid: '35521829', title: 'Comprehensive Geriatric Assessment for community-dwelling, high-risk, frail, older people.',
  pubdate: '2022 May 6', epubdate: '2022 May 6', source: 'Cochrane Database Syst Rev', fulljournalname: 'The Cochrane database of systematic reviews',
  volume: '5', issue: '5', pages: 'CD012705', lang: ['eng'], pubtype: ['Journal Article', 'Systematic Review'],
  authors: [{ name: 'Briggs R', authtype: 'Author' }, { name: 'Group X', authtype: 'CollectiveName' }],
  articleids: [{ idtype: 'pubmed', value: '35521829' }, { idtype: 'doi', value: '10.1002/14651858.CD012705.pub2' }, { idtype: 'pmc', value: 'PMC9074104' }],
};

// 手動取得ファイル（ESummary 形式）の変換。定期取得の EFetch コネクタは collect-connectors.test.ts
describe('parseEsummaryDoc', () => {
  it('keeps bibliographic fields only and normalizes identifiers', () => {
    const r = parseEsummaryDoc(doc, '2026-11-28T00:00:00Z', ['cga']);
    expect(r.identifiers.map((i) => `${i.type}:${i.normalized}`)).toEqual(['pmid:35521829', 'doi:10.1002/14651858.cd012705.pub2', 'pmcid:PMC9074104']);
    expect(r.languages).toEqual(['en']);
    expect(r.authors).toEqual(['Briggs R']);
    expect(r.pubDate).toEqual({ iso: '2022-05-06', precision: 'day' });
    expect(Object.keys(r)).not.toContain('abstract');
  });
  it('rejects records without uid/title', () => {
    expect(() => parseEsummaryDoc({ ...doc, title: '' }, 'x')).toThrow(/uid\/title/);
  });
});
