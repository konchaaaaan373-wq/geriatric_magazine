import type { Identifiers, MetadataRecord } from "./types.ts";
import { digest } from "./util.ts";
function keys(r: MetadataRecord): string[] {
  const ids = Object.entries(r.identifiers)
    .filter(([, v]) => v)
    .map(([k, v]) => k + ":" + v);
  return ids.length ? ids : ["provider:" + r.record_id];
}
function conflicting(a: Identifiers, b: Identifiers): boolean {
  return (Object.keys(a) as (keyof Identifiers)[]).some(
    (k) => a[k] && b[k] && a[k] !== b[k],
  );
}
export interface MergeConflict {
  incoming_id: string;
  matched_ids: string[];
  reason: string;
}
export function mergeRecords(input: MetadataRecord[]): {
  records: MetadataRecord[];
  conflicts: MergeConflict[];
} {
  const records = new Map<string, MetadataRecord>(),
    index = new Map<string, string>(),
    conflicts: MergeConflict[] = [];
  for (const original of input) {
    const incoming = structuredClone(original),
      matches = [
        ...new Set(
          keys(incoming)
            .map((k) => index.get(k))
            .filter((x): x is string => !!x),
        ),
      ];
    if (matches.length > 1) {
      conflicts.push({
        incoming_id: incoming.record_id,
        matched_ids: matches,
        reason: "Identifier bridge needs adjudication",
      });
      continue;
    }
    const existing = matches[0] ? records.get(matches[0]) : undefined;
    if (existing && conflicting(existing.identifiers, incoming.identifiers)) {
      conflicts.push({
        incoming_id: incoming.record_id,
        matched_ids: matches,
        reason: "Contradictory identifiers",
      });
      continue;
    }
    let target = incoming;
    if (existing) {
      const identifiers = { ...existing.identifiers };
      for (const k of Object.keys(identifiers) as (keyof Identifiers)[])
        if (!identifiers[k]) identifiers[k] = incoming.identifiers[k];
      const sourceMap = new Map(
        existing.sources.map((s) => [s.provider + ":" + s.provider_id, s]),
      );
      for (const s of incoming.sources)
        sourceMap.set(s.provider + ":" + s.provider_id, s);
      const samePrimary =
        incoming.sources[0]?.provider === existing.sources[0]?.provider &&
        incoming.sources[0]?.provider_id === existing.sources[0]?.provider_id;
      target = {
        ...existing,
        ...(samePrimary
          ? {
              title_original: incoming.title_original,
              journal: incoming.journal,
              publication_date: incoming.publication_date,
            }
          : {}),
        identifiers,
        // A local stable ID and original provenance survive enrichment.
        aliases: [
          ...new Set([
            ...existing.aliases,
            ...incoming.aliases,
            ...(incoming.record_id !== existing.record_id
              ? [incoming.record_id]
              : []),
          ]),
        ],
        sources: [...sourceMap.values()],
        languages: [...new Set([...existing.languages, ...incoming.languages])],
        publication_types: [
          ...new Set([
            ...existing.publication_types,
            ...incoming.publication_types,
          ]),
        ],
        integrity_events: [
          ...new Map(
            [...existing.integrity_events, ...incoming.integrity_events].map(
              (e) => [digest(e), e],
            ),
          ).values(),
        ],
      };
    }
    records.set(target.record_id, target);
    for (const k of keys(target)) index.set(k, target.record_id);
  }
  return { records: [...records.values()], conflicts };
}
export function semanticRecord(record: MetadataRecord): unknown {
  return {
    ...record,
    sources: record.sources.map(({ retrieved_at, ...rest }) => rest),
  };
}
