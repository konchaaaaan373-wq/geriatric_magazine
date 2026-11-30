/**
 * 版の差分（監修作業台）。本文を段落・箇条の単位に並べ、最長共通部分列で追加・削除・変更を求める。
 * 変更された段落は文字単位の差分も出す（日本語は語の区切りがないため文字単位）。外部ライブラリは使わない。
 */
import type { BodySection } from '../editorial.ts';

export interface Unit { section: string; text: string }
export type CharOp = { op: 'same' | 'add' | 'del'; text: string };
export type DiffOp =
  | { op: 'same'; unit: Unit }
  | { op: 'add'; unit: Unit }
  | { op: 'del'; unit: Unit }
  | { op: 'change'; from: Unit; to: Unit; chars: CharOp[] };

export function units(body: { sections: BodySection[] } | BodySection[]): Unit[] {
  const sections = Array.isArray(body) ? body : body.sections;
  const out: Unit[] = [];
  for (const s of sections) {
    out.push({ section: s.heading, text: `【${s.heading || '本文'}】` });
    for (const b of s.blocks) for (const t of b.type === 'paragraphs' ? b.text : b.items) out.push({ section: s.heading, text: t });
  }
  return out;
}

function lcs<T>(a: T[], b: T[], eq: (x: T, y: T) => boolean): [number, number][] {
  const n = a.length, m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i]![j] = eq(a[i]!, b[j]!) ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
  const pairs: [number, number][] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (eq(a[i]!, b[j]!)) { pairs.push([i, j]); i++; j++; } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) i++; else j++;
  }
  return pairs;
}

export function charDiff(a: string, b: string): CharOp[] {
  const A = [...a], B = [...b];
  // 長すぎる段落は丸ごと置き換えとして扱う（計算量の上限）
  if (A.length * B.length > 4_000_000) return [{ op: 'del', text: a }, { op: 'add', text: b }];
  const pairs = lcs(A, B, (x, y) => x === y);
  const out: CharOp[] = [];
  const push = (op: CharOp['op'], t: string) => { if (!t) return; const last = out.at(-1); if (last?.op === op) last.text += t; else out.push({ op, text: t }); };
  let i = 0, j = 0;
  for (const [pi, pj] of [...pairs, [A.length, B.length] as [number, number]]) {
    push('del', A.slice(i, pi).join(''));
    push('add', B.slice(j, pj).join(''));
    if (pi < A.length) push('same', A[pi]!);
    i = pi + 1; j = pj + 1;
  }
  return out;
}

/** 段落の差分。削除と追加が隣り合い同じ節なら「変更」として文字差分を付ける */
export function diffUnits(from: Unit[], to: Unit[]): DiffOp[] {
  const pairs = lcs(from, to, (x, y) => x.text === y.text);
  const raw: DiffOp[] = [];
  let i = 0, j = 0;
  for (const [pi, pj] of [...pairs, [from.length, to.length] as [number, number]]) {
    const dels = from.slice(i, pi), adds = to.slice(j, pj);
    const k = Math.min(dels.length, adds.length);
    for (let x = 0; x < k; x++) {
      if (dels[x]!.section === adds[x]!.section) raw.push({ op: 'change', from: dels[x]!, to: adds[x]!, chars: charDiff(dels[x]!.text, adds[x]!.text) });
      else { raw.push({ op: 'del', unit: dels[x]! }); raw.push({ op: 'add', unit: adds[x]! }); }
    }
    for (const d of dels.slice(k)) raw.push({ op: 'del', unit: d });
    for (const a of adds.slice(k)) raw.push({ op: 'add', unit: a });
    if (pi < from.length) raw.push({ op: 'same', unit: from[pi]! });
    i = pi + 1; j = pj + 1;
  }
  return raw;
}

export function diffSummary(ops: DiffOp[]): { added: number; removed: number; changed: number } {
  return {
    added: ops.filter((o) => o.op === 'add').length,
    removed: ops.filter((o) => o.op === 'del').length,
    changed: ops.filter((o) => o.op === 'change').length,
  };
}
