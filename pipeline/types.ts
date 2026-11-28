import type { Identifier } from './ids.ts';
import type { PartialDate } from './dates.ts';

export type DocumentType = 'journal_article' | 'guideline' | 'consensus' | 'preprint' | 'trial_registration' | 'report' | 'other';

/** 取得元コネクタの出力。保存が許される書誌項目だけを持つ（抄録・本文は持たない）。 */
export interface RawRecord {
  sourceId: string;
  retrievedAt: string;
  identifiers: Identifier[];
  documentType: DocumentType;
  titleOriginal: string;
  titleLanguage: string | null;
  journal: string | null;
  journalAbbr: string | null;
  volume: string | null;
  issue: string | null;
  pages: string | null;
  authors: string[];
  authorCount: number | null;
  publicationTypes: string[];
  pubDate: PartialDate | null;
  epubDate: PartialDate | null;
  languages: string[];
  topicHints: string[];
}

export type DataStatus = 'reported' | 'not_reported' | 'not_applicable' | 'not_verified' | 'not_accessible';

export type EditorialStatus =
  | 'candidate' | 'excluded' | 'draft' | 'in_review' | 'changes_requested'
  | 'approved' | 'published' | 'needs_recheck' | 'archived';
