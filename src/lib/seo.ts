/**
 * 構造化データ（JSON-LD）と canonical の組み立て（ADR-0013）。
 *
 * 方針（Google 検索セントラルの公開文書を 2026-11-30 に検索結果の要約で確認。直接の閲覧は開発環境のネットワーク制限で未確認）
 * - 構造化データは、ページに見えている内容だけを記述する。人の承認を経て公開中の版（human_approved）にだけ付ける。
 * - Article：headline・datePublished・dateModified・author（Person または Organization。name には名前だけ）・publisher。
 *   実在の執筆者は、公開表示に同意し署名した人だけ（credits）。それ以外は編集部（Organization）。架空の人物を作らない。
 * - BreadcrumbList：2件以上の ListItem。最後の項目の item は省略可（含めても良い）。
 * - 画像（基準表の SVG）：ImageObject に contentUrl と creator・creditText。利用許諾（license）は方針が決まるまで書かない。
 * - AI による検索機能のための特別なマークアップは求められていない。通常の SEO（明確な見出し・本文の HTML の表・原典リンク）で対応する。
 */
import { loadOrganization } from './organization';
import type { AssetView } from '../../pipeline/snapshot-types';
import type { Crumb } from '../../pipeline/reference/catalog';
import { absoluteUrl, siteOrigin } from './data';

export const SITE_NAME = '老年医学マガジン';
// 運営者が決まれば、その名称を発行者にする（data/site/organization.json。未定のあいだはサイト名）
const ORG = loadOrganization();
export const PUBLISHER = { '@type': 'Organization', name: ORG.operator.name ?? SITE_NAME, url: ORG.operator.url ?? `${siteOrigin}/` } as const;
export const EDITORIAL_BOARD = { '@type': 'Organization', name: `${SITE_NAME}編集部`, url: absoluteUrl('/about/') } as const;

export type JsonLd = Record<string, unknown>;

export function breadcrumbJsonLd(items: Crumb[]): JsonLd | null {
  if (items.length < 2) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.label, item: absoluteUrl(c.href) })),
  };
}

export interface ArticleLdInput {
  asset: AssetView;
  path: string;
  description: string;
  images?: { url: string; caption: string }[];
  citations?: string[];
}

/** 公開中の版だけ。未承認なら null（構造化データを付けない） */
export function articleJsonLd(x: ArticleLdInput): JsonLd | null {
  const a = x.asset;
  if (!a.human_approved) return null;
  const authors = (a.credits ?? []).filter((c) => c.role === 'author' || c.role === 'co_author').map((c) => ({ '@type': 'Person', name: c.display_name }));
  const reviewers = (a.credits ?? []).filter((c) => c.role === 'reviewer').map((c) => ({ '@type': 'Person', name: c.display_name }));
  const published = a.revisions?.[0]?.published_at ?? a.updated_at;
  const modified = a.revisions?.at(-1)?.published_at ?? a.updated_at;
  const ld: JsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: a.title,
    description: x.description,
    inLanguage: 'ja',
    datePublished: published,
    dateModified: modified,
    author: authors.length ? authors : [EDITORIAL_BOARD],
    publisher: PUBLISHER,
    mainEntityOfPage: { '@type': 'WebPage', '@id': absoluteUrl(x.path) },
    url: absoluteUrl(x.path),
  };
  if (reviewers.length) ld['reviewedBy'] = reviewers; // schema.org の WebPage の属性。表示している監修者だけ
  if (x.images?.length) {
    ld['image'] = x.images.map((im) => ({
      '@type': 'ImageObject', contentUrl: absoluteUrl(im.url), caption: im.caption,
      creator: EDITORIAL_BOARD, creditText: SITE_NAME,
    }));
  }
  if (x.citations?.length) ld['citation'] = x.citations;
  return ld;
}

export function websiteJsonLd(): JsonLd {
  return { '@context': 'https://schema.org', '@type': 'WebSite', name: SITE_NAME, url: `${siteOrigin}/`, inLanguage: 'ja', publisher: PUBLISHER };
}

/** <script type="application/ld+json"> に安全に埋め込む（</script> などを閉じさせない） */
export function serializeJsonLd(ld: JsonLd): string {
  return JSON.stringify(ld).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}
