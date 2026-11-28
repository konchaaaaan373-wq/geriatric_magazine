import type { Identifier } from './ids.ts';
import type { PartialDate } from './dates.ts';

export type DocumentType = 'journal_article' | 'guideline' | 'consensus' | 'preprint' | 'trial_registration' | 'report' | 'other';

/**
 * 取得元コネクタの出力。保存が許される書誌項目だけを持つ（抄録・本文は持たない）。
 * 任意項目は「取得元が返したものだけ」を入れる。undefined は未取得で、既存の値を保持する
 * （取得項目の少ない情報源が、他の情報源の著者・巻号などを消さないため。ingest.ts の更新規則）。
 */
export interface RawRecord {
  sourceId: string;
  retrievedAt: string;
  identifiers: Identifier[];
  documentType: DocumentType;
  titleOriginal: string;
  topicHints: string[];
  titleLanguage?: string | null;
  journal?: string | null;
  journalAbbr?: string | null;
  volume?: string | null;
  issue?: string | null;
  pages?: string | null;
  authors?: string[];
  authorCount?: number | null;
  publicationTypes?: string[];
  pubDate?: PartialDate | null;
  epubDate?: PartialDate | null;
  languages?: string[];
  /** 取得元が示した訂正・撤回・懸念・新版の関係（候補）。書誌の内容ハッシュには含めない。 */
  notices?: IntegrityNotice[];
}

export interface IntegrityNotice {
  kind: 'correction' | 'retraction' | 'expression_of_concern' | 'source_version_change';
  /** 通知の対象。self = この記録自身、それ以外は対象の識別子 */
  target: 'self' | Identifier;
  relation: string;
  /** 通知そのものの識別子（訂正文の PMID など）。同じ関係の別の通知を区別する */
  noticeId?: Identifier;
  evidenceUrl: string;
}

export type DataStatus = 'reported' | 'not_reported' | 'not_applicable' | 'not_verified' | 'not_accessible';

export type EditorialStatus =
  | 'candidate' | 'excluded' | 'draft' | 'in_review' | 'changes_requested'
  | 'approved' | 'published' | 'needs_recheck' | 'archived';
