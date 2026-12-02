/**
 * 識別子の正規化。タイトルの類似だけで同一と判定しない。
 * DOI は大文字小文字を区別しない（DOI Handbook）ため小文字化し、URL接頭辞を除く。
 */
import { isSpecimenIdentifier } from './specimen.ts';
export type IdType = 'doi' | 'pmid' | 'pmcid' | 'nct' | 'jrct' | 'isrctn' | 'url' | 'other';

export interface Identifier {
  type: IdType;
  raw: string;
  normalized: string;
}

export function normalizeDoi(raw: string): string | null {
  let v = raw.trim();
  v = v.replace(/^(?:https?:\/\/)?(?:dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '');
  try {
    v = decodeURIComponent(v);
  } catch {
    /* 不正なエスケープはそのまま */
  }
  v = v.trim().toLowerCase();
  return /^10\.\d{4,9}\/\S+$/.test(v) ? v : null;
}

export function normalizePmid(raw: string): string | null {
  const v = raw.trim().replace(/^pmid:\s*/i, '');
  return /^\d{1,9}$/.test(v) ? String(Number(v)) : null;
}

export function normalizePmcid(raw: string): string | null {
  const v = raw.trim().toUpperCase().replace(/^PMC/, '');
  return /^\d{1,9}$/.test(v) ? `PMC${Number(v)}` : null;
}

export function normalizeNct(raw: string): string | null {
  const v = raw.trim().toUpperCase();
  return /^NCT\d{8}$/.test(v) ? v : null;
}

export function makeIdentifier(type: IdType, raw: string | null | undefined): Identifier | null {
  if (!raw) return null;
  const fn: Partial<Record<IdType, (s: string) => string | null>> = {
    doi: normalizeDoi,
    pmid: normalizePmid,
    pmcid: normalizePmcid,
    nct: normalizeNct,
  };
  const normalized = fn[type] ? fn[type]!(raw) : raw.trim();
  return normalized ? { type, raw, normalized } : null;
}

export function identifierUrl(id: Pick<Identifier, 'type' | 'normalized'>): string | null {
  // 模式データ（架空の PMID・試験用 DOI。ADR-0016）は存在しない原典へリンクしない（詳細ページ・作業台・書誌カード・一覧で共通）
  if (isSpecimenIdentifier(id.type, id.normalized)) return null;
  switch (id.type) {
    case 'doi':
      return `https://doi.org/${id.normalized}`;
    case 'pmid':
      return `https://pubmed.ncbi.nlm.nih.gov/${id.normalized}/`;
    case 'pmcid':
      return `https://pmc.ncbi.nlm.nih.gov/articles/${id.normalized}/`;
    case 'nct':
      return `https://clinicaltrials.gov/study/${id.normalized}`;
    default:
      return null;
  }
}
