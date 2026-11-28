/** 取得元ごとの語彙を共通スキーマへ写す対応表（コネクタ間で共有する）。 */
import type { DocumentType } from '../types.ts';
import type { SourceId } from './types.ts';

export const PUBMED_SOURCE_ID = 'DB-PUBMED';

/** コネクタの取得元 ID → 情報源マスター（sources.source_id） */
export const SOURCE_ID: Record<SourceId, string> = {
  pubmed: PUBMED_SOURCE_ID,
  crossref: 'DB-CROSSREF',
  europepmc: 'DB-EPMC',
};

const LANG: Record<string, string> = { eng: 'en', jpn: 'ja', chi: 'zh', zho: 'zh', ger: 'de', deu: 'de', fre: 'fr', fra: 'fr', spa: 'es', kor: 'ko', ita: 'it', por: 'pt' };

/** ISO 639-2（PubMed）と ISO 639-1（Crossref 等）を 639-1 にそろえる。不明な値はそのまま残す。 */
export function normalizeLanguage(code: string): string {
  const c = code.trim().toLowerCase();
  return LANG[c] ?? c;
}

export function documentTypeFromPubtypes(pubtypes: string[]): DocumentType {
  if (pubtypes.includes('Practice Guideline') || pubtypes.includes('Guideline')) return 'guideline';
  if (pubtypes.includes('Consensus Statement')) return 'consensus';
  if (pubtypes.includes('Preprint') || pubtypes.includes('posted-content')) return 'preprint';
  return 'journal_article';
}
