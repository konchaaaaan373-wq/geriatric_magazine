/** 一覧・検索再描画・記事の参照先で同じ識別子導線を使う。任意のURLは受け取らない。 */
export function primarySource(ids: string[]): { label: string; href: string } | null {
  const doi = ids.find((v) => /^10\.\d{4,9}\/\S+$/.test(v));
  if (doi) return { label: '原著（DOI）', href: `https://doi.org/${doi.split('/').map(encodeURIComponent).join('/')}` };
  const pmid = ids.find((v) => /^[1-9]\d{0,8}$/.test(v));
  return pmid ? { label: 'PubMed', href: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/` } : null;
}
