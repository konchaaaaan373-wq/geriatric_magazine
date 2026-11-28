/** 手動取得した esummary 形式の JSON を RawRecord に変換する（manual_import 用）。 */
import { readFile } from 'node:fs/promises';
import { parseEsummaryDoc, type EsummaryDoc } from './pubmed.ts';
import type { RawRecord } from '../types.ts';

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
