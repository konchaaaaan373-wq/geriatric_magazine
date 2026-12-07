import type { EvidenceView } from '../../pipeline/snapshot-types';
import type { IndexItem } from './search';
import { formatPartialDateJa, formatUpdated } from './labels';
import { primarySource } from './source-link';

export function toIndexItem(e: EvidenceView): IndexItem {
  return {
    id: e.evidence_id,
    t: e.title_ja?.text ?? e.title_original,
    o: e.title_original,
    d: e.design?.label_ja ?? '研究デザイン未分類',
    dc: e.design?.code ?? 'unknown',
    y: e.pub_date?.iso ?? '',
    dl: formatPartialDateJa(e.pub_date),
    j: e.journal_abbr ?? e.journal ?? '',
    lg: e.languages,
    tp: e.topics,
    ids: e.identifiers.map((i) => i.value),
    source: primarySource(e.identifiers),
    r: e.summary?.human_approved === true,
    c: e.summary?.human_approved !== true && e.card?.human_approved === true,
    ai: e.title_ja?.status === 'ai_draft',
    x: e.retracted,
    ...(e.listed_at ? { ld: e.listed_at, ldl: formatUpdated(e.listed_at) } : {}),
  };
}
