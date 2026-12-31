import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from './hash.ts';
import type { ConceptCitation } from './concept/content.ts';
import { findPage, pagePath } from './reference/catalog.ts';
import { safeUrl } from './reference/validate.ts';
import type { PageRevision } from './editorial-revision.ts';

export const EDITORIAL_PUBLICATION_DIR = 'data/published/editorial';
export const EDITORIAL_LABEL = '編集初版（医学監修前）';

export interface EditorialSource {
  source_id: string;
  citation: string;
  url: string;
  checked_scope: string;
  doi: string | null;
  pmid: string | null;
  fulltext_locator_url: string | null;
}

interface EditorialLine {
  text: string;
  citations: ConceptCitation[];
}

export interface EditorialArticle {
  slug: string;
  title: string;
  theme: string;
  theme_ja: string;
  kind: string;
  reference_id: string | null;
  paragraphs: (EditorialLine & { heading: string | null })[];
  related_slugs: string[];
  flow: {
    items: { label: string; lines: EditorialLine[] }[];
    results: { label: string; line: EditorialLine }[];
  } | null;
}

export interface EditorialPage {
  article: EditorialArticle;
  path: string;
  approvedOn: string;
  /** 運営者が承認した改訂（ADR-0021。サイト側で付ける）。 */
  revision?: PageRevision;
}

export interface EditorialPublication {
  pages: EditorialPage[];
  sources: Map<string, EditorialSource>;
}

const slug = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const hash = /^[a-f0-9]{64}$/;
const title = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

function requireThat(ok: unknown, detail: string): asserts ok {
  if (!ok) throw new Error(`Editorial publication: ${detail}`);
}

function record(v: unknown, fields: readonly string[]): Record<string, unknown> {
  requireThat(v !== null && typeof v === 'object' && !Array.isArray(v), 'expected an object');
  const obj = v as Record<string, unknown>;
  requireThat(Object.keys(obj).length === fields.length && fields.every((field) => Object.hasOwn(obj, field)), 'unexpected fields');
  return obj;
}

function line(v: Record<string, unknown>, sources: ReadonlyMap<string, EditorialSource>): void {
  requireThat(title(v.text) && Array.isArray(v.citations) && v.citations.length > 0, 'missing text or citations');
  for (const ref of v.citations) {
    const c = record(ref, ['source_id', 'locator']);
    requireThat(typeof c.source_id === 'string' && sources.has(c.source_id) && title(c.locator), 'unknown source or missing locator');
  }
}

export function assertSource(raw: unknown): asserts raw is EditorialSource {
  const s = record(raw, ['source_id', 'citation', 'url', 'checked_scope', 'doi', 'pmid', 'fulltext_locator_url']);
  requireThat(typeof s.source_id === 'string' && /^[A-Z][A-Z0-9]+$/.test(s.source_id), 'invalid source id');
  requireThat(title(s.citation) && title(s.checked_scope) && safeUrl(s.url), 'invalid source text or URL');
  requireThat(s.doi === null || (typeof s.doi === 'string' && /^10\.\d{4,9}\/[^\s<>"]+$/.test(s.doi)), 'invalid DOI');
  requireThat(s.pmid === null || (typeof s.pmid === 'string' && /^\d{1,9}$/.test(s.pmid)), 'invalid PMID');
  requireThat(s.fulltext_locator_url === null || safeUrl(s.fulltext_locator_url), 'invalid source locator URL');
}

function assertArticle(raw: unknown, sources: ReadonlyMap<string, EditorialSource>): asserts raw is EditorialArticle {
  const a = record(raw, ['slug', 'title', 'kind', 'theme', 'theme_ja', 'reference_id', 'paragraphs', 'related_slugs', 'flow']);
  requireThat(typeof a.slug === 'string' && slug.test(a.slug) && title(a.title) && title(a.kind), 'invalid article identity');
  requireThat(typeof a.theme === 'string' && slug.test(a.theme) && title(a.theme_ja), 'invalid theme');
  requireThat(a.reference_id === null || (typeof a.reference_id === 'string' && findPage(a.reference_id)), 'unregistered Reference page');
  requireThat(Array.isArray(a.paragraphs) && a.paragraphs.length >= 3, 'article body is missing');
  for (const part of a.paragraphs) {
    const p = record(part, ['heading', 'text', 'citations']);
    requireThat(p.heading === null || title(p.heading), 'invalid heading');
    line(p, sources);
  }
  requireThat(Array.isArray(a.related_slugs) && a.related_slugs.every((s) => typeof s === 'string' && slug.test(s) && s !== a.slug), 'invalid related article');
  if (a.flow === null) {
    requireThat(a.reference_id !== 'frailty-j-chs-2020', 'J-CHS page requires a complete flow');
    return;
  }
  const f = record(a.flow, ['items', 'results']);
  requireThat(a.reference_id === 'frailty-j-chs-2020' && Array.isArray(f.items) && f.items.length === 5 && Array.isArray(f.results) && f.results.length === 3, 'invalid J-CHS flow');
  const labels = new Set<string>();
  for (const item of f.items) {
    const i = record(item, ['label', 'lines']);
    requireThat(title(i.label) && !labels.has(i.label) && Array.isArray(i.lines) && i.lines.length > 0, 'invalid J-CHS item');
    labels.add(i.label);
    for (const entry of i.lines) line(record(entry, ['text', 'citations']), sources);
  }
  const bands = ['0項目', '1〜2項目', '3〜5項目'];
  for (const [index, result] of f.results.entries()) {
    const r = record(result, ['label', 'line']);
    const l = record(r.line, ['text', 'citations']);
    requireThat(title(r.label) && l.text === bands[index], 'J-CHS count bands must partition five items');
    line(l, sources);
  }
}

/** Load only the byte-for-byte files named in the owner's release record. */
export function loadEditorialPublication(dir = EDITORIAL_PUBLICATION_DIR): EditorialPublication {
  const file = join(dir, 'release.json');
  if (!existsSync(file)) return { pages: [], sources: new Map() };
  const r = record(JSON.parse(readFileSync(file, 'utf8')), ['schema', 'approved_on', 'source_zip_sha256', 'article_count', 'files']);
  requireThat(r.schema === 'owner-editorial-publication/1' && typeof r.approved_on === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.approved_on), 'missing approval date or release schema');
  requireThat(typeof r.source_zip_sha256 === 'string' && hash.test(r.source_zip_sha256), 'missing approved ZIP hash');
  requireThat(Number.isSafeInteger(r.article_count) && Number(r.article_count) > 0, 'missing article count');
  requireThat(r.files !== null && typeof r.files === 'object' && !Array.isArray(r.files), 'missing approved file list');
  const files = new Map(Object.entries(r.files));
  requireThat(files.has('sources.json') && files.size > 1, 'missing approved files');
  const read = (name: string): unknown[] => {
    const expected = files.get(name);
    requireThat(name !== 'release.json' && /^[a-z][a-z0-9-]*\.json$/.test(name) && typeof expected === 'string' && hash.test(expected), 'invalid approved filename or hash');
    const text = readFileSync(join(dir, name), 'utf8');
    requireThat(sha256(text) === expected, `hash mismatch for ${name}`);
    const data: unknown = JSON.parse(text);
    requireThat(Array.isArray(data) && data.length > 0, `empty content file ${name}`);
    return data;
  };

  const sources = new Map<string, EditorialSource>();
  for (const source of read('sources.json')) {
    assertSource(source);
    requireThat(!sources.has(source.source_id), `duplicate source ${source.source_id}`);
    sources.set(source.source_id, source);
  }
  const pages: EditorialPage[] = [];
  const slugs = new Set<string>();
  const paths = new Set<string>();
  for (const name of files.keys()) {
    if (name === 'sources.json') continue;
    for (const article of read(name)) {
      assertArticle(article, sources);
      requireThat(name === `${article.theme}.json`, 'article in wrong content file');
      const ref = article.reference_id ? findPage(article.reference_id) : undefined;
      const path = ref ? pagePath(ref) : `/articles/${article.slug}/`;
      requireThat(!slugs.has(article.slug) && !paths.has(path), `duplicate article ${path}`);
      slugs.add(article.slug);
      paths.add(path);
      pages.push({ article, path, approvedOn: r.approved_on });
    }
  }
  requireThat(pages.length === r.article_count, 'article count differs from approval');
  for (const { article } of pages) {
    requireThat(article.related_slugs.every((related) => slugs.has(related)), `broken related article on ${article.slug}`);
  }
  return { pages, sources };
}
