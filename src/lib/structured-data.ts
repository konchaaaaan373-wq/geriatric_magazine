/**
 * 構造化データ（schema.org の JSON-LD）。U06。
 * - 公開チャンネルの、人の承認を経たページだけに出す（試作版には出さない）。値は公開用スナップショットからだけ作る
 * - 監修者・運営者は未定のため、author / reviewedBy / publisher の人物・組織は出さない（捏造しない）
 * - lastReviewed は人の承認を経た版の日時だけ。研究の内部ID（GME）は citation に入れない（公開画面の漏えい検査と同じ規則）
 */
import type { AssetView, ConceptView, EvidenceView, IdentifierView } from '../../pipeline/snapshot-types.ts';

export const SITE_NAME = '老年医学マガジン';
type Json = Record<string, unknown>;

const abs = (origin: string | undefined, path: string) => (origin ? `${origin}${path}` : undefined);

function sameAs(ids: IdentifierView[]): string[] {
  return ids.map((i) => (i.type === 'url' ? i.value : i.url)).filter((u): u is string => !!u && /^https:\/\//.test(u));
}
function identifiers(ids: IdentifierView[]): Json[] {
  return ids.filter((i) => i.type === 'doi' || i.type === 'pmid' || i.type === 'pmcid').map((i) => ({ '@type': 'PropertyValue', propertyID: i.type.toUpperCase(), value: i.value }));
}
const compact = (o: Json): Json => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && !(Array.isArray(v) && v.length === 0)));

export function websiteLd(origin?: string): Json {
  return compact({
    '@context': 'https://schema.org', '@type': 'WebSite', name: SITE_NAME, inLanguage: 'ja', url: abs(origin, '/'),
    potentialAction: origin ? { '@type': 'SearchAction', target: `${origin}/evidence/?q={search_term_string}`, 'query-input': 'required name=search_term_string' } : undefined,
  });
}

export function conceptLd(c: ConceptView, origin?: string): Json | null {
  const p = c.page;
  if (!p?.human_approved) return null;
  const sources = [...new Map(c.criteria.map((k) => [k.source.evidence_id, k.source])).values()];
  return compact({
    '@context': 'https://schema.org', '@type': 'MedicalWebPage', name: p.title, description: p.dek ?? undefined, inLanguage: 'ja',
    url: abs(origin, `/concepts/${c.concept_id}/`), lastReviewed: p.updated_at.slice(0, 10),
    audience: { '@type': 'MedicalAudience', audienceType: 'Clinician' },
    about: compact({ '@type': 'DefinedTerm', name: c.name_ja, alternateName: [c.name_en, ...c.aliases].filter((x): x is string => !!x) }),
    citation: sources.map((s) => compact({ '@type': 'CreativeWork', name: s.title, identifier: identifiers(s.identifiers), sameAs: sameAs(s.identifiers) })),
    isPartOf: { '@type': 'WebSite', name: SITE_NAME },
  });
}

export function evidenceLd(e: EvidenceView, origin?: string): Json | null {
  if (!e.summary?.human_approved || e.retracted) return null;
  return compact({
    '@context': 'https://schema.org', '@type': 'MedicalWebPage', name: e.title_ja?.text ?? e.title_original, inLanguage: 'ja',
    url: abs(origin, `/evidence/${e.evidence_id}/`), lastReviewed: e.summary.updated_at.slice(0, 10),
    audience: { '@type': 'MedicalAudience', audienceType: 'Clinician' },
    about: compact({
      '@type': 'ScholarlyArticle', name: e.title_original, datePublished: e.pub_date?.iso, identifier: identifiers(e.identifiers), sameAs: sameAs(e.identifiers),
      isPartOf: e.journal ? { '@type': 'Periodical', name: e.journal } : undefined,
    }),
    isPartOf: { '@type': 'WebSite', name: SITE_NAME },
  });
}

export function articleLd(a: AssetView, cited: EvidenceView[], origin?: string): Json | null {
  if (!a.human_approved) return null;
  return compact({
    '@context': 'https://schema.org', '@type': 'Article', headline: a.title, description: a.dek ?? undefined, inLanguage: 'ja',
    url: abs(origin, `/learn/${a.slug}/`), dateModified: a.updated_at.slice(0, 10),
    audience: a.audience === 'public' ? { '@type': 'PeopleAudience', audienceType: '一般' } : { '@type': 'MedicalAudience', audienceType: 'Clinician' },
    citation: cited.map((e) => compact({ '@type': 'ScholarlyArticle', name: e.title_original, identifier: identifiers(e.identifiers), sameAs: sameAs(e.identifiers) })),
    isPartOf: { '@type': 'WebSite', name: SITE_NAME },
  });
}

/** <script type="application/ld+json"> に入れても終端されないようにする */
export function ldJson(x: Json | Json[]): string {
  return JSON.stringify(x).replace(/</g, '\\u003c');
}
