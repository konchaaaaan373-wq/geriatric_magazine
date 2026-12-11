/**
 * 研究ページの「30秒サマリー」（現場への一言）と職種のタグ（2026-12-11 本人の要望）。
 * 値は研究要約の版（evidence_summary）の extra に置く（docs/data-spec.md §5）：
 *   extra.bottom_line：現場への一言。2〜3行（文字列の配列。1つの文字列も受け付ける）
 *   extra.professions：関係する職種のコード（physician / nursing / pharmacy / rehabilitation / care）
 * 公開版では人の承認済みの要約だけから出す（承認前の一言を公開しない）。値がなければ何も出さない（空の枠を置かない）。
 */
import type { AssetView } from '../../pipeline/snapshot-types';

export const PROFESSIONS = ['physician', 'nursing', 'pharmacy', 'rehabilitation', 'care'] as const;
export type Profession = (typeof PROFESSIONS)[number];
export const PROFESSION_LABEL: Record<Profession, string> = { physician: '医師', nursing: '看護', pharmacy: '薬剤', rehabilitation: 'リハ', care: '介護' };

/** 一言の行数の上限（2〜3行の枠。超えた分は出さず、作業台・取込の側で直す） */
export const BRIEF_MAX_LINES = 3;

const strings = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v : []).filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean);

/** 職種のコードを決まった順（医師・看護・薬剤・リハ・介護）に並べ、知らないコードと重複を除く */
export function professionsOf(v: unknown): Profession[] {
  const set = new Set(strings(v));
  return PROFESSIONS.filter((p) => set.has(p));
}

export interface EvidenceBrief { lines: string[]; professions: Profession[]; approved: boolean }

/** 表示する30秒サマリー。公開版（preview=false）では承認済みの要約だけ。一言も職種もなければ null */
export function evidenceBrief(summary: AssetView | null | undefined, preview: boolean): EvidenceBrief | null {
  if (!summary || (!preview && !summary.human_approved)) return null;
  const lines = strings(summary.extra['bottom_line']).slice(0, BRIEF_MAX_LINES);
  const professions = professionsOf(summary.extra['professions']);
  if (lines.length === 0 && professions.length === 0) return null;
  return { lines, professions, approved: summary.human_approved };
}
