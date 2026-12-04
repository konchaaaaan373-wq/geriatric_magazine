/** Offline editorial planning. Does not collect, import, approve, or publish. */
import type { Identifiers, MetadataRecord } from '../collect/types.ts';
import { mergeRecords } from '../collect/merge.ts';
import { normalizeDoi, normalizePmcid, normalizePmid } from '../ids.ts';
import { findPage, REFERENCE_CLUSTERS } from '../reference/catalog.ts';

export interface PlanningRecord { metadata: MetadataRecord; topic_ids: string[] }
export interface ContentPlanInput {
  schema_version: 'content-plan/1';
  checked_on: string;
  existing: PlanningRecord[];
  candidates: (PlanningRecord & { reason: string })[];
  reference_page_ids: string[];
  existing_reference_page_ids?: string[];
}
export interface PlanIssue { code: string; record_id: string | null; detail: string }

function normalized(r: MetadataRecord): MetadataRecord {
  if (r.schema_version !== 'work-metadata/1' || !r.record_id || !r.title_original?.trim()) throw new Error('Metadata identity/title required');
  const fns = { pmid: normalizePmid, doi: normalizeDoi, pmcid: normalizePmcid };
  const ids: Identifiers = { pmid: null, doi: null, pmcid: null };
  for (const key of ['pmid', 'doi', 'pmcid'] as const) {
    const raw = r.identifiers?.[key];
    if (raw != null) {
      if (typeof raw !== 'string') throw new Error(`Invalid ${key}: ${r.record_id}`);
      ids[key] = fns[key](raw);
      if (!ids[key] || ids[key] === '0' || ids[key] === 'PMC0') throw new Error(`Invalid ${key}: ${r.record_id}`);
    }
  }
  if (!Object.values(ids).some(Boolean)) throw new Error(`PMID/DOI/PMCID required: ${r.record_id}`);
  for (const key of ['sources', 'aliases', 'languages', 'publication_types', 'study_countries', 'integrity_events'] as const) {
    if (!Array.isArray(r[key])) throw new Error(`Metadata list ${key} required: ${r.record_id}`);
  }
  return { ...structuredClone(r), identifiers: ids };
}
const keys = (r: MetadataRecord) => (['pmid','doi','pmcid'] as const).flatMap((k) => r.identifiers[k] ? [`${k}:${r.identifiers[k]}`] : []);
function addToIndex(index: Map<string, Set<PlanningRecord>>, row: PlanningRecord) {
  for (const key of keys(row.metadata)) {
    const bucket = index.get(key) ?? new Set<PlanningRecord>(); bucket.add(row); index.set(key, bucket);
  }
}
function matchingRows(index: Map<string, Set<PlanningRecord>>, record: MetadataRecord): PlanningRecord[] {
  return [...new Set(keys(record).flatMap((key) => [...(index.get(key) ?? [])]))];
}

export function planContent(input: ContentPlanInput) {
  if (!input || input.schema_version !== 'content-plan/1' || !/^\d{4}-\d{2}-\d{2}$/.test(input.checked_on)) throw new Error('content-plan/1 and checked_on required');
  if (![input.existing, input.candidates, input.reference_page_ids].every(Array.isArray)) throw new Error('Planning lists required');
  if (input.existing_reference_page_ids !== undefined && !Array.isArray(input.existing_reference_page_ids)) throw new Error('Existing Reference IDs must be an array');
  const rows = [...input.existing, ...input.candidates];
  for (const r of rows) if (!Array.isArray(r.topic_ids) || !r.topic_ids.length || r.topic_ids.some((t) => typeof t !== 'string' || !/^[a-z][a-z0-9-]*$/.test(t))) throw new Error('Explicit topic_ids required; topics are not inferred');
  for (const c of input.candidates) if (!c.reason?.trim()) throw new Error('Candidate selection reason required');
  const existing = input.existing.map((r) => ({ ...r, metadata: normalized(r.metadata) }));
  const candidates = input.candidates.map((r) => ({ ...r, metadata: normalized(r.metadata) }));
  const issues: PlanIssue[] = [];
  // A reused provider identity with different identifiers must not silently overwrite a row.
  const seenIds = new Map<string, string>();
  for (const r of [...existing, ...candidates]) {
    const fingerprint = JSON.stringify(r.metadata.identifiers);
    const old = seenIds.get(r.metadata.record_id);
    if (old && old !== fingerprint) issues.push({ code: 'provider-id-reused', record_id: r.metadata.record_id, detail: 'Different identifier sets under one record_id; reconcile before production.' });
    seenIds.set(r.metadata.record_id, fingerprint);
  }
  const baseline = mergeRecords(existing.map((r) => r.metadata));
  const merged = mergeRecords([...existing, ...candidates].map((r) => r.metadata));
  for (const c of merged.conflicts) issues.push({ code: 'identifier-conflict', record_id: c.incoming_id, detail: c.reason });
  const blockedKeys = new Set<string>();
  for (const c of merged.conflicts) for (const r of [...existing, ...candidates]) {
    if (r.metadata.record_id === c.incoming_id || c.matched_ids.includes(r.metadata.record_id)) for (const k of keys(r.metadata)) blockedKeys.add(k);
  }
  const existingIndex = new Map<string, Set<PlanningRecord>>();
  const batchIndex = new Map<string, Set<PlanningRecord>>();
  for (const r of existing) addToIndex(existingIndex, r);
  const decisions = candidates.map((r) => {
    const shared = matchingRows(existingIndex, r.metadata);
    const inBatch = matchingRows(batchIndex, r.metadata);
    const conflict = keys(r.metadata).some((k) => blockedKeys.has(k)) || issues.some((x) => x.code === 'provider-id-reused' && x.record_id === r.metadata.record_id);
    const notice = r.metadata.integrity_events.length > 0 || /\b(withdrawn|retracted|retraction|correction|erratum)\b/i.test(r.metadata.title_original);
    const status = conflict ? 'identifier_review' : notice ? 'integrity_review' : shared.length ? 'already_present' : inBatch.length ? 'duplicate_in_batch' : 'new_candidate';
    const methodCheck = r.metadata.publication_types.includes('Randomized Controlled Trial') && /diagnostic|accuracy|sensitivity|specificity/i.test(r.metadata.title_original);
    addToIndex(batchIndex, r);
    return { record_id: r.metadata.record_id, identifiers: r.metadata.identifiers, title: r.metadata.title_original, status,
      matched_record_ids: [...shared, ...inBatch].map((x) => x.metadata.record_id), topic_ids: [...new Set(r.topic_ids)], reason: r.reason,
      method_review_required: methodCheck,
      ...(methodCheck ? { method_note: 'RCT indexing may describe test/order allocation. Check whether this is diagnostic accuracy research before labelling a therapeutic RCT.' } : {}),
    };
  });
  const requested = [...new Set(input.reference_page_ids)];
  const drafted = [...new Set(input.existing_reference_page_ids ?? [])];
  for (const id of new Set([...requested, ...drafted])) if (!findPage(id)) issues.push({ code: 'unknown-reference-page', record_id: null, detail: id });
  const referenceCandidates = requested.map((id) => ({ page_id: id, status: !findPage(id) ? 'unknown_page' : drafted.includes(id) ? 'already_drafted' : 'new_page' }));
  // Count reports, not trials or unique patients. Companion publications and overlapping reviews need human linkage.
  const reportIdsByTopic = new Map<string, Set<string>>();
  for (const m of baseline.records) for (const r of matchingRows(existingIndex, m)) for (const topic of r.topic_ids) {
    const ids = reportIdsByTopic.get(topic) ?? new Set<string>(); ids.add(m.record_id); reportIdsByTopic.set(topic, ids);
  }
  const clusters = REFERENCE_CLUSTERS.filter((c) => c.id !== 'specimen');
  const topics = new Set([...clusters.flatMap((c) => c.topic_ids), ...rows.flatMap((r) => r.topic_ids)]);
  const coverage = [...topics].sort().map((topic_id) => ({ topic_id, existing_identified_reports: reportIdsByTopic.get(topic_id)?.size ?? 0,
    new_candidates: decisions.filter((d) => d.status === 'new_candidate' && d.topic_ids.includes(topic_id)).length,
    existing_reference_pages: drafted.filter((id) => findPage(id)?.cluster.topic_ids.includes(topic_id)),
    reference_pages_in_input: requested.filter((id) => findPage(id)?.cluster.topic_ids.includes(topic_id)),
    catalogue_pages: clusters.filter((c) => c.topic_ids.includes(topic_id)).flatMap((c) => c.pages.map((p) => p.id)),
  }));
  return { schema_version: 'content-production-plan/1', visibility: 'private_review', checked_on: input.checked_on,
    verification: 'self_check_not_medical_approval', human_approvals_created: 0, network_requests: 0, db_writes: 0,
    counts: { existing_input_rows: existing.length, existing_identified_reports: baseline.records.length,
      existing_conflicts: baseline.conflicts.length, candidate_input_rows: candidates.length,
      new_candidates: decisions.filter((d) => d.status === 'new_candidate').length,
      new_reference_pages: referenceCandidates.filter((r) => r.status === 'new_page').length },
    count_note: 'Inventory covers only supplied files. These are identified reports, not unique studies; topics overlap. Conflicts are excluded from authoritative totals.',
    plan_valid: issues.length === 0, candidates: decisions, reference_candidates: referenceCandidates, coverage, issues };
}
