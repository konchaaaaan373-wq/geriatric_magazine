/**
 * 日本語・英語・識別子を扱う最小の検索正規化（依存ライブラリなし）。
 * - NFKC で全角英数・半角カナを統一し、小文字化
 * - カタカナをひらがなに寄せる（「フレイル」「ふれいる」を同一視）
 * - 空白・記号を除いて部分一致
 * - 空白で区切った語はすべてを含むもの（AND）。各語は同義語・略語に広げる（OR、src/lib/search-vocab.ts）
 * - 題名・誌名・研究デザイン・識別子に加え、テーマ名でも当てる
 * 形態素解析は行わない。全文検索が必要になれば Pagefind 等を検討する（ADR-0004）。
 */
import { SYNONYM_GROUPS, type SynonymGroups } from './search-vocab.ts';

export function normalizeForSearch(s: string): string {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\s　・,，、。.:：;；()（）「」『』【】\[\]"'’“”\-‐–—/]/g, '');
}

export interface IndexItem {
  id: string;
  t: string;      // 表示題（訳題または原題）
  o: string;      // 原題
  d: string;      // 研究デザインのラベル
  dc: string;     // 研究デザインのコード
  y: string;      // 出版日 ISO（YYYY-MM-DD、精度は dl に反映）
  dl: string;     // 出版日の表示
  j: string;      // 誌名略
  lg: string[];   // 言語コード
  tp: string[];   // テーマID
  ids: string[];  // DOI/PMID/PMCID
  source?: { label: string; href: string } | null; // 登録された識別子型から作る。旧索引では省略可
  r: boolean;     // 人の承認済み要約あり
  c?: boolean;    // 要約は未承認だが、書誌カードは人の承認済み（ADR-0015）。旧索引では省略
  ai: boolean;    // 訳題がAI下書き
  x: boolean;     // 撤回
  ld?: string;    // 掲載日時 ISO（docs/design/site-definition.md §4）。掲載の履歴があるものだけ
  ldl?: string;   // 掲載日の表示（日本時間）
}

export interface Filters {
  q: string;
  topic: string;
  design: string;
  year: string;
  lang: string;
  sort: 'new' | 'old' | 'title' | 'listed';
}

/** 検索の対象文字列。c は区切りを除いた形（部分一致）、w は区切りを残した形（略語を語として当てる） */
export interface SearchKeys { c: string; w: string }

/** 任意の文字列から検索の対象文字列を作る（研究以外の索引：基本概念・読みもの・テーマでも使う） */
export function textKeys(text: string): SearchKeys {
  return { c: normalizeForSearch(text), w: text.normalize('NFKC').toLowerCase() };
}

/** 検索の対象文字列（正規化済み）。テーマ名を含める */
export function searchKey(it: IndexItem, topicNames: Record<string, string> = {}): SearchKeys {
  return textKeys([it.t, it.o, it.j, it.d, it.id, ...it.ids, ...it.tp.map((t) => topicNames[t] ?? '')].join(' '));
}

/**
 * 検索語の候補。re があれば区切りを残した形に対して語として当てる。
 * 辞書に大文字で書いた略語（ADL・MCI・RCT など）は、他の英単語の一部（badly・deadline の adl など）に当てない。
 */
export interface Term { s: string; re?: RegExp }

const ABBREVIATION = /^[A-Z][A-Z0-9]{1,5}$/;
const escapeRe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function termOf(raw: string): Term | null {
  const s = normalizeForSearch(raw);
  if (!s) return null;
  // 前後が英数字でないこと。複数形の s は許す（ADLs）
  return ABBREVIATION.test(raw.trim()) ? { s, re: new RegExp(`(^|[^a-z0-9])${escapeRe(s)}s?([^a-z0-9]|$)`) } : { s };
}

/** 正規化した語 → 同じ組の語（自分を含む）。辞書は一度だけ作る */
const expansionCache = new WeakMap<SynonymGroups, Map<string, Term[]>>();
function expansionIndex(groups: SynonymGroups): Map<string, Term[]> {
  let m = expansionCache.get(groups);
  if (m) return m;
  m = new Map();
  for (const g of groups) {
    const byS = new Map<string, Term>();
    for (const raw of g) {
      const t = termOf(raw);
      if (t && !byS.has(t.s)) byS.set(t.s, t);
    }
    const terms = [...byS.values()];
    for (const t of terms) {
      const prev = m.get(t.s) ?? [];
      m.set(t.s, [...prev, ...terms.filter((x) => !prev.some((p) => p.s === x.s))]);
    }
  }
  expansionCache.set(groups, m);
  return m;
}

/**
 * 検索語を「語ごとの候補」に分ける。語と語は AND、候補どうしは OR。
 * 語が同義語の組のどれかと一致すれば、その組の語すべてを候補にする（「多剤併用」→ polypharmacy など）。
 * 空白を含む同義語（"systematic review" など）に一致する入力は、語に分けずにひとまとまりで扱う。
 * 辞書にない語は、そのまま部分一致で探す。
 */
export function expandQuery(q: string, groups: SynonymGroups = SYNONYM_GROUPS): Term[][] {
  const idx = expansionIndex(groups);
  const whole = normalizeForSearch(q);
  if (!whole) return [];
  if (idx.has(whole)) return [idx.get(whole)!];
  return q.split(/[\s　]+/).map(normalizeForSearch).filter(Boolean).map((t) => idx.get(t) ?? [{ s: t }]);
}

const matches = (k: SearchKeys, t: Term) => (t.re ? t.re.test(k.w) : k.c.includes(t.s));

/** 語ごとの候補（expandQuery の結果）をすべて満たすか。語と語は AND、候補どうしは OR */
export const matchesTerms = (k: SearchKeys, terms: Term[][]): boolean => terms.every((alts) => alts.some((a) => matches(k, a)));

export function filterAndSort(items: IndexItem[], f: Filters, keys?: Map<string, SearchKeys>, groups: SynonymGroups = SYNONYM_GROUPS, topicNames: Record<string, string> = {}): IndexItem[] {
  const terms = expandQuery(f.q, groups);
  const out = items.filter((it) => {
    if (f.topic && !it.tp.includes(f.topic)) return false;
    if (f.design && it.dc !== f.design) return false;
    if (f.year && !it.y.startsWith(f.year)) return false;
    if (f.lang && !it.lg.includes(f.lang)) return false;
    if (terms.length) {
      const key = keys?.get(it.id) ?? searchKey(it, topicNames);
      if (!matchesTerms(key, terms)) return false;
    }
    return true;
  });
  const cmp: Record<Filters['sort'], (a: IndexItem, b: IndexItem) => number> = {
    new: (a, b) => b.y.localeCompare(a.y) || a.id.localeCompare(b.id),
    old: (a, b) => a.y.localeCompare(b.y) || a.id.localeCompare(b.id),
    title: (a, b) => a.o.localeCompare(b.o, 'en'),
    // 掲載が新しい順。掲載日のないものは後ろに、出版日の新しい順で
    listed: (a, b) => (b.ld ?? '').localeCompare(a.ld ?? '') || b.y.localeCompare(a.y) || a.id.localeCompare(b.id),
  };
  return out.sort(cmp[f.sort]);
}
