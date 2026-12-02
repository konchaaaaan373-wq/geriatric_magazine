/**
 * 模式データ（架空の研究・記事。ADR-0016）の識別子と、取込先の判定。純粋な関数だけを置く（サイトの表示側からも読む）。
 *
 * - 架空の PMID は 99,000,000 以上（実在の PMID は 2026 年時点で約 4,300 万まで）
 * - 架空の DOI は Crossref の試験用の接頭辞 10.5555
 */
export const SPECIMEN_PMID_MIN = 99_000_000;
export const SPECIMEN_DOI_PREFIX = '10.5555/';

export function isSpecimenPmid(v: string | number | null | undefined): boolean {
  const n = typeof v === 'number' ? v : /^\d{1,9}$/.test(String(v ?? '')) ? Number(v) : NaN;
  return Number.isInteger(n) && n >= SPECIMEN_PMID_MIN;
}

export function isSpecimenIdentifier(type: string, value: string): boolean {
  if (type === 'pmid') return isSpecimenPmid(value);
  if (type === 'doi') return value.toLowerCase().startsWith(SPECIMEN_DOI_PREFIX);
  return false;
}

/**
 * 模式データを取り込んでよい DB か。試験・開発・試作用の名前の DB と組み込み DB（PGlite：試作のスナップショット）だけを許す。
 * 正本DB（例：gm_canonical）には入れない。名前で判断できない環境は GM_ALLOW_SPECIMEN_IMPORT=true で明示する。
 */
export function specimenTargetAllowed(database: string, version: string, allowEnv: string | undefined): boolean {
  if (allowEnv === 'true') return true;
  if (/PGlite/.test(version)) return true;
  return /(test|dev|ci|preview|restore|specimen)/i.test(database);
}
