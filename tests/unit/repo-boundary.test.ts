import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { checkFile, realIdentifiers, verifyRepoBoundary } from '../../scripts/verify-repo-boundary.ts';

describe('repository boundary (I07)', () => {
  it('the current repository passes', () => {
    expect(verifyRepoBoundary()).toEqual([]);
  });
  it('detects private reference bundles, private outputs, dumps, env files and secrets', () => {
    const rules = (f: string, t: string | null) => checkFile(f, t).map((v) => v.rule);
    expect(rules('data/reference.json', '{"schema_version": "work-reference/1"}')).toEqual(['private-reference-bundle']);
    expect(rules('tests/fixtures/x.json', '{"schema_version": "work-reference/1"}')).toEqual([]);
    expect(rules('private-reference/a.html', '')).toEqual(['private-output-tracked']);
    expect(rules('specimen-out/public/snapshot.json', '{}')).toEqual(['private-output-tracked']);
    expect(rules('backups/gm.dump', null)).toEqual(['private-output-tracked', 'db-dump-tracked']);
    expect(rules('.env', 'X=1')).toEqual(['env-tracked']);
    expect(rules('src/x.ts', 'const u = "postgres://app:s3cret@db.example.com/prod"')).toEqual(['secret-like']);
    expect(rules('.env.example', 'DATABASE_URL=postgres://postgres@127.0.0.1:5433/gm_dev')).toEqual([]);
    expect(rules('.github/workflows/ci.yml', 'DATABASE_URL: postgres://postgres:postgres@127.0.0.1:5432/gm_test')).toEqual([]);
    expect(rules('src/x.ts', 'key: sk-ant-abcdefghijklmnop')).toEqual(['secret-like']);
  });

  // PUB-01（2026-12-02）：未監修の実研究20件・記事6本が data/work-import/ にあっても違反0件だった見逃しの回帰試験（ADR-0016）
  describe('unreviewed study and article drafts stay out of the public repository', () => {
    const rules = (f: string, t: string | null) => checkFile(f, t).map((v) => v.rule);
    const realDraft = JSON.stringify([{ schema_version: 'work-clinical/1', evidence_id: 'ev-28898390', identifiers: { pmid: '28898390', doi: '10.1002/14651858.CD006211.pub3' } }]);
    const specimenDraft = JSON.stringify([{ schema_version: 'work-clinical/1', evidence_id: 'ev-99900001', identifiers: { pmid: '99900001', doi: '10.5555/gm-specimen.1' } }]);
    const quality = (pmid: string) => JSON.stringify({ schema_version: 'work-quality/1', evidence: [{ pmid }] });

    it('rejects the former layout (real drafts, self-verification and articles under data/work-import/)', () => {
      expect(rules('data/work-import/clinical-evidence.json', realDraft)).toEqual(['private-output-tracked', 'unreviewed-clinical-draft']);
      expect(rules('data/work-import/quality-review.json', quality('28898390'))).toEqual(['private-output-tracked', 'unreviewed-clinical-draft']);
      expect(rules('data/work-import/article-manifest.json', '[]')).toEqual(['private-output-tracked', 'unreviewed-article-draft']);
      expect(rules('data/work-import/articles/public/a.md', '# 記事')).toEqual(['private-output-tracked', 'unreviewed-article-draft']);
      expect(rules('private-work-import/clinical-evidence.json', null)).toEqual(['private-output-tracked']);
    });
    it('rejects drafts anywhere else in the repository, whatever the folder is called', () => {
      expect(rules('data/seed/drafts.json', realDraft)).toEqual(['unreviewed-clinical-draft']);
      expect(rules('docs/work/handoff.json', quality('28898390'))).toEqual(['unreviewed-clinical-draft']);
      expect(rules('data/handoff/article-manifest.json', '[]')).toEqual(['unreviewed-article-draft']);
      expect(rules('data/handoff/articles/clinician/a.md', '# 記事')).toEqual(['unreviewed-article-draft']);
    });
    it('rejects a real study placed in the specimen folders, and an unmarked specimen document', () => {
      expect(rules('data/specimen/work-import/clinical-evidence.json', realDraft)).toEqual(['real-study-in-specimen']);
      expect(rules('tests/fixtures/clinical-evidence.json', realDraft)).toEqual(['real-study-in-specimen']);
      expect(rules('data/specimen/work-import/articles/public/a.md', '# 【模式】記事\n\n1. [PubMed](https://pubmed.ncbi.nlm.nih.gov/32453368/)')).toEqual(['real-study-in-specimen']);
      expect(rules('data/specimen/work-import/articles/public/a.md', '# 記事')).toEqual(['unmarked-specimen']);
    });
    it('accepts fictitious specimens and real bibliographic records without drafts', () => {
      expect(rules('data/specimen/work-import/clinical-evidence.json', specimenDraft)).toEqual([]);
      expect(rules('tests/fixtures/quality-review.json', quality('99900001'))).toEqual([]);
      expect(rules('data/specimen/work-import/articles/public/a.md', '# 【模式】記事\n\n1. [PubMed](https://pubmed.ncbi.nlm.nih.gov/99900001/)')).toEqual([]);
      expect(rules('data/seed/curated-bibliography-20261128.json', JSON.stringify({ records: [{ metadata: { schema_version: 'work-metadata/1', identifiers: { pmid: '28898390' } } }] }))).toEqual([]);
    });
    it('finds article drafts by location or by their handoff front matter, wherever they are, but not the empty templates', () => {
      const draft = '---\narticle_id: clinician-x\nstatus: needs_human_review\nevidence_ids: [ev-32453368]\n---\n# 記事\n';
      expect(rules('articles/clinician/optimise-interval-and-followup.md', '# 記事')).toEqual(['unreviewed-article-draft']); // Work の元の配置
      expect(rules('docs/work/articles/a.md', '# 記事')).toEqual(['unreviewed-article-draft']);
      expect(rules('docs/work/handoff-article.md', draft)).toEqual(['unreviewed-article-draft']);
      expect(rules('tests/fixtures/articles/a.md', draft)).toEqual(['real-study-in-specimen']);
      expect(rules('docs/work/templates/clinician-brief.md', '---\narticle_id: REPLACE\nstatus: needs_human_review\nevidence_ids: []\n---\n# 雛形\n')).toEqual([]);
      expect(rules('docs/design/review.md', '# 設計レビュー\n\n本文。\n')).toEqual([]);
    });
    it('rejects the AI drafts of translations, topic pages and articles that used to live in data/seed/editorial.json', () => {
      expect(rules('data/seed/editorial.json', JSON.stringify({ topics: [], title_translations: { '35521829': '訳題' }, topic_pages: [] }))).toEqual(['unreviewed-editorial-draft']);
      expect(rules('data/seed/editorial.json', JSON.stringify({ _note: 'テーマの分類だけ', topics: [{ topic_id: 'cga', name_ja: 'CGA' }] }))).toEqual([]);
      expect(rules('tests/fixtures/editorial.json', JSON.stringify({ topic_pages: [] }))).toEqual([]);
    });
    it('rejects drafts:prepare abstracts and real identifiers written as plain text, PMCIDs or registry numbers in specimens', () => {
      expect(rules('private/drafts/abstracts.json', '{}')).toEqual(['abstracts-tracked']);
      expect(rules('data/abstracts.json', '{}')).toEqual(['abstracts-tracked']);
      expect(rules('tests/fixtures/abstracts.json', '{}')).toEqual([]);
      const md = (ref: string) => `# 【模式】記事\n\n本文。[1]\n\n## 出典\n\n1. ${ref}\n`;
      expect(rules('data/specimen/work-import/articles/public/a.md', md('Sheppard et al., 2020. PMID: 32453368'))).toEqual(['real-study-in-specimen']);
      expect(rules('data/specimen/work-import/articles/public/a.md', md('PMC6484374'))).toEqual(['real-study-in-specimen']);
      expect(rules('data/specimen/work-import/articles/public/a.md', md('NCT01234567'))).toEqual(['real-study-in-specimen']);
      expect(rules('data/specimen/work-import/articles/public/a.md', md('架空の研究ア（模式）. PMID 99900001'))).toEqual([]);
    });
    it('the committed specimen set uses fictitious identifiers only', () => {
      const dir = 'data/specimen/work-import/';
      for (const f of ['clinical-evidence.json', 'curated-metadata.json', 'quality-review.json', 'article-manifest.json']) {
        expect(realIdentifiers(readFileSync(dir + f, 'utf8')), f).toEqual([]);
      }
    });
  });
});
