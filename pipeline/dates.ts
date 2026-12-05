/**
 * 部分的な日付。年・月までしか分からない場合は精度を保持し、日を創作しない。
 */
export type DatePrecision = 'year' | 'month' | 'day';
export interface PartialDate {
  iso: string; // YYYY-MM-DD（不明部分は 01 で埋めるが、precision で区別する）
  precision: DatePrecision;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
  spring: 3, summer: 6, fall: 9, autumn: 9, winter: 12,
};

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * PostgreSQL の date 列の値を YYYY-MM-DD にする。node-pg は date を「その日のローカル時刻0時」の Date で返すため、
 * toISOString() を使うと UTC より東（日本時間など）で前日になる。ローカルの年・月・日で組み立てる。
 */
export function sqlDateOnly(d: unknown): string | null {
  if (d instanceof Date) return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return d == null ? null : String(d).slice(0, 10);
}

/** PubMed の pubdate（例："2022 May 6", "2025 Apr-Jun 01", "2024 Nov", "2021"）を解釈する */
export function parsePubmedDate(text: string | null | undefined): PartialDate | null {
  if (!text) return null;
  const t = text.trim();
  const m = /^(\d{4})(?:\s+([A-Za-z]+)(?:-[A-Za-z]+)?(?:\s+(\d{1,2}))?)?/.exec(t);
  if (!m) return null;
  const year = Number(m[1]);
  const rawMonth = m[2]?.toLowerCase();
  const month = rawMonth ? (MONTHS[rawMonth] ?? MONTHS[rawMonth.slice(0, 3)]) : undefined;
  // 季節・範囲表記（"Apr-Jun 01"）の日は号の表記であり発行日ではないため、範囲がある場合は月精度に留める
  const isRange = /^[0-9]{4}\s+[A-Za-z]+-[A-Za-z]+/.test(t);
  const day = !isRange && m[3] ? Number(m[3]) : undefined;
  if (!month) return { iso: `${year}-01-01`, precision: 'year' };
  if (!day) return { iso: `${year}-${pad(month)}-01`, precision: 'month' };
  return { iso: `${year}-${pad(month)}-${pad(day)}`, precision: 'day' };
}

export function formatPartialDateJa(d: PartialDate | null): string {
  if (!d) return '日付不明';
  const [y, m, day] = d.iso.split('-').map(Number);
  if (d.precision === 'year') return `${y}年`;
  if (d.precision === 'month') return `${y}年${m}月`;
  return `${y}年${m}月${day}日`;
}
