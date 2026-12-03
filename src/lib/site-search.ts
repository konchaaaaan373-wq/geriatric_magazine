/**
 * サイト内の横断検索（基本概念・基準／研究／読みもの／テーマ）。依存ライブラリなし。
 * - 研究は既存の /evidence/index.json（IndexItem）と filterAndSort をそのまま使う（研究一覧と同じ結果になる）
 * - それ以外は /search/index.json（SiteItem）。どちらもスナップショット（＝チャネルで選別済み）からだけ作るため、
 *   公開版には人の承認済みのページしか入らない（scripts/verify-public-build.ts で検査）
 * - 語の扱い（正規化・同義語・略語・AND）は src/lib/search.ts と同じ
 * 形態素解析・全文検索は行わない。本文まで探す必要が出たら Pagefind 等を検討する（ADR-0004）。
 */
import { expandQuery, filterAndSort, matchesTerms, normalizeForSearch, textKeys, type IndexItem, type SearchKeys } from './search.ts';
import { SYNONYM_GROUPS, type SynonymGroups } from './search-vocab.ts';

export type SiteKind = 'reference' | 'evidence' | 'learn' | 'topic';
/** 結果の並び順（医療者が最も引く基準を先に、テーマは束ねる入口なので最後） */
export const KIND_ORDER: readonly SiteKind[] = ['reference', 'evidence', 'learn', 'topic'];
export const KIND_LABEL: Record<SiteKind, string> = { reference: '基本概念・基準', evidence: '研究', learn: '読みもの', topic: 'テーマ' };

/** 研究以外の索引の1件。リンク先は、このチャネルで表示できるページだけ */
export interface SiteItem {
  k: Exclude<SiteKind, 'evidence'>;
  t: string;          // 題
  m: string;          // 補足の表示（領域・ページの種類・対象など）
  h: string;          // リンク先
  x: string;          // 表示しない検索語（英名・領域名・テーマ名など）
  /** 試作版だけ：編集の状態の表示（公開版には付けない。公開版の項目はすべて人の承認済み） */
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

export const siteKey = (it: SiteItem): SearchKeys => textKeys(`${it.t} ${it.m} ${it.x}`);

/** 題そのものに語が含まれる項目を先に（同じ順位なら索引の順＝編集上の順） */
function rank(it: SiteItem, whole: string): number {
  const t = normalizeForSearch(it.t);
  return t === whole ? 0 : t.includes(whole) ? 1 : 2;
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
      .map((it, i) => ({ it, i, r: rank(it, whole) }))
      .sort((a, b) => a.r - b.r || a.i - b.i)
      .map((x) => x.it);
    return { kind, total: hits.length, items: hits.slice(0, cap) };
  });
}

/** 検索できる公開ページがあるか（テーマだけでは検索欄を出さない：テーマ名は目録で足りる） */
export const isSearchable = (c: { reference: number; evidence: number; learn: number }): boolean => c.reference + c.evidence + c.learn > 0;
