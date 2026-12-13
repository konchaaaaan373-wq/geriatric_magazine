import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadEditorialPublication } from '../../pipeline/editorial-publication.ts';
import { sha256 } from '../../pipeline/hash.ts';

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'editorial-publication-'));
  dirs.push(dir);
  const paragraph = { heading: null, text: '表示見本。', citations: [{ source_id: 'DOC', locator: 'p.1' }] };
  const content = {
    slug: 'sample-article', title: '表示見本', theme: 'sample', theme_ja: '見本', kind: '総論',
    reference_id: null, paragraphs: [paragraph, paragraph, paragraph], related_slugs: [], flow: null,
  };
  const source = {
    source_id: 'DOC', citation: '表示見本の出典。', url: 'https://example.org/',
    checked_scope: '指定箇所', doi: null, pmid: null, fulltext_locator_url: null,
  };
  const publish = () => {
    const sources = JSON.stringify([source]);
    const articles = JSON.stringify([content]);
    writeFileSync(join(dir, 'sources.json'), sources);
    writeFileSync(join(dir, 'sample.json'), articles);
    writeFileSync(join(dir, 'release.json'), JSON.stringify({
      schema: 'owner-editorial-publication/1', approved_on: '2026-12-13', source_zip_sha256: sha256('sample'),
      article_count: 1, files: { 'sources.json': sha256(sources), 'sample.json': sha256(articles) },
    }));
  };
  return { dir, content, source, publish };
}

describe('owner-approved editorial publication', () => {
  it('publishes the approved files and keeps unlisted files outside the batch', () => {
    const { dir, publish } = fixture();
    writeFileSync(join(dir, 'other.json'), '[]');
    expect(loadEditorialPublication(dir).pages).toEqual([]);
    publish();
    expect(loadEditorialPublication(dir).pages.map((p) => p.path)).toEqual(['/articles/sample-article/']);
  });

  it('uses the catalogue URL for an existing Reference page', () => {
    const { dir, publish, content } = fixture();
    const edition: { reference_id: string | null } = content;
    edition.reference_id = 'frailty';
    publish();
    expect(loadEditorialPublication(dir).pages[0]?.path).toBe('/reference/frailty/');
  });

  it('refuses content that changed after approval', () => {
    const { dir, publish } = fixture();
    publish();
    writeFileSync(join(dir, 'sample.json'), '[]');
    expect(() => loadEditorialPublication(dir)).toThrow(/hash mismatch/);
  });

  it('refuses invalid citations even inside approved files', () => {
    const { dir, publish, content } = fixture();
    content.paragraphs[0]!.citations[0]!.source_id = 'UNKNOWN';
    publish();
    expect(() => loadEditorialPublication(dir)).toThrow(/unknown source/);
  });
});
