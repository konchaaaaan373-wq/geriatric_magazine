/**
 * 記事・要約の本文に出てくる数値を取り出し、根拠の研究の照合済みの値と突き合わせる。
 * 目的は監修者の確認を速くすること。一致しても医学的に正しい記述であることは保証しない（人が読む）。
 */

export type TokenRole = 'claim' | 'ci_level' | 'reference' | 'year';

export interface NumberToken {
  raw: string;
  value: number;
  /** 小数点以下の桁数（丸めの許容に使う） */
  decimals: number;
  start: number;
  role: TokenRole;
}

/** 数値の候補（根拠側）。verified は人が照合済みか */
export interface NumberSource {
  value: number;
  verified: boolean;
  label: string;
  evidenceId: string;
  outcomeId?: number;
  fieldKey?: string;
  /** 基本概念の基準行（ADR-0012） */
  criterionId?: number;
}

export type MatchStatus = 'verified' | 'unverified' | 'unmatched';

export interface TokenMatch {
  token: NumberToken;
  status: MatchStatus;
  matches: NumberSource[];
}

// 負号（ASCII の - と Unicode の −）は、直前が英字・数字でないときだけ符号として読む（「差は−2.02」は負の値）。
// 「1-2」「3−6か月」のような範囲や「COVID-19」の連結符は符号にしない。
const NUM = /(?<![\d.])(?:(?<![A-Za-z\p{N}])([-\u2212]))?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(?![\d])/gu;

/** 0 から遠ざかる方向に丸める（負の値も正の値と同じ桁で揃える） */
function roundTo(v: number, f: number): number {
  return (Math.sign(v) * Math.round(Math.abs(v) * f)) / f;
}

export function extractNumbers(input: string): NumberToken[] {
  const out: NumberToken[] = [];
  // URL の中の数字（PMID・DOI など）は主張ではない。位置を保つため同じ長さの空白に置き換える
  const text = input.replace(/https?:\/\/[^\s）)」]+/g, (u) => ' '.repeat(u.length));
  for (const m of text.matchAll(NUM)) {
    const raw = m[0];
    const start = m.index!;
    const magnitude = Number(`${m[2]}${m[3] ? `.${m[3]}` : ''}`.replace(/,/g, ''));
    const value = m[1] ? -magnitude : magnitude;
    const decimals = m[3]?.length ?? 0;
    const before = text.slice(Math.max(0, start - 1), start);
    const after = text.slice(start + raw.length, start + raw.length + 6);
    let role: TokenRole = 'claim';
    const lead = text.slice(Math.max(0, start - 8), start);
    if (before === '[' && after.startsWith(']')) role = 'reference';
    else if (start === 0 && /^[.．]\s/.test(after)) role = 'reference'; // 番号付きの出典リスト「1. 」
    else if (/(?:Table|Fig(?:ure)?\.?|表|図|Supplement(?:ary)?)\s*S?$/i.test(lead)) role = 'reference';
    else if (/^%\s*(?:片側|両側)?\s*(?:CI|信頼区間)/.test(after) || /^%(?:片側|両側)CI/.test(after)) role = 'ci_level';
    else if (decimals === 0 && value >= 1900 && value <= 2100 && /^(?:年|\)|）|\.|,|，| ?\[)/.test(after)) role = 'year';
    out.push({ raw, value, decimals, start, role });
  }
  return out;
}

/** 本文の表記の桁で丸めて一致するか（例：本文 0.98 と値 0.981 は一致、本文 4 と値 4.04 は不一致） */
export function sameNumber(token: NumberToken, v: number): boolean {
  if (!Number.isFinite(v)) return false;
  // 整数で書かれた数値は、人数・週数などの数え上げとして厳密に一致させる（0.98 を「1」と読まない）
  const proportion = v !== 0 && Math.abs(v) < 1;
  if (token.decimals === 0) return v === token.value || (proportion && roundTo(v * 100, 10) === token.value);
  const f = 10 ** token.decimals;
  if (roundTo(v, f) === token.value) return true;
  // 割合を 0〜1 で持っている場合（本文 43.5% と値 0.435）
  if (proportion && roundTo(v * 100, f) === token.value) return true;
  return false;
}

export function matchNumbers(text: string, sources: NumberSource[]): TokenMatch[] {
  return extractNumbers(text)
    .filter((t) => t.role === 'claim')
    .map((token) => {
      const matches = sources.filter((s) => sameNumber(token, s.value));
      const status: MatchStatus = matches.some((s) => s.verified) ? 'verified' : matches.length ? 'unverified' : 'unmatched';
      return { token, status, matches };
    });
}

/** 文字列の中の数値をすべて根拠候補にする（結果の名前・対象・注記など。照合状態は持ち主に従う） */
export function numbersInText(text: string | null | undefined, base: Omit<NumberSource, 'value'>): NumberSource[] {
  if (!text) return [];
  return extractNumbers(text).filter((t) => t.role === 'claim').map((t) => ({ ...base, value: t.value }));
}
