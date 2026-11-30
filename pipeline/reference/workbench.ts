import type { BodySection } from '../editorial.ts';
import type { EvidenceView } from '../snapshot-types.ts';
import { normalizeDoi, normalizePmid } from '../ids.ts';
import type { ReferenceBundle, ReferencePage, ReferenceSource } from './types.ts';
import { criterionText, referenceIssues } from './validate.ts';

/** Exact identifier matching against an existing authoritative snapshot; never allocate or guess GME ids. */
export function matchReferenceSource(s: ReferenceSource, records: EvidenceView[]): string | null {
  const doi = normalizeDoi;
  const pmid = s.pmid === undefined ? undefined : normalizePmid(s.pmid);
  const sourceDoi = s.doi === undefined ? undefined : doi(s.doi);
  if (pmid === null || sourceDoi === null) throw new Error(`Invalid source identifier: ${s.id}`);
  const matches = records.filter((r) => r.identifiers.some((i) =>
    (i.type === 'pmid' && pmid !== undefined && normalizePmid(i.value) === pmid) ||
    (i.type === 'doi' && sourceDoi !== undefined && doi(i.value) === sourceDoi) ||
    (i.type === 'url' && s.pmid === undefined && s.doi === undefined && i.value === s.url)));
  if (matches.length > 1) throw new Error(`Ambiguous source mapping: ${s.id}`);
  const match = matches[0]; if (!match) return null;
  if (!/^GME-\d{6}$/.test(match.evidence_id)) throw new Error(`Invalid snapshot evidence id: ${s.id}`);
  // If both sides record both identifiers, reject a contradictory identity instead of accepting one match.
  for (const i of match.identifiers) {
    if (i.type === 'pmid' && s.pmid !== undefined && normalizePmid(i.value) !== normalizePmid(s.pmid)) throw new Error(`Conflicting PMID: ${s.id}`);
    if (i.type === 'doi' && s.doi !== undefined && doi(i.value) !== doi(s.doi)) throw new Error(`Conflicting DOI: ${s.id}`);
  }
  return match.evidence_id;
}

export function commonDraftPlan(b: ReferenceBundle, p: ReferencePage, records: EvidenceView[] = []) {
  const sources = b.sources;
  const numbers = new Map(sources.map((s, i) => [s.id, i + 1]));
  const cite = (ids: { source_id: string }[]) => [...new Set(ids.map((x) => numbers.get(x.source_id)))].map((n) => `[${n}]`).join('');
  const sections: BodySection[] = [
    { heading: '定義', blocks: [{ type: 'paragraphs', text: [p.definition.text + cite(p.definition.citations)] }] },
    ...p.sections.map((s) => ({ heading: s.heading, blocks: [{ type: 'paragraphs' as const, text: s.paragraphs.map((v) => v.text + cite(v.citations)) }] })),
    { heading: '版別の数値（原典照合・監修待ち）', blocks: [{ type: 'list', items: p.criteria.map((c) => `${c.edition}／${c.component}／${c.sex}／${c.age}／${c.method}／${c.normalization}：${criterionText(c)}。${c.note}${cite([{ source_id: c.source_id }])}`) }] },
    { heading: '出典', blocks: [{ type: 'list', items: sources.map((s) => `${s.title}（${s.edition}） ${s.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${s.pmid}/ ` : ''}${s.url}`) }] },
  ];
  const used = new Set([p.definition,...p.sections.flatMap((s) => s.paragraphs)].flatMap((v) => v.citations.map((c) => c.source_id)));
  for (const c of p.criteria) used.add(c.source_id);
  for (const t of p.timeline) for (const c of t.citations) used.add(c.source_id);
  const mappings = sources.filter((s) => used.has(s.id)).map((s) => ({ source_id: s.id, evidence_id: matchReferenceSource(s, records) }));
  return {
    schema_version: 'reference-draft-plan/1', plan_only: true, not_human_medical_approval: true,
    asset_id_proposal: `reference-${p.id}`, asset_kind: 'topic_page', audience: 'professional', topic_id_proposal: p.id,
    title: p.title, dek: p.dek, body: { sections, extra: { origin: 'work-reference/1', reference_criteria: p.criteria } },
    created_by: b.created_by, editorial_status: 'draft',
    evidence: mappings.filter((m) => m.evidence_id !== null).map((m) => ({ evidence_id: m.evidence_id, role: 'context' })),
    unresolved_source_ids: mappings.filter((m) => m.evidence_id === null).map((m) => m.source_id),
    issues: referenceIssues(b),
    integration_requirements: [
      '共通Asset/Topic/URLの採否を統合担当が決める。未割当の書誌は共通の書誌取込で処理する。',
      '診断閾値は研究結果ではない。outcomesへの自動投入や数値一致による承認を行わない。',
      '現行作業台では規準値の数値がunmatchedになる。規準の原文位置と版を人が確認する設計を別途合意する。',
      'AI版・ai_runs・blocking review_issuesを記録し、公開は既存DBゲートを使う。これはDB取込コマンドではない。',
    ],
  };
}
