/** 収集コネクタの中間形式 work-metadata/1（取得元ごとの書誌・来歴・通知候補）。DBへは to-raw.ts で変換する。 */
export type SourceId = "pubmed" | "crossref" | "europepmc";
export interface DateWindow {
  from: string;
  to: string;
}
export type DatePrecision = "year" | "month" | "day" | "provider_day";
export interface PartialDate {
  value: string;
  precision: DatePrecision;
  raw: string;
}
export interface Identifiers {
  pmid: string | null;
  doi: string | null;
  pmcid: string | null;
}
export interface Provenance {
  provider: SourceId;
  provider_id: string;
  url: string;
  retrieved_at: string;
  created_date: string | null;
  indexed_date: string | null;
  modified_date: string | null;
}
export interface IntegrityEvent {
  kind: "retraction" | "correction" | "expression_of_concern" | "update";
  status: "candidate";
  target: Partial<Identifiers>;
  /** 通知そのもの（訂正文・撤回通知・新版）の識別子。同じ関係種別の別の通知を区別する */
  notice?: Partial<Identifiers>;
  evidence_url: string;
  relation: string;
}
export interface MetadataRecord {
  schema_version: "work-metadata/1";
  record_id: string;
  aliases: string[];
  identifiers: Identifiers;
  title_original: string;
  journal: string | null;
  publication_date: PartialDate | null;
  languages: string[];
  publication_types: string[];
  study_countries: string[]; // Never inferred from publisher/author affiliation.
  sources: Provenance[];
  integrity_events: IntegrityEvent[];
  content_access: {
    abstract_stored: false;
    full_text_stored: false;
    ai_content_permission: "not_assessed";
    license_hint: string | null;
    oa_hint: boolean | null;
  };
  editorial_state: "candidate";
}
export interface PageResult {
  source: SourceId;
  records: MetadataRecord[];
  advertised_count: number;
  retrieved_count: number;
  complete: true;
  query: string;
  query_translation: string | null;
  checked_at: string;
  pages: number;
}
export interface SourcePermission {
  source: SourceId;
  checked_on: string;
  recheck_after: string;
  documentation: string[];
  metadata: "allowed";
  abstracts: "disabled";
  full_text: "disabled";
  public_content: "disabled";
}
