/**
 * 研究の要約の AI 下書きを作る前の準備（バックログ④）。2026-12-01 に手作業で行った手順をまとめたもの。
 *
 *   npm run drafts:prepare -- <出力フォルダ> --live [PMID …]   （PMID を省くと、要約の下書きがない研究すべて）
 *
 * 出力（すべて非公開。リポジトリの外か、Git 管理外の private-reference/ にだけ書く）：
 *   - input.json：研究ごとの書誌・テーマ・抄録（下書きの入力）
 *   - abstracts.json：PMID → 題・抄録（scripts/check-draft-provenance.ts の照合用）
 *   - curated-metadata.json：PubMed の書誌（work-metadata/1。import:work がそのまま読む）
 *   - import-manifest.json：下書きの作り手の記録（必要なら書き換える）
 * 下書きの規則は docs/operations/drafting-brief.md。抄録の取得許可（DB-PUBMED/abstract）の記録が必要。ネットワークは --live の1回だけ。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join, relative, resolve, isAbsolute } from 'node:path';
import type { Db } from './db.ts';
import { MetadataHttp } from './collect/http.ts';
import { parsePubmed } from './collect/pubmed.ts';
import { pubmedAbstractAcquisitionPermitted } from './daily.ts';

export interface AbstractEntry { title: string; abstract: { label: string | null; text: string }[]; publication_types: string[] }

const decode = (s: string) => s
  .replace(/<[^>]+>/g, '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').trim();

/** EFetch の XML から、PMID ごとの題・抄録（見出しつき）・出版種別を取り出す */
export function abstractsFromXml(xml: string): Record<string, AbstractEntry> {
  const out: Record<string, AbstractEntry> = {};
  for (const m of xml.matchAll(/<PubmedArticle>([\s\S]*?)<\/PubmedArticle>/g)) {
    const a = m[1]!;
    const pmid = a.match(/<MedlineCitation[^>]*>[\s\S]*?<PMID[^>]*>(\d+)<\/PMID>/)?.[1];
    if (!pmid) continue;
    const title = decode(a.match(/<ArticleTitle[^>]*>([\s\S]*?)<\/ArticleTitle>/)?.[1] ?? '');
    const abstract = [...a.matchAll(/<AbstractText([^>]*)>([\s\S]*?)<\/AbstractText>/g)]
      .map((t) => ({ label: t[1]!.match(/Label="([^"]*)"/)?.[1] ?? null, text: decode(t[2]!) }));
    const publication_types = [...a.matchAll(/<PublicationType[^>]*>([\s\S]*?)<\/PublicationType>/g)].map((t) => decode(t[1]!));
    out[pmid] = { title, abstract, publication_types };
  }
  return out;
}

/** 出力先は、リポジトリの外か、Git 管理外の private-reference/ の下だけ（未監修の医学内容を公開リポジトリに入れない） */
export function assertPrivateOutDir(outDir: string, repoRoot = process.cwd()): string {
  const abs = resolve(outDir);
  const rel = relative(resolve(repoRoot), abs);
  const inside = rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
  if (inside && !(rel === 'private-reference' || rel.startsWith('private-reference/') || rel.startsWith(`private-reference\\`))) {
    throw new Error(`出力先はリポジトリの外か private-reference/ の下にしてください（未監修の内容を公開リポジトリに入れない）：${outDir}`);
  }
  return abs;
}

export async function prepareDrafts(db: Db, outDir: string, opts: { pmids?: string[]; live?: boolean; http?: MetadataHttp; now?: string } = {}) {
  const dir = assertPrivateOutDir(outDir);
  if (!(await pubmedAbstractAcquisitionPermitted(db))) {
    throw new Error('PubMed の EFetch は抄録を含むため、抄録の取得許可の記録が必要です（npm run review -- permit-source DB-PUBMED abstract …）');
  }
  const rows = (await db.query<{ evidence_id: string; pmid: string; doi: string | null; pmcid: string | null; title_original: string; journal: string | null; topics: string[] | null; year: number | null; has_summary: boolean }>(
    `SELECT r.evidence_id, p.value_normalized AS pmid,
            (SELECT value_normalized FROM identifiers WHERE evidence_id=r.evidence_id AND id_type='doi' LIMIT 1) AS doi,
            (SELECT value_normalized FROM identifiers WHERE evidence_id=r.evidence_id AND id_type='pmcid' LIMIT 1) AS pmcid,
            r.title_original, r.journal, (SELECT array_agg(topic_id ORDER BY topic_id) FROM record_topics WHERE evidence_id=r.evidence_id) AS topics,
            extract(year FROM coalesce(r.pub_date, r.epub_date))::int AS year,
            EXISTS (SELECT 1 FROM editorial_assets a WHERE a.primary_evidence_id=r.evidence_id AND a.asset_kind='evidence_summary') AS has_summary
       FROM records r JOIN identifiers p ON p.evidence_id=r.evidence_id AND p.id_type='pmid'
      ORDER BY r.evidence_id`)).rows;
  const wanted = opts.pmids?.length ? rows.filter((r) => opts.pmids!.includes(r.pmid)) : rows.filter((r) => !r.has_summary);
  const missing = (opts.pmids ?? []).filter((p) => !rows.some((r) => r.pmid === p));
  if (missing.length) throw new Error(`正本DBにない PMID：${missing.join(', ')}（先に npm run add:pmid で追加する）`);
  if (!wanted.length) return { dir, studies: 0 };
  const http = opts.http ?? new MetadataHttp({ live: opts.live === true, allowedSources: ['pubmed'] });
  const now = opts.now ?? new Date().toISOString();
  const abstracts: Record<string, AbstractEntry> = {};
  const metadata: ReturnType<typeof parsePubmed> = [];
  for (let i = 0; i < wanted.length; i += 100) {
    const u = new URL('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi');
    for (const [k, v] of Object.entries({ db: 'pubmed', tool: 'GeriatricsMagazine', retmode: 'xml', id: wanted.slice(i, i + 100).map((r) => r.pmid).join(',') })) u.searchParams.set(k, v);
    const xml = await http.text('pubmed', u);
    Object.assign(abstracts, abstractsFromXml(xml));
    metadata.push(...parsePubmed(xml, now));
  }
  const input = wanted.map((r) => ({
    evidence_id: r.evidence_id, pmid: r.pmid, doi: r.doi, pmcid: r.pmcid, title_original: r.title_original, journal: r.journal,
    year: r.year, topics: r.topics ?? [], publication_types: abstracts[r.pmid]?.publication_types ?? [], abstract: abstracts[r.pmid]?.abstract ?? [],
  }));
  await mkdir(dir, { recursive: true });
  const w = (name: string, v: unknown) => writeFile(join(dir, name), `${JSON.stringify(v, null, 1)}\n`);
  await w('input.json', input);
  await w('abstracts.json', abstracts);
  await w('curated-metadata.json', metadata);
  await w('import-manifest.json', { producer: 'claude-code-session', note: `AI draft from PubMed abstracts (${now.slice(0, 10)}); abstract-only, not verified by a human`, input_source_kinds: ['metadata', 'abstract'] });
  return { dir, studies: input.length, without_abstract: input.filter((x) => !x.abstract.length).map((x) => x.evidence_id) };
}
