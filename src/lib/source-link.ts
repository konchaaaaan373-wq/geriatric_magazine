import { isSpecimenIdentifier } from '../../pipeline/specimen';

/** 一覧・検索再描画・記事の参照先で同じ識別子導線を使う。任意のURLは受け取らない。模式データ（架空の識別子。ADR-0016）は外部へリンクしない。 */
export function primarySource(ids: { type: string; value: string }[]): { label: string; href: string } | null {
  if (ids.some((v) => isSpecimenIdentifier(v.type, v.value))) return null;
  const doi = ids.find((v) => v.type === 'doi' && /^10\.\d{4,9}\/\S+$/.test(v.value))?.value;
  if (doi) return { label: '原著（DOI）', href: `https://doi.org/${doi.split('/').map(encodeURIComponent).join('/')}` };
  const pmid = ids.find((v) => v.type === 'pmid' && /^[1-9]\d{0,8}$/.test(v.value))?.value;
  return pmid ? { label: 'PubMed', href: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/` } : null;
}
