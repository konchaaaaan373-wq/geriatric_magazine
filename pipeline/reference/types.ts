/** Private editorial interchange, not a DB schema, publication gate or diagnostic calculator. */
export type ReferenceRole = 'definition' | 'case_finding' | 'diagnostic_component' | 'severity' | 'assessment' | 'outcome';
export type CheckScope = 'abstract' | 'selected_full_text' | 'official_document' | 'official_summary' | 'metadata_only';
export interface ReferenceSource {
  id: string; title: string; url: string; doi?: string; pmid?: string;
  kind: 'original' | 'official' | 'official_summary' | 'review';
  edition: string; checked_on: string; scope: CheckScope;
  rights: { status: 'pending' | 'link_only' | 'cc_by' | 'cc_by_nc'; basis_url: string; note: string };
}
export interface ReferenceParagraph {
  id: string; text: string; citations: { source_id: string; locator: string }[];
}
export interface ReferenceCriterion {
  id: string; edition: string; role: ReferenceRole; component: string;
  population: string; age: string; sex: 'male' | 'female' | 'all' | 'as_reported';
  method: string; normalization: string;
  comparator: '<' | '<=' | '>' | '>=' | '=' | null;
  value: number | null; unit: string | null;
  source_id: string; locator: string;
  ai_check: 'primary_checked' | 'official_summary_checked' | 'not_accessible';
  note: string;
}
export interface ReferencePage {
  id: string; title: string; dek: string; taxonomy: 'concept' | 'syndrome' | 'assessment' | 'diagnostic_criteria';
  definition: ReferenceParagraph;
  sections: { id: string; heading: string; paragraphs: ReferenceParagraph[] }[];
  timeline: { year: string; text: string; citations: ReferenceParagraph['citations'] }[];
  criteria: ReferenceCriterion[];
  review_questions: string[];
  related: { label: string; url: string }[];
}
export interface ReferenceBundle {
  schema_version: 'work-reference/1'; visibility: 'private_review'; not_human_medical_approval: true;
  checked_on: string;
  created_by: { kind: 'ai'; provider: string; model: string };
  sources: ReferenceSource[]; pages: ReferencePage[];
}
export interface ReferenceIssue { entry_id: string; kind: 'missing_boundary' | 'primary_pending' | 'rights_pending'; message: string }
export interface ReferenceCheckpoint {
  schema_version: 'reference-checkpoint/1'; bundle_hash: string; entries: Record<string, string>;
}
