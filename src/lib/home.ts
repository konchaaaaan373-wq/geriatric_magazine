/**
 * トップと横断検索の組み立て（docs/design/home-ia-20261203.md）。純粋な関数だけを置き、画面とビルド時の索引から使う。
 * 入力はスナップショット（public なら人の承認済み・公開中だけ）と目録。ここで「ある」ものは、そのチャネルで表示してよいもの。
 */
import type { AssetView, EvidenceView, TopicView } from '../../pipeline/snapshot-types';
import { pageTypeLabel, type CatalogPage, type ReferenceCluster } from '../../pipeline/reference/catalog';
import { EDITORIAL_LABEL, editorialTone } from './labels';
import { articleSearchKind, type SiteItem } from './site-search';

export interface RefPageEntry { cluster: ReferenceCluster; page: CatalogPage; path: string; asset: AssetView | undefined }

/**
 * トップの研究の並び（docs/design/site-definition.md §4）。
 * 掲載日のある研究が一つでもあれば「新しく掲載した研究」（掲載日の新しい順）、なければ「出版日の新しい研究」。
 * 掲載日の並びでも、掲載日のないものは出版日の新しい順で後ろに置く。
 */
export function latestEvidence(list: EvidenceView[], limit = 5): { by: 'listed' | 'published'; items: EvidenceView[] } {
  const byPub = (a: EvidenceView, b: EvidenceView) => (b.pub_date?.iso ?? '').localeCompare(a.pub_date?.iso ?? '') || a.evidence_id.localeCompare(b.evidence_id);
  const by = list.some((e) => e.listed_at) ? 'listed' : 'published';
  const items = [...list].sort(by === 'listed' ? (a, b) => (b.listed_at ?? '').localeCompare(a.listed_at ?? '') || byPub(a, b) : byPub).slice(0, limit);
  return { by, items };
}

/**
 * トップの「よく使う基準」（2026-12-17 本人の要望：よく使う診断基準・評価法へ、領域のページを経ずに移れる近道）。
 * 名前は行き先のページの題と同じ版の表記。図像は領域のもの。公開されているページのあるものだけを、この順で並べる。
 * SPPB などは、ページが公開されたらここに足す（未公開のページへの近道は出さない）。
 */
export interface CriteriaShortcut { name: string; cluster: string; path: string }
export const CRITERIA_SHORTCUTS: readonly CriteriaShortcut[] = [
  { name: 'AWGS 2025', cluster: 'sarcopenia', path: '/reference/sarcopenia/awgs-2025/' },
  { name: 'J-CHS 2020', cluster: 'frailty', path: '/reference/frailty/j-chs-2020/' },
  { name: 'CFS', cluster: 'frailty', path: '/reference/frailty/clinical-frailty-scale/' },
  { name: 'GLIM 2019', cluster: 'malnutrition', path: '/reference/malnutrition/glim/' },
  { name: 'MNA-SF', cluster: 'malnutrition', path: '/reference/malnutrition/mna-sf/' },
  { name: '4AT', cluster: 'delirium', path: '/reference/delirium/four-at/' },
  { name: 'Beers 2023', cluster: 'medication', path: '/reference/medication/beers-2023/' },
  { name: 'STOPP/START', cluster: 'medication', path: '/reference/medication/stopp-start-v3/' },
];
export const criteriaShortcuts = (isPublished: (path: string) => boolean, list: readonly CriteriaShortcut[] = CRITERIA_SHORTCUTS): CriteriaShortcut[] =>
  list.filter((s) => isPublished(s.path));

/** トップの「解説」に並べる解説（基本概念・基準のページを除く。編集初版の型の一部だけを受け取る）。 */
/**
 * 狭い欄（スマートフォンの2列）で、複合語の途中で折り返さないための区切りの候補（2026-12-18）。
 * ブラウザの文節の区切り（word-break: auto-phrase）は長い複合語を一つの塊として扱い、欄に入らないと語の途中で切るため、
 * 欄より長くなりうる名前だけ、意味の切れ目を指定する。ここにない名前はそのまま（区切りを増やすだけで、表示の文字は変えない）。
 */
const PHRASE_BREAKS: Readonly<Record<string, readonly string[]>> = {
  '高齢者総合機能評価（CGA）': ['高齢者総合', '機能評価', '（CGA）'],
  '世界転倒ガイドライン': ['世界転倒', 'ガイドライン'],
};
/** 名前を、折り返してよい位置で区切った断片にする（つなげると元の名前に戻る）。 */
export const phraseParts = (text: string): readonly string[] => PHRASE_BREAKS[text] ?? [text];

export interface HomeArticle { path: string; approvedOn: string; article: { title: string; theme: string; kind: string; reference_id: string | null } }

/**
 * トップの「解説」：基本概念・基準のページ（領域の入口から引ける）を除いた解説から、公開日の新しいものを、領域が重ならないように選ぶ（「新着解説」）。
 * 各領域からは、その領域でいちばん新しい公開日の解説のうち、総論を優先して1本（同じ日なら掲載の順）。
 * 領域の数が足りなければ、残りを公開日の新しい順で足す。
 */
export function pickHomeArticles<T extends HomeArticle>(pages: readonly T[], limit = 6): T[] {
  const order = new Map(pages.map((p, i) => [p, i]));
  const sorted = pages.filter((p) => !p.article.reference_id)
    .sort((a, b) => b.approvedOn.localeCompare(a.approvedOn) || order.get(a)! - order.get(b)!);
  const byTheme = new Map<string, T[]>();
  for (const p of sorted) byTheme.set(p.article.theme, [...(byTheme.get(p.article.theme) ?? []), p]);
  const lead = [...byTheme.values()].map((list) => {
    const newest = list.filter((p) => p.approvedOn === list[0]!.approvedOn);
    return newest.find((p) => p.article.kind === '総論') ?? list[0]!;
  });
  const rest = sorted.filter((p) => !lead.includes(p));
  return [...lead, ...rest].slice(0, limit);
}

/** テーマの件数の表示（0件の種類は書かない） */
export function topicCounts(t: TopicView): string {
  return [t.evidence_ids.length ? `研究 ${t.evidence_ids.length.toLocaleString('ja-JP')}件` : '', t.article_ids.length ? `読みもの ${t.article_ids.length.toLocaleString('ja-JP')}本` : ''].filter(Boolean).join('・');
}

/** 横断検索の索引（研究以外）。テーマのページは載せず、テーマ名は基準・解説を探す語としてだけ使う。preview のときだけ編集状態を付ける */
export function buildSiteIndex(input: {
  reference: RefPageEntry[];
  articles: AssetView[];
  topics: TopicView[];
  preview: boolean;
}): SiteItem[] {
  const topicName = Object.fromEntries(input.topics.map((t) => [t.topic_id, t.name_ja]));
  const state = (a: AssetView) => (input.preview ? { st: { label: EDITORIAL_LABEL[a.editorial_status], tone: editorialTone(a.editorial_status) } } : {});
  const items: SiteItem[] = [];
  for (const e of input.reference) {
    if (!e.asset || (!input.preview && !e.asset.human_approved)) continue;
    // m は表示用。検索は題と x だけ（領域名・ページの種類は x にも入れる）
    items.push({
      k: 'reference', t: e.asset.title, m: `${e.cluster.name}・${pageTypeLabel(e.page)}`, h: e.path,
      x: [e.cluster.name, pageTypeLabel(e.page), e.page.title, e.cluster.name_en, ...e.cluster.topic_ids.map((t) => topicName[t] ?? '')].join(' '), ...state(e.asset),
    });
  }
  for (const a of input.articles) {
    if (!input.preview && !a.human_approved) continue;
    const theme = a.topic_id ? (topicName[a.topic_id] ?? '') : '';
    const k = articleSearchKind(a.audience);
    items.push({ k, t: a.title, m: theme || (k === 'learn' ? '一般向け' : '医療・介護職向け'), h: `/learn/${a.slug}/`, x: [theme, a.dek ?? ''].join(' '), ...state(a) });
  }
  return items;
}
