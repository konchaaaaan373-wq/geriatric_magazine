/**
 * 研究ページの「30秒サマリー」（現場への一言）と職種のタグ（2026-12-11 本人の要望）。
 * 値は研究要約の版（evidence_summary）の extra に置く（docs/data-spec.md §5）：
 *   extra.bottom_line：現場への一言。2〜3行（文字列の配列。1つの文字列も受け付ける）
 *   extra.professions：関係する職種のコード（physician / nursing / pharmacy / rehabilitation / care）
 * 公開版では人の承認済みの要約だけから出す（承認前の一言を公開しない）。一言がなければ何も出さない（空の枠を置かない）。
 * 行数の上限は表示で切らない。超えた要約は公開ゲート（pipeline/published-snapshot.ts）で止める。
 */
import type { AssetView } from '../../pipeline/snapshot-types';
import { BRIEF_MAX_LINES, briefLines, briefStrings } from '../../pipeline/evidence-brief';

export { BRIEF_MAX_LINES };
export const PROFESSIONS = ['physician', 'nursing', 'pharmacy', 'rehabilitation', 'care'] as const;
export type Profession = (typeof PROFESSIONS)[number];
export const PROFESSION_LABEL: Record<Profession, string> = { physician: '医師', nursing: '看護', pharmacy: '薬剤', rehabilitation: 'リハ', care: '介護' };

/** 職種のコードを決まった順（医師・看護・薬剤・リハ・介護）に並べ、知らないコードと重複を除く */
export function professionsOf(v: unknown): Profession[] {
  const set = new Set(briefStrings(v));
  return PROFESSIONS.filter((p) => set.has(p));
}

/** overLimit：一言が上限の行数を超えている（試作版で直す箇所を示す。公開版には出ない） */
export interface EvidenceBrief { lines: string[]; professions: Profession[]; approved: boolean; overLimit: boolean }

/**
 * 表示する30秒サマリー。公開版（preview=false）では承認済みの要約だけ。
 * 撤回された論文には出さない（「根拠として扱わない」という撤回の確認と食い違わせない）。
 * 一言がなければ null（職種のタグだけの枠は出さない）。
 */
export function evidenceBrief(summary: AssetView | null | undefined, preview: boolean, retracted = false): EvidenceBrief | null {
  if (!summary || retracted || (!preview && !summary.human_approved)) return null;
  const lines = briefLines(summary.extra);
  if (lines.length === 0) return null;
  return { lines, professions: professionsOf(summary.extra['professions']), approved: summary.human_approved, overLimit: lines.length > BRIEF_MAX_LINES };
}
