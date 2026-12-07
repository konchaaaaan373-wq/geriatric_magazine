/**
 * work-clinical/1（AI補助で原文抄録と照合した臨床データの下書き）を共通DBへ取り込む。
 *
 * - 書誌は curated-metadata.json（work-metadata/1）を、定期収集と同じ経路（runIngestion, manual_import）で入れる
 *   → 識別子による重複排除・既存書誌の保護・訂正/撤回候補の記録が共通の規則で働く
 * - 構造化項目（study_fields）・結果（outcomes）は「未照合（not_verified）」「AI抽出」として入れる。人の検証は継承しない
 * - 人が検証した値（verified_by あり）・人が入力/訂正した値（extracted_by_kind='human'）と人が作った版は上書きしない
 * - 編集部の要約は evidence_summary の AI 下書き（draft）として作る。承認は作らない
 * - 冪等：同じファイルを何度取り込んでも件数は変わらない（outcomes.import_key、要約の版ハッシュ）
 */
import { readFile } from 'node:fs/promises';
import type { Db, Tx } from '../db.ts';
import { audit, withTx } from '../db.ts';
import { sha256 } from '../hash.ts';
import { runIngestion } from '../ingest.ts';
import { createVersion, versionHash, type BodySection, type VersionInput } from '../editorial.ts';
import { metadataToRaw } from '../collect/to-raw.ts';
import { PUBMED_SOURCE_ID } from '../collect/vocab.ts';
import type { MetadataRecord } from '../collect/types.ts';
import type { ClinicalEvidence, Metric } from './work-types.ts';
import { validateEvidence } from './work-clinical-validate.ts';
import { fileURLToPath } from 'node:url';
import { isSpecimenPmid, specimenTargetAllowed } from '../specimen.ts';
import { aiRunNote, loadImportManifest, manifestErrors, manifestInputKinds, type ImportManifest } from './work-manifest.ts';

/**
 * 模式データ（架空の研究・記事。試験・CI・試作版の画面確認だけに使う）。関数の既定はこちら。
 * 実研究の下書きは公開リポジトリに置かない（ADR-0016）。本人の PC では Git 管理外の PRIVATE_WORK_DIR に置き、明示して取り込む。
 */
export const SPECIMEN_WORK_DIR = fileURLToPath(new URL('../../data/specimen/work-import/', import.meta.url));
/** 実研究の下書きの置き場（Git 管理外。.gitignore と verify-repo-boundary で追跡を拒否） */
export const PRIVATE_WORK_DIR = fileURLToPath(new URL('../../private-work-import/', import.meta.url));
export const IMPORT_TAG = 'work-clinical/1';

type Measure = 'RR' | 'OR' | 'HR' | 'RD' | 'MD' | 'SMD' | 'IRR' | 'NNT' | 'proportion' | 'other';
const MEASURE: Record<string, Measure> = {
  RR: 'RR', OR: 'OR', HR: 'HR', RD: 'RD', MD: 'MD', SMD: 'SMD', IRR: 'IRR', NNT: 'NNT', proportion: 'proportion',
  rate_ratio: 'IRR', // 率比＝発生率比
};
/** 共通の指標にない種類は 'other' とし、名前に原表記を残す（例：部分分布ハザード比 sHR） */
const MEASURE_NOTE: Record<string, string> = { sHR: '部分分布ハザード比 sHR' };

export interface OutcomeRow {
  name: string;
  measure: Measure;
  value: number;
  ci_low: number | null;
  ci_high: number | null;
  ci_level: number;
  ci_sided: 'two_sided' | 'lower_one_sided' | 'upper_one_sided';
  ci_lower_unbounded: boolean;
  ci_upper_unbounded: boolean;
  unit: string | null;
}

/** Metric → 共通 outcomes の値。reported_interval（片側・無限境界）を優先し、ci95 は 95% 両側として扱う。 */
export function metricToOutcome(m: Metric): OutcomeRow {
  const measure = MEASURE[m.measure] ?? 'other';
  const note = MEASURE_NOTE[m.measure] ?? (measure === 'other' ? m.measure : null);
  const base = { name: note ? `${m.label}（${note}）` : m.label, measure, value: m.estimate, unit: m.unit };
  const i = m.reported_interval;
  if (i) {
    return {
      ...base,
      ci_level: i.confidence_level / 100,
      ci_sided: i.side,
      ci_low: i.lower_unbounded ? null : i.lower,
      ci_high: i.upper_unbounded ? null : i.upper,
      ci_lower_unbounded: i.lower_unbounded,
      ci_upper_unbounded: i.upper_unbounded,
    };
  }
  return {
    ...base,
    ci_level: 0.95,
    ci_sided: 'two_sided',
    ci_low: m.ci95?.[0] ?? null,
    ci_high: m.ci95?.[1] ?? null,
    ci_lower_unbounded: false,
    ci_upper_unbounded: false,
  };
}

/** 構造化項目。値はすべて未照合（人の検証待ち）。 */
export function studyFieldsOf(e: ClinicalEvidence): { key: string; value: unknown; kind: 'fact' | 'interpretation' }[] {
  const f: { key: string; value: unknown; kind: 'fact' | 'interpretation' }[] = [
    { key: 'question', value: e.research_question, kind: 'fact' },
    { key: 'population', value: e.pico.population, kind: 'fact' },
    { key: 'intervention', value: e.pico.intervention, kind: 'fact' },
    { key: 'comparison', value: e.pico.comparator, kind: 'fact' },
    { key: 'setting', value: e.population.setting, kind: 'fact' },
    // 参加者数の記載がないときは、その旨（例：抄録に参加者数の記載なし、17研究）を値として残す
    { key: 'sample_size', value: e.population.sample_size ?? e.population.sample_size_note ?? null, kind: 'fact' },
    { key: 'age_distribution', value: e.population.age, kind: 'fact' },
    { key: 'frailty', value: e.population.frailty, kind: 'fact' },
    { key: 'comorbidity', value: e.population.comorbidities, kind: 'fact' },
    { key: 'limitations', value: e.bias_and_limitations, kind: 'interpretation' },
    { key: 'applicability_older_adults', value: e.applicability_to_older_adults, kind: 'interpretation' },
    { key: 'academic_significance', value: e.scientific_importance, kind: 'interpretation' },
  ];
  // 研究国は空なら入れない（出版社・所属から補完しない）
  if (e.study_country.length) f.push({ key: 'country_of_study', value: e.study_country, kind: 'fact' });
  return f.filter((x) => x.value !== null && x.value !== '' && !(Array.isArray(x.value) && x.value.length === 0));
}

/** 編集部の要約（AI下書き）。数値は outcomes 側に持ち、本文では繰り返さない。 */
export function summaryOf(e: ClinicalEvidence, evidenceId: string): Omit<VersionInput, 'aiRunId'> {
  const body: BodySection[] = [
    { heading: '研究の問い', blocks: [{ type: 'paragraphs', text: [e.research_question, e.scientific_importance] }] },
    { heading: '結果の読み方', blocks: [{ type: 'paragraphs', text: [e.interpretation, ...(e.metrics.length === 0 && e.metrics_note ? [e.metrics_note] : [])] }] },
    { heading: '限界', blocks: [{ type: 'list', items: e.bias_and_limitations }] },
    { heading: '高齢者への適用', blocks: [{ type: 'paragraphs', text: [e.applicability_to_older_adults] }] },
    { heading: '実践との境界', blocks: [{ type: 'paragraphs', text: [e.practice_boundary] }] },
  ];
  return {
    assetId: `summary-${evidenceId}`,
    title: e.title_ja,
    dek: null,
    body,
    extra: { import: IMPORT_TAG, verification_scope: e.verification.scope, checked_at: e.verification.checked_at },
    evidence: [{ evidenceId, role: 'primary' }],
    createdByKind: 'ai',
  };
}

export interface WorkImportFiles {
  clinical: ClinicalEvidence[];
  metadata: MetadataRecord[];
  /**
   * 誰がどう作った下書きか（任意の import-manifest.json）。AI 実行の記録（ai_runs）に残す。
   * ない場合は従来どおり Work の協力者の下書きとして記録する。モデル名は記録しない（not_recorded）。
   */
  manifest?: ImportManifest;
}
export type { ImportManifest } from './work-manifest.ts';

export async function loadWorkImport(dir = SPECIMEN_WORK_DIR): Promise<WorkImportFiles> {
  const clinical = JSON.parse(await readFile(dir + 'clinical-evidence.json', 'utf8')) as ClinicalEvidence[];
  const metadata = JSON.parse(await readFile(dir + 'curated-metadata.json', 'utf8')) as MetadataRecord[];
  const manifest = await loadImportManifest(dir);
  return { clinical, metadata, ...(manifest ? { manifest } : {}) };
}

/**
 * 入力の種類と、各研究の確認範囲（verification.scope）の食い違い。
 * manifest が種類を明記していて本文を含まないのに、本文で確認した研究がある → 誤り（記録が実態より狭くなる）。
 * manifest が種類を書いていない従来の受け渡し → 警告だけ（本文を読んだ記録に格上げしない）。
 */
export function inputKindFindings(f: Pick<WorkImportFiles, 'clinical' | 'manifest'>): { errors: string[]; warnings: string[] } {
  const fulltext = f.clinical.filter((e) => e.verification.scope === 'full_text_checked').map((e) => e.evidence_id);
  if (fulltext.length === 0 || manifestInputKinds(f.manifest).includes('fulltext')) return { errors: [], warnings: [] };
  const msg = `${fulltext.join(', ')}: verification.scope is full_text_checked, but the AI input kinds are ${manifestInputKinds(f.manifest).join('/')}`;
  return f.manifest?.input_source_kinds
    ? { errors: [`${msg}; add fulltext to import-manifest.json input_source_kinds`], warnings: [] }
    : { errors: [], warnings: [`${msg} (no input_source_kinds in import-manifest.json; recorded as before, not upgraded to fulltext)`] };
}

/** 取込前の検証。1件でも不正なら何も書かない。 */
export function validateWorkImport(f: WorkImportFiles): string[] {
  const errors = f.clinical.flatMap((e) => validateEvidence(e).map((m) => `${e.evidence_id}: ${m}`));
  if (f.manifest) errors.push(...manifestErrors(f.manifest));
  if (!errors.some((x) => x.startsWith('import-manifest.json'))) errors.push(...inputKindFindings(f).errors);
  const byPmid = new Map(f.metadata.map((m) => [m.identifiers.pmid, m]));
  for (const e of f.clinical) {
    if (!e.identifiers.pmid) { errors.push(`${e.evidence_id}: PMID is required for import`); continue; }
    const m = byPmid.get(e.identifiers.pmid);
    if (!m) errors.push(`${e.evidence_id}: no curated metadata for PMID ${e.identifiers.pmid}`);
    else if (m.identifiers.doi && e.identifiers.doi && m.identifiers.doi !== e.identifiers.doi.toLowerCase()) {
      errors.push(`${e.evidence_id}: DOI mismatch between clinical data and metadata`);
    }
    if (e.verification.human_reviewer_id || e.verification.human_approved_at) {
      errors.push(`${e.evidence_id}: human approval cannot be imported; record it through the review flow`);
    }
  }
  return errors;
}

export interface WorkImportResult {
  ingestion: { status: string; inserted: number; duplicates: number; updated: number; conflicts: number };
  evidence: Record<string, string>; // PMID → GME
  fields: number;
  outcomes: number;
  /** 取込元から消えた未照合の結果（削除した件数）と、照合済みのため残した件数 */
  removedStale: number;
  keptStaleVerified: number;
  /** removeStale: false のときに残した、取込元から消えた未照合の結果 */
  keptStaleUnverified: number;
  summaries: number;
  skippedVerified: number;
  /** AI 実行の記録に残した入力の種類と、確認範囲との食い違いの警告（従来の受け渡しで本文の確認がある場合） */
  inputSourceKinds: string[];
  warnings: string[];
}

export class SpecimenTargetError extends Error {}

/** この DB に模式データを取り込んでよいか（pipeline/specimen.ts の規則） */
export async function isSpecimenTarget(db: Db): Promise<boolean> {
  const r = (await db.query<{ d: string; v: string }>(`SELECT current_database() AS d, version() AS v`)).rows[0]!;
  return specimenTargetAllowed(r.d, r.v, process.env['GM_ALLOW_SPECIMEN_IMPORT']);
}

/**
 * removeStale（既定 true）：取込元から消えた未照合の結果（同じ研究・同じ取込の import_key）を消す（名前の変更で数値が重複しないように）。
 * false なら残して件数を返す。正本DBでは CLI が --check の削除候補を示し、どちらにするかを明示させる。
 */
export async function importWorkClinical(db: Db, files?: WorkImportFiles, actor = 'pipeline', opts: { removeStale?: boolean } = {}): Promise<WorkImportResult> {
  const f = files ?? (await loadWorkImport());
  const errors = validateWorkImport(f);
  if (errors.length) throw new Error(`work import rejected:\n${errors.join('\n')}`);
  // 模式データ（架空の研究）は正本DBに入れない（ADR-0016）。既定のフォルダが模式データなので、呼び出し側が忘れても止まる
  if (f.clinical.some((e) => isSpecimenPmid(e.identifiers.pmid)) && !(await isSpecimenTarget(db))) {
    throw new SpecimenTargetError('模式データ（架空の研究）は、試験・開発・試作用の DB にだけ取り込めます。この DB には取り込みません（ADR-0016）。名前で判断できない試験用 DB では GM_ALLOW_SPECIMEN_IMPORT=true を指定してください。');
  }

  const topicsByPmid = new Map(f.clinical.map((e) => [e.identifiers.pmid, e.topics]));
  const raws = f.metadata
    .filter((m) => topicsByPmid.has(m.identifiers.pmid))
    .map((m) => metadataToRaw(m, 'pubmed', topicsByPmid.get(m.identifiers.pmid) ?? []));
  const retrieved = raws.map((r) => r.retrievedAt).sort();
  const ing = await runIngestion(db, {
    sourceId: PUBMED_SOURCE_ID,
    queryVersion: IMPORT_TAG,
    window: { start: new Date(Date.parse(retrieved[0]!) - 86_400_000), end: new Date(retrieved.at(-1)!) },
    mode: 'manual_import',
    fetchRecords: async () => raws,
  });
  if (ing.status !== 'succeeded') throw new Error(`metadata ingestion failed: ${ing.error ?? 'unknown'}`);

  return withTx(db, async (tx) => {
    const aiRunId = await ensureAiRun(tx, f);
    const ids = await pmidMap(tx, f.clinical.map((e) => e.identifiers.pmid).filter((x): x is string => !!x));
    const result: WorkImportResult = {
      ingestion: { status: ing.status, inserted: ing.inserted, duplicates: ing.duplicates, updated: ing.updated, conflicts: ing.conflicts },
      evidence: Object.fromEntries(ids), fields: 0, outcomes: 0, removedStale: 0, keptStaleVerified: 0, keptStaleUnverified: 0, summaries: 0, skippedVerified: 0,
      inputSourceKinds: manifestInputKinds(f.manifest), warnings: inputKindFindings(f).warnings,
    };
    for (const e of f.clinical) {
      const id = e.identifiers.pmid ? ids.get(e.identifiers.pmid) : undefined;
      if (!id) throw new Error(`PMID ${e.identifiers.pmid ?? '(none)'} did not resolve to one record (identity conflict?)`);
      const locator = { source_url: e.verification.source_url, section: e.verification.source_locator, scope: e.verification.scope, checked_at: e.verification.checked_at };
      for (const sf of studyFieldsOf(e)) {
        const r = await tx.query(
          `INSERT INTO study_fields (evidence_id, field_key, value, statement_kind, data_status, locator, extracted_by_kind, ai_run_id)
           VALUES ($1,$2,$3,$4,'not_verified',$5,'ai',$6)
           ON CONFLICT (evidence_id, field_key) DO UPDATE SET value=EXCLUDED.value, statement_kind=EXCLUDED.statement_kind,
             locator=EXCLUDED.locator, ai_run_id=EXCLUDED.ai_run_id
           WHERE study_fields.verified_by IS NULL AND study_fields.extracted_by_kind = 'ai'`,
          [id, sf.key, JSON.stringify(sf.value), sf.kind, locator, aiRunId],
        );
        if (r.rowCount) result.fields++; else result.skippedVerified++;
      }
      for (const m of e.metrics) {
        const o = metricToOutcome(m);
        const r = await tx.query(
          `INSERT INTO outcomes (evidence_id, name, comparison, population, timepoint, measure, value, ci_low, ci_high, ci_level,
              ci_sided, ci_lower_unbounded, ci_upper_unbounded, unit, data_status, locator, extracted_by_kind, import_key)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'not_verified',$15,'ai',$16)
           ON CONFLICT (import_key) WHERE import_key IS NOT NULL DO UPDATE SET name=EXCLUDED.name, comparison=EXCLUDED.comparison,
             population=EXCLUDED.population, timepoint=EXCLUDED.timepoint, measure=EXCLUDED.measure, value=EXCLUDED.value,
             ci_low=EXCLUDED.ci_low, ci_high=EXCLUDED.ci_high, ci_level=EXCLUDED.ci_level, ci_sided=EXCLUDED.ci_sided,
             ci_lower_unbounded=EXCLUDED.ci_lower_unbounded, ci_upper_unbounded=EXCLUDED.ci_upper_unbounded, unit=EXCLUDED.unit,
             locator=EXCLUDED.locator
           WHERE outcomes.verified_by IS NULL AND outcomes.extracted_by_kind = 'ai'`,
          [id, o.name, m.comparison, m.population, m.timepoint, o.measure, o.value, o.ci_low, o.ci_high, o.ci_level,
            o.ci_sided, o.ci_lower_unbounded, o.ci_upper_unbounded, o.unit,
            { source_url: m.source_ref, section: m.source_locator, note: m.note }, `${IMPORT_TAG}:${e.identifiers.pmid}:${m.label}`],
        );
        if (r.rowCount) result.outcomes++; else result.skippedVerified++;
      }
      // 取込元で結果の名前が変わった・削除された場合、前回取り込んだ未照合の行を残さない（重複した数値を出さないため）。
      // 人が照合済みの行は消さずに残し、件数を報告する（作業台で未確認事項として扱う）
      const keys = e.metrics.map((m) => `${IMPORT_TAG}:${e.identifiers.pmid}:${m.label}`);
      const prefix = `${IMPORT_TAG}:${e.identifiers.pmid}:`;
      if (opts.removeStale !== false) {
        const del = await tx.query(
          `DELETE FROM outcomes WHERE evidence_id=$1 AND starts_with(import_key, $2) AND NOT (import_key = ANY($3)) AND verified_by IS NULL`,
          [id, prefix, keys]);
        result.removedStale += del.rowCount ?? 0;
      }
      const kept = await tx.query<{ verified: boolean; n: number }>(
        `SELECT verified_by IS NOT NULL AS verified, count(*)::int AS n FROM outcomes WHERE evidence_id=$1 AND starts_with(import_key, $2) AND NOT (import_key = ANY($3)) GROUP BY 1`, [id, prefix, keys]);
      for (const k of kept.rows) {
        if (k.verified) result.keptStaleVerified += Number(k.n); else result.keptStaleUnverified += Number(k.n);
      }
      if (await upsertSummary(tx, { ...summaryOf(e, id), aiRunId })) result.summaries++;
    }
    await audit(tx, actor, 'work_clinical_import', null, { ...result, evidence: Object.keys(result.evidence).length });
    return result;
  });
}

/**
 * AI 実行の記録を探し、なければ作る。同じ入力（内容のハッシュ・説明・入力の種類）なら同じ記録を使う。
 * 入力の種類も同一性に含める：同じ内容でも確認範囲（本文を読んだか）が違えば、別の実行として記録する（誤った履歴を使い回さない）。
 */
export async function ensureWorkAiRun(tx: Tx, a: { provider: string; purpose: 'structure_extract' | 'draft_article'; hash: string; note: string; kinds: string[] }): Promise<{ aiRunId: number; reused: boolean }> {
  const found = await tx.query<{ ai_run_id: string }>(
    `SELECT ai_run_id FROM ai_runs WHERE input_hash=$1 AND note=$2 AND input_source_kinds=$3::text[] ORDER BY ai_run_id LIMIT 1`, [a.hash, a.note, a.kinds]);
  if (found.rows[0]) return { aiRunId: Number(found.rows[0].ai_run_id), reused: true };
  const r = await tx.query<{ ai_run_id: string }>(
    `INSERT INTO ai_runs (provider, model, purpose, input_hash, input_source_kinds, status, note)
     VALUES ($1,'not_recorded',$2,$3,$4,'manual_session',$5) RETURNING ai_run_id`,
    [a.provider, a.purpose, a.hash, a.kinds, a.note],
  );
  return { aiRunId: Number(r.rows[0]!.ai_run_id), reused: false };
}

/** 臨床データの AI 実行の記録の入力（取込と --check で同じものを使う） */
export function clinicalAiRunInput(f: WorkImportFiles) {
  return {
    provider: f.manifest?.producer ?? 'work-session',
    purpose: 'structure_extract' as const,
    hash: sha256(f.clinical),
    note: aiRunNote(IMPORT_TAG, 'AI-assisted abstract check by the Work collaborator', f.manifest),
    kinds: manifestInputKinds(f.manifest),
  };
}

async function ensureAiRun(tx: Tx, f: WorkImportFiles): Promise<number> {
  return (await ensureWorkAiRun(tx, clinicalAiRunInput(f))).aiRunId;
}

async function pmidMap(tx: Tx, pmids: string[]): Promise<Map<string, string>> {
  const r = await tx.query<{ value_normalized: string; evidence_id: string }>(
    `SELECT value_normalized, evidence_id FROM identifiers WHERE id_type='pmid' AND value_normalized = ANY($1)`, [pmids]);
  return new Map(r.rows.map((x) => [x.value_normalized, x.evidence_id]));
}

/** 要約の下書き：なければ作り、AI の現行版と内容が違えば新しい版を足す。人が作った現行版は触らない。 */
async function upsertSummary(tx: Tx, v: VersionInput): Promise<boolean> {
  const evidenceId = v.evidence[0]!.evidenceId;
  const a = await tx.query<{ created_by_kind: string | null; content_hash: string | null }>(
    `SELECT v.created_by_kind, v.content_hash FROM editorial_assets a LEFT JOIN asset_versions v ON v.version_id = a.current_version_id
      WHERE a.asset_id=$1`, [v.assetId]);
  if (a.rowCount === 0) {
    await tx.query(
      `INSERT INTO editorial_assets (asset_id, asset_kind, audience, slug, primary_evidence_id) VALUES ($1,'evidence_summary','professional',$2,$3)`,
      [v.assetId, evidenceId, evidenceId],
    );
  } else if (a.rows[0]!.created_by_kind === 'human' || a.rows[0]!.content_hash === versionHash(v)) {
    return false;
  }
  await createVersion(tx, v);
  return true;
}
