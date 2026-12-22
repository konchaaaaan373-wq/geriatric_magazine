import { existsSync, readFileSync } from 'node:fs';
import type { EditorialArticle, EditorialPage } from '../editorial-publication';
import { sha256 } from '../hash';
import { parseBands, type Band } from '../../src/lib/tool-assess';
import { ruleFromThresholds, type ThresholdRule } from './threshold';

// 計算ツールの公開の記録（ADR-0020）。
// ツールは、公開済みの基準ページのデータ（項目と区分）から計算の決まりを作る。基準の値をここに書き写さない。
// 公開版に出すのは、運営者が「この決まりで公開する」と指示したものだけ：公開の記録には、決まりの指紋（rule_sha256）を書く。
// 基準ページが改訂されるか、数え方を変えると指紋が変わり、ツールは公開版から外れる（人が確かめ直すまで出さない）。
// AI は公開の記録を作らない（運営者の指示を受けて、その指示の日付で記入する）。医学監修の記録とは別。

export const TOOL_RELEASE_FILE = 'data/published/tools/release.json';
/** ツールの状態の表示（基準ページの「編集初版（医学監修前）」と同じ段階）。 */
export const TOOL_LABEL = '計算ツール初版（医学監修前）';

export interface ToolRule {
  kind: 'count';
  id: string;
  /** 数え方の版。数え方（未評価の扱いなど）を変えたら上げる：指紋が変わり、公開の指示を取り直す。 */
  logic: string;
  items: { label: string; lines: { text: string; citations: { source_id: string; locator: string }[] }[] }[];
  results: { label: string; text: string; citations: { source_id: string; locator: string }[] }[];
  bands: Band[];
  sha256: string;
}

/** 決まりの作り方：count は判定の流れの項目を数える、threshold は基準値の表と比べる。 */
export interface ToolDef { id: string; logic: string; kind: 'count' | 'threshold'; referencePath: string; path: string; name: string; summary: string }
export const JCHS_TOOL = { id: 'j-chs-2020', logic: 'count-bands/1', kind: 'count', referencePath: '/reference/frailty/j-chs-2020/', path: '/tools/j-chs-2020/', name: 'J-CHS 2020 フレイル判定', summary: '5項目の該当数から区分を判定' } as const satisfies ToolDef;
export const AWGS_TOOL = { id: 'awgs-2025', logic: 'threshold-compare/1', kind: 'threshold', referencePath: '/reference/sarcopenia/awgs-2025/', path: '/tools/awgs-2025/', name: 'AWGS 2025 サルコペニア判定', summary: '握力と筋量の値を基準値と比べる' } as const satisfies ToolDef;
/** 計算ツールの目録（並びは一覧の順）。 */
export const TOOL_DEFS: readonly ToolDef[] = [JCHS_TOOL, AWGS_TOOL];

export type AnyToolRule = ToolRule | ThresholdRule;

/** 基準ページの「判定の流れ」から、計算の決まりを作る。流れのないページ・読めない区分は誤りにする。 */
export function ruleFromFlow(id: string, logic: string, article: EditorialArticle): ToolRule {
  if (!article.flow) throw new Error(`${article.slug}: 判定の流れがありません`);
  const items = article.flow.items.map((i) => ({ label: i.label, lines: i.lines.map((l) => ({ text: l.text, citations: l.citations })) }));
  const results = article.flow.results.map((r) => ({ label: r.label, text: r.line.text, citations: r.line.citations }));
  const bands = parseBands(results, items.length);
  const fingerprint = { id, logic, items: items.map((i) => ({ label: i.label, lines: i.lines.map((l) => l.text) })), results: results.map((r) => ({ label: r.label, text: r.text })) };
  return { kind: 'count', id, logic, items, results, bands, sha256: sha256(fingerprint) };
}

/**
 * 基準ページから、そのツールの決まりを作る。もとのデータがなければ null（ツールは出ない）。
 * 基準値と比べるツールは、運営者が承認した改訂（revisedOn のあるもの）の基準値の表だけを使う。
 */
export function ruleForTool(def: ToolDef, page: EditorialPage | undefined): AnyToolRule | null {
  if (!page) return null;
  if (def.kind === 'count') return page.article.flow ? ruleFromFlow(def.id, def.logic, page.article) : null;
  if (!page.revision || page.revision.revisedOn === null || !('thresholds' in page.revision)) return null;
  return ruleFromThresholds(def.id, def.logic, page.revision.thresholds);
}

export interface ToolApproval { id: string; rule_sha256: string; approved_on: string }

/** 公開の記録を読む。形が違えば誤りにする（黙って空にしない）。ファイルがなければ、公開の指示はまだない。 */
export function loadToolRelease(file = TOOL_RELEASE_FILE): ToolApproval[] {
  if (!existsSync(file)) return [];
  const r = JSON.parse(readFileSync(file, 'utf8')) as { schema?: unknown; tools?: unknown };
  if (r.schema !== 'owner-tool-publication/1' || !Array.isArray(r.tools)) throw new Error(`${file}: 公開の記録の形が違います`);
  return r.tools.map((t: Record<string, unknown>) => {
    const ok = typeof t.id === 'string' && /^[a-z][a-z0-9-]*$/.test(t.id) && typeof t.rule_sha256 === 'string' && /^[0-9a-f]{64}$/.test(t.rule_sha256)
      && typeof t.approved_on === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.approved_on);
    if (!ok) throw new Error(`${file}: ツールの公開の記録に、id・決まりの指紋・指示の日付がありません`);
    return { id: t.id as string, rule_sha256: t.rule_sha256 as string, approved_on: t.approved_on as string };
  });
}

/** いまの決まりと同じ指紋で公開の指示が出ているか（指紋が違えば、古い指示は使わない）。 */
export const approvalFor = (release: readonly ToolApproval[], rule: AnyToolRule): ToolApproval | undefined =>
  release.find((t) => t.id === rule.id && t.rule_sha256 === rule.sha256);
