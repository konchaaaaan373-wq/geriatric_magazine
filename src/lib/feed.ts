/**
 * 更新情報の RSS（/feed.xml、2026-12-11）。サイトマップと同じく、public チャンネルの人の承認を経たページと、
 * 運営者が公開を承認した編集初版（ADR-0019。説明に「医学監修前」を明示）だけを載せる。
 * 新しい版の公開（改訂）も追えるよう、guid に版の番号を含める（同じ URL でも改訂ごとに新しい項目になる）。
 * 画面（Astro）から切り離した純粋な関数にして、試験で入力を与えて確かめられるようにする。
 */
import type { AssetView, EvidenceView } from '../../pipeline/snapshot-types';
import { isPublished, type Issue } from '../../pipeline/issues';
import { evidencePublished } from './sitemap';
import { EDITORIAL_LABEL } from '../../pipeline/editorial-publication';

export interface FeedItem { title: string; path: string; guid: string; date: string | null; category: string; description: string }
export interface FeedInput {
  /** 目録で URL が決まり、版がある基本概念・基準のページ（label は「領域名・ページの種類」） */
  reference: { path: string; asset: AssetView; label: string }[];
  evidence: EvidenceView[];
  articles: AssetView[];
  issues: Issue[];
  /** 編集初版（監修済みの版がある URL は呼出側で外す）。日付は公開を承認した日。revisedOn は承認済みの改訂の日 */
  editorial?: { path: string; title: string; isReference: boolean; label: string; approvedOn: string; revisedOn: string | null }[];
}

/** 載せる件数の上限（新しい順） */
export const FEED_LIMIT = 150;
const publishedAt = (a: AssetView) => a.revisions?.at(-1)?.published_at ?? a.updated_at;

export function feedItems(i: FeedInput, limit = FEED_LIMIT): FeedItem[] {
  const items: FeedItem[] = [
    ...i.reference.filter((p) => p.asset.human_approved).map((p) => ({
      title: p.asset.title, path: p.path, guid: `${p.path}#v${p.asset.version_no}`, date: publishedAt(p.asset), category: '基本概念・基準', description: p.label,
    })),
    ...i.evidence.filter(evidencePublished).map((e) => {
      const path = `/evidence/${e.evidence_id}/`;
      const approvedSummary = e.summary?.human_approved ? e.summary : null;
      // 日付は、承認済みの要約があればその最新の公開日時（改訂・書誌カードのあとの要約の公開も新しい日付で並ぶ）。
      // なければ掲載日（listed_at は最初の公開日時）
      const date = approvedSummary?.revisions?.at(-1)?.published_at ?? e.listed_at ?? null;
      // guid は日付と同じ単位で変える。書誌カードはスナップショットに公開の履歴がなく改訂の日付を示せないため、
      // 版の番号を入れない（改訂を、古い日付の新しい項目として見せない）
      const version = approvedSummary ? `s${approvedSummary.version_no}` : 'card';
      return {
        title: e.title_ja?.text ?? e.title_original, path, guid: `${path}#${version}`, date, category: '最新研究',
        description: [e.design?.label_ja, e.journal].filter(Boolean).join('・'),
      };
    }),
    ...i.articles.filter((a) => a.human_approved).map((a) => ({
      title: a.title, path: `/learn/${a.slug}/`, guid: `/learn/${a.slug}/#v${a.version_no}`, date: publishedAt(a), category: '読みもの', description: a.dek ?? '',
    })),
    ...i.issues.filter(isPublished).map((x) => ({
      title: x.title, path: `/issues/${x.issue_id}/`, guid: `/issues/${x.issue_id}/`, date: x.published_at, category: '月号', description: 'その月に公開・更新したページの目次',
    })),
    ...(i.editorial ?? []).map((e) => {
      const date = e.revisedOn ?? e.approvedOn;
      return { title: e.title, path: e.path, guid: `${e.path}#e${date}`, date, category: e.isReference ? '基本概念・基準' : '解説', description: `${e.label}・${EDITORIAL_LABEL}` };
    }),
  ];
  // 新しい順。日付のないものは後ろに、同じ日付は URL の順で並びを固定する
  return items.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || a.path.localeCompare(b.path)).slice(0, limit);
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const rfc822 = (iso: string) => new Date(iso).toUTCString();

export function rssXml(items: FeedItem[], o: { absoluteUrl: (path: string) => string; title: string; description: string; fallbackDate: string }): string {
  const built = items.find((x) => x.date)?.date ?? o.fallbackDate;
  const entry = (x: FeedItem) => [
    '    <item>',
    `      <title>${esc(x.title)}</title>`,
    `      <link>${esc(o.absoluteUrl(x.path))}</link>`,
    `      <guid isPermaLink="false">${esc(o.absoluteUrl(x.guid))}</guid>`,
    ...(x.date ? [`      <pubDate>${rfc822(x.date)}</pubDate>`] : []),
    `      <category>${esc(x.category)}</category>`,
    ...(x.description ? [`      <description>${esc(x.description)}</description>`] : []),
    '    </item>',
  ].join('\n');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${esc(o.title)}</title>`,
    `    <link>${esc(o.absoluteUrl('/'))}</link>`,
    `    <atom:link href="${esc(o.absoluteUrl('/feed.xml'))}" rel="self" type="application/rss+xml" />`,
    `    <description>${esc(o.description)}</description>`,
    '    <language>ja</language>',
    `    <lastBuildDate>${rfc822(built)}</lastBuildDate>`,
    ...items.map(entry),
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');
}
