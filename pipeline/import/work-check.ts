/**
 * import-work の取込前の読み取り専用の確認（npm run import:work -- <フォルダ> --check）。
 *
 * 取込（work-clinical.ts・work-review.ts）と同じ規則で、DB の現在の状態に対して何が起きるかだけを数える。何も書かない
 * （READ ONLY の取引の中で読み、最後に取り消す）。正本DBで取込の前に実行し、特に次を確かめる：
 * - 取込元から消えた未照合の結果（outcomes）は取込で削除される → deleteCandidates。人が照合済みの行は残る → keptStaleVerified
 * - この取込以外の経路で入った結果（import_key が別・なし）は触らない → untouchedOtherOutcomes
 * - 人が照合・入力した項目と人の版は上書きしない → skippedVerified・skip_human
 * - AI 実行の記録に残す入力の種類、本文は同じで入力の種類だけが違う記事 → input_history_only
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Db, Tx } from '../db.ts';
import { canonicalJson } from '../hash.ts';
import { versionHash, type VersionInput } from '../editorial.ts';
import {
  IMPORT_TAG, clinicalAiRunInput, inputKindFindings, metricToOutcome, studyFieldsOf, summaryOf, validateWorkImport, type WorkImportFiles,
} from './work-clinical.ts';
import { articleAiRunInput, articleEvidenceIds, articleVersion, pmidMap, type ManifestEntry } from './work-review.ts';
import { loadImportManifest } from './work-manifest.ts';

type AssetPlan = 'new' | 'new_version' | 'unchanged' | 'input_history_only' | 'skip_human';

export interface WorkCheckStudy {
  evidence_id: string; // 受け渡しの ID（ev-<PMID>）
  pmid: string;
  record: string | null; // DB の GME（null なら取込で新しく作られる）
  verification_scope: string;
  fields: { add: number; update: number; unchanged: number; skippedVerified: number };
  outcomes: {
    add: string[]; update: { name: string; changed: string[] }[]; unchanged: string[]; skippedVerified: string[];
    deleteCandidates: string[]; keptStaleVerified: string[]; untouchedOtherOutcomes: string[];
  };
  summary: AssetPlan;
}
export interface WorkCheckResult {
  read_only: true;
  valid: boolean;
  errors: string[];
  warnings: string[];
  ai_runs: { clinical: { input_source_kinds: string[]; reused: boolean }; articles?: { input_source_kinds: string[]; reused: boolean } };
  studies: WorkCheckStudy[];
  articles: { asset_id: string; plan: AssetPlan | 'evidence_missing'; current_version_no: number | null; input_source_kinds_current: string[] | null }[];
  quality_review: { insert: number; update_open: number; skip_closed: number } | 'skipped';
}

async function readOnly<T>(db: Db, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const tx = await db.connect();
  try {
    await tx.query('BEGIN READ ONLY');
    return await fn(tx);
  } finally {
    await tx.query('ROLLBACK').catch(() => undefined);
    tx.release();
  }
}

async function aiRunReused(tx: Tx, a: { hash: string; note: string; kinds: string[] }): Promise<boolean> {
  const r = await tx.query(`SELECT 1 FROM ai_runs WHERE input_hash=$1 AND note=$2 AND input_source_kinds=$3::text[] LIMIT 1`, [a.hash, a.note, a.kinds]);
  return (r.rowCount ?? 0) > 0;
}

async function assetPlan(tx: Tx, v: Omit<VersionInput, 'aiRunId'>, kinds: string[] | null): Promise<{ plan: AssetPlan; versionNo: number | null; kinds: string[] | null }> {
  const r = await tx.query<{ created_by_kind: string | null; content_hash: string | null; version_no: number | null; kinds: string[] | null }>(
    `SELECT v.created_by_kind, v.content_hash, v.version_no, ar.input_source_kinds AS kinds FROM editorial_assets a
       LEFT JOIN asset_versions v ON v.version_id = a.current_version_id LEFT JOIN ai_runs ar ON ar.ai_run_id = v.ai_run_id
      WHERE a.asset_id=$1`, [v.assetId]);
  const c = r.rows[0];
  if (!c) return { plan: 'new', versionNo: null, kinds: null };
  const out = { versionNo: c.version_no === null ? null : Number(c.version_no), kinds: c.kinds };
  if (c.created_by_kind === 'human') return { plan: 'skip_human', ...out };
  if (c.content_hash === versionHash(v)) return { plan: kinds && c.kinds && c.kinds.join() !== kinds.join() ? 'input_history_only' : 'unchanged', ...out };
  return { plan: 'new_version', ...out };
}

const num = (x: unknown) => (x === null || x === undefined ? null : Number(x));

async function checkStudy(tx: Tx, e: WorkImportFiles['clinical'][number], record: string | null): Promise<WorkCheckStudy> {
  const pmid = e.identifiers.pmid!;
  const s: WorkCheckStudy = {
    evidence_id: e.evidence_id, pmid, record, verification_scope: e.verification.scope,
    fields: { add: 0, update: 0, unchanged: 0, skippedVerified: 0 },
    outcomes: { add: [], update: [], unchanged: [], skippedVerified: [], deleteCandidates: [], keptStaleVerified: [], untouchedOtherOutcomes: [] },
    summary: 'new',
  };
  const locator = { source_url: e.verification.source_url, section: e.verification.source_locator, scope: e.verification.scope, checked_at: e.verification.checked_at };
  if (!record) {
    s.fields.add = studyFieldsOf(e).length;
    s.outcomes.add = e.metrics.map((m) => metricToOutcome(m).name);
    return s;
  }
  for (const f of studyFieldsOf(e)) {
    const r = (await tx.query(`SELECT value, statement_kind, locator, verified_by, extracted_by_kind FROM study_fields WHERE evidence_id=$1 AND field_key=$2`, [record, f.key])).rows[0];
    if (!r) s.fields.add++;
    else if (r.verified_by !== null || r.extracted_by_kind !== 'ai') s.fields.skippedVerified++;
    else if (canonicalJson(r.value) === canonicalJson(f.value) && r.statement_kind === f.kind && canonicalJson(r.locator) === canonicalJson(locator)) s.fields.unchanged++;
    else s.fields.update++;
  }
  const prefix = `${IMPORT_TAG}:${pmid}:`;
  const keys: string[] = [];
  for (const m of e.metrics) {
    const o = metricToOutcome(m);
    const key = prefix + m.label;
    keys.push(key);
    const r = (await tx.query(`SELECT * FROM outcomes WHERE import_key=$1`, [key])).rows[0];
    if (!r) { s.outcomes.add.push(o.name); continue; }
    if (r.verified_by !== null || r.extracted_by_kind !== 'ai') { s.outcomes.skippedVerified.push(o.name); continue; }
    const next: Record<string, unknown> = {
      name: o.name, comparison: m.comparison, population: m.population, timepoint: m.timepoint, measure: o.measure, value: o.value,
      ci_low: o.ci_low, ci_high: o.ci_high, ci_level: o.ci_level, ci_sided: o.ci_sided, ci_lower_unbounded: o.ci_lower_unbounded,
      ci_upper_unbounded: o.ci_upper_unbounded, unit: o.unit, locator: { source_url: m.source_ref, section: m.source_locator, note: m.note },
    };
    const numeric = new Set(['value', 'ci_low', 'ci_high', 'ci_level']);
    const changed = Object.keys(next).filter((k) => numeric.has(k)
      ? num(r[k]) !== num(next[k])
      : canonicalJson(r[k] ?? null) !== canonicalJson(next[k] ?? null));
    if (changed.length) s.outcomes.update.push({ name: o.name, changed }); else s.outcomes.unchanged.push(o.name);
  }
  const rest = await tx.query<{ name: string; import_key: string | null; verified_by: string | null }>(
    `SELECT name, import_key, verified_by FROM outcomes WHERE evidence_id=$1 AND (import_key IS NULL OR NOT (import_key = ANY($2))) ORDER BY outcome_id`, [record, keys]);
  for (const o of rest.rows) {
    if (o.import_key?.startsWith(prefix)) (o.verified_by === null ? s.outcomes.deleteCandidates : s.outcomes.keptStaleVerified).push(o.name);
    else s.outcomes.untouchedOtherOutcomes.push(o.name);
  }
  s.summary = (await assetPlan(tx, summaryOf(e, record), null)).plan; // 要約の入力の種類は臨床データの AI 実行（ai_runs.clinical）で見る
  return s;
}

/** import-work の取込前の確認。何も書かない */
export async function checkWorkImport(db: Db, files: WorkImportFiles, dir: string): Promise<WorkCheckResult> {
  const errors = validateWorkImport(files);
  const clinicalRun = clinicalAiRunInput(files);
  const hasArticles = await readFile(join(dir, 'article-manifest.json'), 'utf8').then((t) => JSON.parse(t) as ManifestEntry[], () => null);
  return readOnly(db, async (tx) => {
    const pmids = await pmidMap(tx);
    const result: WorkCheckResult = {
      read_only: true, valid: false, errors, warnings: inputKindFindings(files).warnings,
      ai_runs: { clinical: { input_source_kinds: clinicalRun.kinds, reused: await aiRunReused(tx, clinicalRun) } },
      studies: [], articles: [], quality_review: 'skipped',
    };
    for (const e of files.clinical) {
      if (!e.identifiers.pmid) continue; // validateWorkImport が誤りとして報告する
      result.studies.push(await checkStudy(tx, e, pmids.get(e.identifiers.pmid) ?? null));
    }
    if (hasArticles) {
      const manifest = await loadImportManifest(dir);
      const parsed = await Promise.all(hasArticles.map(async (m) => ({ m, md: await readFile(join(dir, m.path), 'utf8') })));
      const run = articleAiRunInput(parsed.map((p) => p.md), manifest);
      result.ai_runs.articles = { input_source_kinds: run.kinds, reused: await aiRunReused(tx, run) };
      for (const { m, md } of parsed) {
        let ids: string[];
        try {
          ids = articleEvidenceIds(m, pmids);
        } catch {
          // この取込で新しく入る研究だけが足りない場合は、取込の後に版ができる（ここでは比較できない）
          const missing = m.evidence_ids.filter((x) => !pmids.has(x.replace(/^ev-/, '')));
          const inThisImport = missing.every((x) => files.clinical.some((c) => c.evidence_id === x));
          if (!inThisImport) result.errors.push(`${m.asset_id}: evidence ${missing.join(',')} is neither in the DB nor in this import (the import would stop)`);
          result.articles.push({ asset_id: m.asset_id, plan: 'evidence_missing', current_version_no: null, input_source_kinds_current: null });
          continue;
        }
        const p = await assetPlan(tx, articleVersion(m, md, ids, null), run.kinds);
        result.articles.push({ asset_id: m.asset_id, plan: p.plan, current_version_no: p.versionNo, input_source_kinds_current: p.kinds });
      }
      const q = await readFile(join(dir, 'quality-review.json'), 'utf8').then((t) => JSON.parse(t) as { evidence: { findings: { id: string }[] }[] }, () => null);
      if (q) {
        result.quality_review = { insert: 0, update_open: 0, skip_closed: 0 };
        for (const f of q.evidence.flatMap((x) => x.findings)) {
          const r = (await tx.query<{ status: string }>(`SELECT status FROM review_issues WHERE issue_key=$1`, [`work-quality:${f.id}`])).rows[0];
          if (!r) result.quality_review.insert++; else if (r.status === 'open') result.quality_review.update_open++; else result.quality_review.skip_closed++;
        }
      }
    }
    result.valid = result.errors.length === 0;
    return result;
  });
}

/** import-work の引数：[フォルダ|--specimen] [--check]。知らないオプションは拒む（打ち間違いで本当の取込が走らないように） */
const WORK_OPTIONS = ['--specimen', '--check', '--keep-stale', '--remove-stale'];
export interface WorkArgs { dir: string | undefined; specimen: boolean; check: boolean; stale: 'keep' | 'remove' | undefined }
export function parseWorkArgs(args: readonly (string | undefined)[]): WorkArgs {
  const given = args.filter((x): x is string => !!x);
  const unknown = given.filter((x) => x.startsWith('-') && !WORK_OPTIONS.includes(x));
  if (unknown.length) throw new Error(`unknown option ${unknown.join(' ')} (accepted: ${WORK_OPTIONS.join(' ')}; nothing was imported)`);
  const dirs = given.filter((x) => !x.startsWith('-'));
  const specimen = given.includes('--specimen');
  if (dirs.length > 1 || (specimen && dirs.length)) throw new Error('import-work [フォルダ|--specimen] [--check] [--keep-stale|--remove-stale]（フォルダは1つ。何も取り込んでいません）');
  const keep = given.includes('--keep-stale');
  const remove = given.includes('--remove-stale');
  if (keep && remove) throw new Error('--keep-stale and --remove-stale cannot be used together (nothing was imported)');
  return { dir: dirs[0], specimen, check: given.includes('--check'), stale: keep ? 'keep' : remove ? 'remove' : undefined };
}

/**
 * 取込の前に、取込元から消えた未照合の結果（削除候補）があるか。ある場合は、どうするか（--keep-stale／--remove-stale）を
 * 明示しない限り取込を止める理由を返す（正本DBで、別の取込で加わった指標を今回のファイルだけで消さないため）
 */
export function staleDecisionNeeded(c: WorkCheckResult, stale: WorkArgs['stale']): string | null {
  if (stale) return null;
  const lines = c.studies.filter((s) => s.outcomes.deleteCandidates.length).map((s) => `  ${s.evidence_id}（${s.record}）：${s.outcomes.deleteCandidates.length}件`);
  if (!lines.length) return null;
  return [
    '取込元から消えた未照合の結果があります。このまま取り込むと削除されます（何も取り込んでいません）：', ...lines,
    '--check で名前を確かめ、残すなら --keep-stale、削除してよければ --remove-stale を付けて再実行してください。',
  ].join('\n');
}
