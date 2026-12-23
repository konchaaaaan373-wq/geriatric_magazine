/**
 * サイト内の横断検索（基本概念・基準／研究／医療・介護職向け解説／一般向け読みもの／テーマ）。依存ライブラリなし。
 * - 研究は既存の /evidence/index.json（IndexItem）と filterAndSort をそのまま使う（研究一覧と同じ結果になる）
 * - それ以外は /search/index.json（SiteItem）。公開版には公開承認を経たスナップショットと編集初版を載せる。
 * - 語の扱い（正規化・同義語・略語・AND）は src/lib/search.ts と同じ
 * 編集初版は本文（b）も部分一致で探す（2026-12-23）。形態素解析は行わない。本数が大きく増えたら Pagefind 等を検討する（ADR-0004）。
 */
import { expandQuery, filterAndSort, matchesTerms, normalizeForSearch, textKeys, type IndexItem, type SearchKeys, type Term } from './search.ts';
import { SYNONYM_GROUPS, type SynonymGroups } from './search-vocab.ts';

export type SiteKind = 'reference' | 'evidence' | 'professional' | 'learn' | 'topic';
/** 結果の並び順（医療者が最も引く基準を先に、テーマは束ねる入口なので最後） */
export const KIND_ORDER: readonly SiteKind[] = ['reference', 'evidence', 'professional', 'learn', 'topic'];
export const KIND_LABEL: Record<SiteKind, string> = { reference: '基本概念・基準', evidence: '研究', professional: '医療・介護職向け解説', learn: '一般向け読みもの', topic: 'テーマ' };

/** 研究以外の索引の1件。リンク先は、このチャネルで表示できるページだけ */
export interface SiteItem {
  k: Exclude<SiteKind, 'evidence'>;
  t: string;          // 題
  m: string;          // 補足の表示（領域・ページの種類・件数など）。検索の対象にしない（「研究 12件」などの生成した文言に当てないため）
  h: string;          // リンク先
  x: string;          // 検索だけに使う語（領域名・ページの種類・英名・テーマ名など）
  /** 本文（編集初版だけ）。検索だけに使い、題・領域での一致より後ろに並べる */
  b?: string;
  /** 試作版だけ：編集中の状態を表示する。公開版の編集初版は補足文で表示する。 */
  st?: { label: string; tone: string };
}

export interface SiteGroup<T = SiteItem | IndexItem> { kind: SiteKind; total: number; items: T[] }

export interface SiteSearchInput {
  site: SiteItem[];
  evidence: IndexItem[];
  /** 種類を1つに絞る（空ならすべて） */
  kind?: SiteKind | '';
  /** 1つの種類に表示する上限（「すべて」のとき）。絞ったときは limitOne */
  limit?: number;
  limitOne?: number;
  siteKeys?: Map<SiteItem, SearchKeys>;
  evidenceKeys?: Map<string, SearchKeys>;
  groups?: SynonymGroups;
  topicNames?: Record<string, string>;
}

export const siteKey = (it: SiteItem): SearchKeys => textKeys(`${it.t} ${it.x} ${it.b ?? ''}`);

/**
 * 題が語と一致する項目を最初に、題に語（同義語を含む）がすべて入っている項目を次に、領域名などでの一致、本文だけでの一致の順に。
 * 同じ順位なら索引の順（＝編集上の順）。「多剤併用」で探したとき、題に「ポリファーマシー」とある項目も題の一致として扱う。
 */
function rank(it: SiteItem, whole: string, terms: Term[][]): number {
  const k = textKeys(it.t);
  if (k.c === whole) return 0;
  if (matchesTerms(k, terms)) return 1;
  return !it.b || matchesTerms(textKeys(`${it.t} ${it.x}`), terms) ? 2 : 3;
}

/**
 * 横断検索。語がなければ空。結果は KIND_ORDER の順で、0件の種類も total=0 で返す（画面で「0件」と示せるように）。
 */
export function siteSearch(q: string, input: SiteSearchInput): SiteGroup[] {
  const groups = input.groups ?? SYNONYM_GROUPS;
  const terms = expandQuery(q, groups);
  if (!terms.length) return [];
  const whole = normalizeForSearch(q);
  const kinds = input.kind ? [input.kind] : KIND_ORDER;
  const cap = input.kind ? (input.limitOne ?? 50) : (input.limit ?? 5);
  return kinds.map((kind) => {
    if (kind === 'evidence') {
      const hits = filterAndSort(input.evidence, { q, topic: '', design: '', year: '', lang: '', sort: 'new' }, input.evidenceKeys, groups, input.topicNames ?? {});
      return { kind, total: hits.length, items: hits.slice(0, cap) };
    }
    const hits = input.site
      .filter((it) => it.k === kind)
      .filter((it) => matchesTerms(input.siteKeys?.get(it) ?? siteKey(it), terms))
      .map((it, i) => ({ it, i, r: rank(it, whole, terms) }))
      .sort((a, b) => a.r - b.r || a.i - b.i)
      .map((x) => x.it);
    return { kind, total: hits.length, items: hits.slice(0, cap) };
  });
}

/** スナップショットの記事は対象読者で分類する。未承認の版を公開できるようにするものではない。 */
export const articleSearchKind = (audience: 'public' | 'professional'): 'learn' | 'professional' =>
  audience === 'public' ? 'learn' : 'professional';

export type SearchCounts = Record<SiteKind, number>;
/** 表示件数は実際の索引と同じ集合から計算する。研究は別の索引を使う。 */
export function countSiteItems(items: readonly SiteItem[], evidence: number): SearchCounts {
  const counts: SearchCounts = { reference: 0, evidence, professional: 0, learn: 0, topic: 0 };
  for (const item of items) counts[item.k]++;
  return counts;
}

/** 検索できる公開ページがあるか（テーマだけでは検索欄を出さない：テーマ名は目録で足りる） */
export const isSearchable = (c: Pick<SearchCounts, 'reference' | 'evidence' | 'professional' | 'learn'>): boolean =>
  c.reference + c.evidence + c.professional + c.learn > 0;
