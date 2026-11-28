/**
 * 手動取得した PubMed ESummary 形式の JSON（data/seed/pubmed-esummary-*.json）を RawRecord に変換する。
 * 定期取得は EFetch コネクタ（pubmed.ts）を使う。ここは本人端末から手動で取得したファイルの取込専用。
 * ESummary は著者・巻号・頁を返すため、全ての書誌項目を「取得済み」として渡す。
 */
import { readFile } from 'node:fs/promises';
import { makeIdentifier, type Identifier } from '../ids.ts';
import { parsePubmedDate } from '../dates.ts';
import type { RawRecord } from '../types.ts';
import { PUBMED_SOURCE_ID, documentTypeFromPubtypes, normalizeLanguage } from './vocab.ts';

export interface EsummaryDoc {
  uid: string;
  title: string;
  fulljournalname?: string;
  source?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  pubdate?: string;
  epubdate?: string;
  pubtype?: string[];
  lang?: string[];
  authors?: { name: string; authtype: string }[];
  articleids?: { idtype: string; value: string }[];
}

/** esummary の1件を RawRecord に変換する。保存対象は書誌項目のみ。 */
export function parseEsummaryDoc(doc: EsummaryDoc, retrievedAt: string, topicHints: string[] = []): RawRecord {
  if (!doc.uid || !doc.title) throw new Error('esummary record without uid/title');
  const aid = (t: string) => doc.articleids?.find((a) => a.idtype === t)?.value ?? null;
  const ids = [makeIdentifier('pmid', doc.uid), makeIdentifier('doi', aid('doi')), makeIdentifier('pmcid', aid('pmc'))]
    .filter((x): x is Identifier => x !== null);
  const pubtypes = doc.pubtype ?? [];
  const languages = [...new Set((doc.lang ?? []).map(normalizeLanguage))];
  return {
    sourceId: PUBMED_SOURCE_ID,
    retrievedAt,
    identifiers: ids,
    documentType: documentTypeFromPubtypes(pubtypes),
    titleOriginal: doc.title.trim(),
    titleLanguage: languages[0] ?? null,
    journal: doc.fulljournalname ?? null,
    journalAbbr: doc.source ?? null,
    volume: doc.volume || null,
    issue: doc.issue || null,
    pages: doc.pages || null,
    authors: (doc.authors ?? []).filter((a) => a.authtype === 'Author').map((a) => a.name),
    authorCount: doc.authors?.length ?? null,
    publicationTypes: pubtypes,
    pubDate: parsePubmedDate(doc.pubdate),
    epubDate: parsePubmedDate(doc.epubdate),
    languages,
    topicHints,
  };
}

interface EsummaryFile {
  source_id: string;
  retrieved_at: string;
  documents: (EsummaryDoc & { _topic_hints?: string[]; author_count_total?: number })[];
}

export async function loadEsummaryFile(path: string): Promise<{ sourceId: string; retrievedAt: string; records: RawRecord[] }> {
  const f = JSON.parse(await readFile(path, 'utf8')) as EsummaryFile;
  const records = f.documents.map((d) => {
    const r = parseEsummaryDoc(d, f.retrieved_at, d._topic_hints ?? []);
    if (d.author_count_total) r.authorCount = d.author_count_total;
    return r;
  });
  return { sourceId: f.source_id, retrievedAt: f.retrieved_at, records };
}
