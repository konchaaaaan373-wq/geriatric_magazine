/**
 * Work の受け渡しフォルダの import-manifest.json（任意）：誰がどの入力から下書きを作ったか。
 *
 * 臨床データ（work-clinical.ts）と記事（work-review.ts）の AI 実行の記録（ai_runs）で同じものを使う。
 * - input_source_kinds は AI に渡した入力の種類（source_permissions.data_kind のうち下書きの入力になるもの）。権限照合の証跡になる。
 * - manifest がない、または種類を書いていない従来の受け渡しは「書誌・抄録」と記録する。本文を読んだ記録に格上げしない。
 * - 知らない種類・不正な形は取込の前に拒む（何も書かない）。
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface ImportManifest { producer: string; note: string; input_source_kinds?: string[] }

/** 下書きの入力として記録できる種類（並びは記録の正規順） */
export const WORK_INPUT_KINDS = ['metadata', 'abstract', 'fulltext'] as const;
/** manifest がない・種類の記載がない従来の受け渡し（Work の抄録確認、drafts:prepare の抄録） */
export const LEGACY_INPUT_KINDS: readonly string[] = ['metadata', 'abstract'];

/** manifest の形を確かめる。問題があれば理由の一覧（空なら正しい） */
export function manifestErrors(m: unknown): string[] {
  if (typeof m !== 'object' || m === null || Array.isArray(m)) return ['import-manifest.json must be a JSON object'];
  const o = m as Record<string, unknown>;
  const errors: string[] = [];
  if (typeof o['producer'] !== 'string' || !o['producer'].trim() || typeof o['note'] !== 'string' || !o['note'].trim()) {
    errors.push('import-manifest.json needs non-empty producer and note');
  }
  const kinds = o['input_source_kinds'];
  if (kinds === undefined) return errors;
  if (!Array.isArray(kinds) || kinds.length === 0 || kinds.some((k) => typeof k !== 'string')) {
    errors.push('import-manifest.json input_source_kinds must be a non-empty list of strings');
    return errors;
  }
  const unknown = kinds.filter((k) => !(WORK_INPUT_KINDS as readonly string[]).includes(k as string));
  if (unknown.length) errors.push(`import-manifest.json input_source_kinds has unknown kind(s) ${unknown.join(', ')}; allowed: ${WORK_INPUT_KINDS.join(', ')}`);
  return errors;
}

/**
 * AI 実行の記録に残す入力の種類。書誌（curated-metadata.json）は常に入力に含まれるので metadata を足し、正規順に並べる。
 * 同じ入力の種類なら同じ配列になる（AI 実行の同一性の判定に使う）。
 */
export function manifestInputKinds(m: ImportManifest | undefined): string[] {
  if (!m?.input_source_kinds) return [...LEGACY_INPUT_KINDS];
  const kinds = new Set(['metadata', ...m.input_source_kinds]);
  return WORK_INPUT_KINDS.filter((k) => kinds.has(k));
}

/** フォルダの import-manifest.json を読む。ない場合は undefined。壊れた JSON・不正な形は例外 */
export async function loadImportManifest(dir: string): Promise<ImportManifest | undefined> {
  let text: string;
  try {
    text = await readFile(join(dir, 'import-manifest.json'), 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw e;
  }
  const m = JSON.parse(text) as unknown;
  const errors = manifestErrors(m);
  if (errors.length) throw new Error(errors.join('\n'));
  return m as ImportManifest;
}

/** AI 実行の記録の note。manifest があればその説明を残す（臨床データ・記事で同じ形） */
export function aiRunNote(tag: string, fallback: string, m: ImportManifest | undefined): string {
  return `${tag} import (${m ? m.note : fallback}; model id not recorded)`;
}
