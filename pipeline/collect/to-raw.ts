/**
 * work-metadata/1（コネクタの中間形式）→ 共通の RawRecord。
 * - 取得元が返さない項目（著者・巻号・頁など）は undefined のまま渡し、既存の書誌を保持させる
 * - 統合済みレコード（PubMed＋Crossref）からは、指定した取得元の語彙だけを取り出す
 * - 訂正・撤回・懸念・新版の関係は notices（候補）として渡す
 */
import { makeIdentifier, type Identifier } from '../ids.ts';
import type { PartialDate as CommonDate } from '../dates.ts';
import type { IntegrityNotice, RawRecord } from '../types.ts';
import type { MetadataRecord, PartialDate, SourceId } from './types.ts';
import { SOURCE_ID, documentTypeFromPubtypes, normalizeLanguage } from './vocab.ts';

/** provider_day（取得元が付けた日付）は日精度として扱う。年未満の値は作らない。 */
export function toCommonDate(d: PartialDate | null): CommonDate | null {
  if (!d) return null;
  const [y, m, day] = d.value.split('-');
  if (!y) return null;
  if (!m) return { iso: `${y}-01-01`, precision: 'year' };
  if (!day) return { iso: `${y}-${m}-01`, precision: 'month' };
  return { iso: `${y}-${m}-${day}`, precision: 'day' };
}

/** PubMed の分類は先頭大文字（"Randomized Controlled Trial"）、Crossref は小文字ハイフン（"journal-article"）。 */
function typesFor(provider: SourceId, types: string[]): string[] {
  if (provider === 'crossref') return types.filter((t) => /^[a-z-]+$/.test(t));
  return types.filter((t) => !/^[a-z-]+$/.test(t));
}

function identifiersOf(r: MetadataRecord): Identifier[] {
  return [makeIdentifier('pmid', r.identifiers.pmid), makeIdentifier('doi', r.identifiers.doi), makeIdentifier('pmcid', r.identifiers.pmcid)]
    .filter((x): x is Identifier => x !== null);
}

export function noticesOf(r: MetadataRecord): IntegrityNotice[] {
  const own = new Set(identifiersOf(r).map((i) => `${i.type}:${i.normalized}`));
  const out: IntegrityNotice[] = [];
  for (const e of r.integrity_events) {
    const t = makeIdentifier('pmid', e.target.pmid ?? null) ?? makeIdentifier('doi', e.target.doi ?? null) ?? makeIdentifier('pmcid', e.target.pmcid ?? null);
    if (!t) continue; // 対象の分からない通知は紐付けない（推測しない）
    const notice: IntegrityNotice = {
      kind: e.kind === 'update' ? 'source_version_change' : e.kind,
      target: own.has(`${t.type}:${t.normalized}`) ? 'self' : t,
      relation: e.relation,
      evidenceUrl: e.evidence_url,
    };
    const n = makeIdentifier('pmid', e.notice?.pmid ?? null) ?? makeIdentifier('doi', e.notice?.doi ?? null) ?? makeIdentifier('pmcid', e.notice?.pmcid ?? null);
    if (n) notice.noticeId = n;
    out.push(notice);
  }
  return out;
}

export function metadataToRaw(r: MetadataRecord, provider: SourceId = r.sources[0]?.provider ?? 'pubmed', topicHints: string[] = []): RawRecord {
  const src = r.sources.find((s) => s.provider === provider);
  if (!src) throw new Error(`record ${r.record_id} has no ${provider} provenance`);
  if (!r.title_original) throw new Error(`record ${r.record_id} has no title`);
  const types = typesFor(provider, r.publication_types);
  const languages = [...new Set(r.languages.map(normalizeLanguage))];
  const raw: RawRecord = {
    sourceId: SOURCE_ID[provider],
    retrievedAt: src.retrieved_at,
    identifiers: identifiersOf(r),
    documentType: documentTypeFromPubtypes(types),
    titleOriginal: r.title_original,
    topicHints,
    notices: noticesOf(r),
  };
  // 取得元が値を返した項目だけを入れる（空は「未取得」と同じ扱い）
  if (r.journal) raw.journal = r.journal;
  if (r.publication_date) raw.pubDate = toCommonDate(r.publication_date);
  if (types.length) raw.publicationTypes = types;
  if (languages.length) raw.languages = languages;
  return raw;
}
