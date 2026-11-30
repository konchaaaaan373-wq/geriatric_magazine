/**
 * 日本語・英語・識別子を扱う最小の検索正規化（依存ライブラリなし）。
 * - NFKC で全角英数・半角カナを統一し、小文字化
 * - カタカナをひらがなに寄せる（「フレイル」「ふれいる」を同一視）
 * - 空白・記号を除いて部分一致
 * 形態素解析は行わない。全文検索が必要になれば Pagefind 等を検討する（ADR-0004）。
 */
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
  ai: boolean;    // 訳題がAI下書き
  x: boolean;     // 撤回
}

export interface Filters {
  q: string;
  topic: string;
  design: string;
  year: string;
  lang: string;
  sort: 'new' | 'old' | 'title';
}

export function filterAndSort(items: IndexItem[], f: Filters, keys?: Map<string, string>): IndexItem[] {
  const q = normalizeForSearch(f.q);
  const out = items.filter((it) => {
    if (f.topic && !it.tp.includes(f.topic)) return false;
    if (f.design && it.dc !== f.design) return false;
    if (f.year && !it.y.startsWith(f.year)) return false;
    if (f.lang && !it.lg.includes(f.lang)) return false;
    if (q) {
      const key = keys?.get(it.id) ?? normalizeForSearch([it.t, it.o, it.j, it.d, it.id, ...it.ids].join(' '));
      if (!key.includes(q)) return false;
    }
    return true;
  });
  const cmp: Record<Filters['sort'], (a: IndexItem, b: IndexItem) => number> = {
    new: (a, b) => b.y.localeCompare(a.y) || a.id.localeCompare(b.id),
    old: (a, b) => a.y.localeCompare(b.y) || a.id.localeCompare(b.id),
    title: (a, b) => a.o.localeCompare(b.o, 'en'),
  };
  return out.sort(cmp[f.sort]);
}
