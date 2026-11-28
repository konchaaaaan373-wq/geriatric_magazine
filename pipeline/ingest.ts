/**
 * 収集 → 重複排除 → 原文版の保存。
 * - 冪等：同じ入力を何度流しても、記録件数は変わらない（識別子の一意制約＋内容ハッシュ）
 * - 排他：source ごとに running は1件（部分一意インデックス）。重複起動は AlreadyRunningError
 * - 失敗時：run を failed にし、source_state.last_success は進めない
 * - 識別子が別々の既存レコードを指す場合は自動統合せず identity_conflicts に記録
 * - 既存書誌の保護：取得元が返さない項目は変更しない。主情報源以外は空欄を埋めるだけ（値を消さない）
 * - 訂正・撤回・懸念・新版の関係は integrity_events の候補として重複なく記録する
 */
import type { Db, Tx } from './db.ts';
import { audit, withTx } from './db.ts';
import { sha256 } from './hash.ts';
import type { IntegrityNotice, RawRecord } from './types.ts';
import { DeferredRetryError } from './collect/http.ts';
import { designFromPublicationTypes } from './design.ts';

export class AlreadyRunningError extends Error {}
export class PermissionError extends Error {}

export type IngestMode = 'connector' | 'manual_import';

export interface IngestOptions {
  sourceId: string;
  queryVersion: string;
  window: { start: Date; end: Date };
  mode: IngestMode;
  fetchRecords: () => Promise<RawRecord[]>;
}

export interface IngestResult {
  runId: number;
  status: 'succeeded' | 'failed';
  fetched: number;
  inserted: number;
  duplicates: number;
  updated: number;
  conflicts: number;
  evidenceIds: string[];
  error?: string;
}

/** 取得元の利用条件を確認する。connector は人による有効化が必須、manual_import は書誌の取得・保存条件のみ確認。 */
export async function assertIngestAllowed(db: Db | Tx, sourceId: string, mode: IngestMode, externalFetchEnabled: boolean) {
  const s = await db.query<{ enabled: boolean }>('SELECT enabled FROM sources WHERE source_id = $1', [sourceId]);
  if (s.rowCount === 0) throw new PermissionError(`unknown source ${sourceId}`);
  if (mode === 'connector') {
    if (!externalFetchEnabled) throw new PermissionError('external fetch is disabled (PIPELINE_EXTERNAL_FETCH_ENABLED=false)');
    if (!s.rows[0]!.enabled) throw new PermissionError(`source ${sourceId} is not enabled by a human reviewer`);
  }
  const p = await db.query<{ acquire: string; store: string }>(
    `SELECT acquire, store FROM source_permissions WHERE source_id = $1 AND data_kind = 'metadata'`,
    [sourceId],
  );
  const row = p.rows[0];
  const ok = (v: string | undefined) => v === 'allowed' || v === 'conditional';
  if (!row || !ok(row.acquire) || !ok(row.store)) {
    throw new PermissionError(`metadata acquire/store is not permitted for ${sourceId}`);
  }
}

export function metadataHash(r: RawRecord): string {
  const { retrievedAt: _r, topicHints: _t, notices: _n, ...rest } = r;
  return sha256(rest);
}

/** 取得エラーを ingestion_runs.error_kind に分類する */
export function classifyFetchError(e: unknown): 'rate_limited' | 'timeout' | 'parse' | 'truncated' | 'permission' | 'other' {
  if (e instanceof DeferredRetryError) return 'rate_limited';
  const m = e instanceof Error ? e.message : String(e);
  if (/permission/i.test(m)) return 'permission';
  if (/incomplete|drift|unexpected .*batch|missing .*ids?/i.test(m)) return 'truncated';
  if (/malformed|invalid|missing pmid|missing .*title|xml|json/i.test(m)) return 'parse';
  if (/network|timeout|abort/i.test(m)) return 'timeout';
  return 'other';
}

export async function runIngestion(db: Db, opt: IngestOptions, externalFetchEnabled = false): Promise<IngestResult> {
  await assertIngestAllowed(db, opt.sourceId, opt.mode, externalFetchEnabled);
  let runId: number;
  try {
    const r = await db.query<{ run_id: string }>(
      `INSERT INTO ingestion_runs (source_id, query_version, window_start, window_end) VALUES ($1,$2,$3,$4) RETURNING run_id`,
      [opt.sourceId, opt.queryVersion, opt.window.start, opt.window.end],
    );
    runId = Number(r.rows[0]!.run_id);
  } catch (e) {
    if ((e as { code?: string }).code === '23505') throw new AlreadyRunningError(`ingestion already running for ${opt.sourceId}`);
    throw e;
  }

  let raws: RawRecord[];
  try {
    raws = await opt.fetchRecords();
  } catch (e) {
    const kind = classifyFetchError(e);
    await db.query(
      `UPDATE ingestion_runs SET status='failed', finished_at=now(), error_kind=$2, error_detail=$3 WHERE run_id=$1`,
      [runId, kind, String((e as Error).message).slice(0, 500)],
    );
    return { runId, status: 'failed', fetched: 0, inserted: 0, duplicates: 0, updated: 0, conflicts: 0, evidenceIds: [], error: kind };
  }

  try {
    return await withTx(db, async (tx) => {
      const res = await upsertRawRecords(tx, runId, raws);
      await tx.query(
        `UPDATE ingestion_runs SET status='succeeded', finished_at=now(), fetched_count=$2, inserted_count=$3,
           duplicate_count=$4, conflict_count=$5, expected_count=$2 WHERE run_id=$1`,
        [runId, raws.length, res.inserted, res.duplicates, res.conflicts],
      );
      await tx.query(
        `INSERT INTO source_state (source_id, last_success_window_end, last_success_run_id, updated_at)
           VALUES ($1,$2,$3,now())
         ON CONFLICT (source_id) DO UPDATE SET
           last_success_window_end = GREATEST(source_state.last_success_window_end, EXCLUDED.last_success_window_end),
           last_success_run_id = EXCLUDED.last_success_run_id, updated_at = now()`,
        [opt.sourceId, opt.window.end, runId],
      );
      await audit(tx, 'pipeline', 'ingestion_succeeded', opt.sourceId, { runId, ...res, evidenceIds: undefined });
      return { runId, status: 'succeeded' as const, fetched: raws.length, ...res };
    });
  } catch (e) {
    await db.query(
      `UPDATE ingestion_runs SET status='failed', finished_at=now(), error_kind='other', error_detail=$2 WHERE run_id=$1`,
      [runId, String((e as Error).message).slice(0, 500)],
    );
    return { runId, status: 'failed', fetched: raws.length, inserted: 0, duplicates: 0, updated: 0, conflicts: 0, evidenceIds: [], error: 'other' };
  }
}

/** 異常終了で残った running を失敗扱いにする（排他の解除）。 */
export async function recoverStaleRuns(db: Db, olderThanMinutes = 120): Promise<number> {
  const r = await db.query(
    `UPDATE ingestion_runs SET status='failed', finished_at=now(), error_kind='other', error_detail='stale run recovered'
      WHERE status='running' AND started_at < now() - make_interval(mins => $1)`,
    [olderThanMinutes],
  );
  return r.rowCount ?? 0;
}

export async function upsertRawRecords(tx: Tx, runId: number | null, raws: RawRecord[]) {
  let inserted = 0, duplicates = 0, updated = 0, conflicts = 0;
  const evidenceIds: string[] = [];
  for (const raw of raws) {
    const found = await tx.query<{ evidence_id: string }>(
      `SELECT DISTINCT evidence_id FROM identifiers WHERE (id_type, value_normalized) IN (SELECT * FROM unnest($1::text[], $2::text[]))`,
      [raw.identifiers.map((i) => i.type), raw.identifiers.map((i) => i.normalized)],
    );
    const hash = metadataHash(raw);
    if (found.rowCount === 0) {
      const ins = await tx.query<{ evidence_id: string }>(
        `INSERT INTO records (document_type, title_original, title_language, journal, journal_abbr, volume, issue, pages,
            authors, author_count, publication_types, pub_date, pub_date_precision, epub_date, epub_date_precision, languages,
            created_by_run, primary_source_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING evidence_id`,
        [raw.documentType, raw.titleOriginal, raw.titleLanguage ?? null, raw.journal ?? null, raw.journalAbbr ?? null, raw.volume ?? null,
          raw.issue ?? null, raw.pages ?? null, raw.authors ?? [], raw.authorCount ?? null, raw.publicationTypes ?? [],
          raw.pubDate?.iso ?? null, raw.pubDate?.precision ?? null, raw.epubDate?.iso ?? null, raw.epubDate?.precision ?? null,
          raw.languages ?? [], runId, raw.sourceId],
      );
      const id = ins.rows[0]!.evidence_id;
      for (const i of raw.identifiers) {
        await tx.query(
          `INSERT INTO identifiers (evidence_id, id_type, value_normalized, value_raw, source_id) VALUES ($1,$2,$3,$4,$5)`,
          [id, i.type, i.normalized, i.raw, raw.sourceId],
        );
      }
      const v = await tx.query<{ version_id: string }>(
        `INSERT INTO record_versions (evidence_id, source_id, run_id, retrieved_at, content_hash, change_kind, metadata)
         VALUES ($1,$2,$3,$4,$5,'initial',$6) RETURNING version_id`,
        [id, raw.sourceId, runId, raw.retrievedAt, hash, rawToStoredMetadata(raw)],
      );
      const design = designFromPublicationTypes(raw.publicationTypes ?? [], raw.titleOriginal);
      if (design) {
        await tx.query(
          `INSERT INTO study_fields (evidence_id, field_key, value, statement_kind, data_status, derived_from, source_version_id, extracted_by_kind)
           VALUES ($1,'study_design',$2,'fact','not_verified','pubmed_publication_type',$3,'rule')`,
          [id, design, Number(v.rows[0]!.version_id)],
        );
      }
      await assignTopics(tx, id, raw.topicHints);
      await recordNotices(tx, id, raw);
      inserted++;
      evidenceIds.push(id);
      continue;
    }
    if (found.rowCount! > 1) {
      await tx.query(`INSERT INTO identity_conflicts (run_id, candidate, matched_ids) VALUES ($1,$2,$3)`, [
        runId, rawToStoredMetadata(raw), found.rows.map((r) => r.evidence_id),
      ]);
      conflicts++;
      continue;
    }
    const id = found.rows[0]!.evidence_id;
    evidenceIds.push(id);
    for (const i of raw.identifiers) {
      await tx.query(
        `INSERT INTO identifiers (evidence_id, id_type, value_normalized, value_raw, source_id) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (id_type, value_normalized) DO NOTHING`,
        [id, i.type, i.normalized, i.raw, raw.sourceId],
      );
    }
    await assignTopics(tx, id, raw.topicHints);
    await recordNotices(tx, id, raw);
    const cur = await tx.query<{ version_id: string; content_hash: string }>(
      `SELECT version_id, content_hash FROM record_versions WHERE evidence_id=$1 AND source_id=$2 AND is_current`,
      [id, raw.sourceId],
    );
    if (cur.rows[0]?.content_hash === hash) {
      duplicates++;
      continue;
    }
    if (cur.rows[0]) await tx.query(`UPDATE record_versions SET is_current=false WHERE version_id=$1`, [cur.rows[0].version_id]);
    // 以前と同じ内容に戻った場合（A→B→A）は、新しい行を作らず過去の版を現行に戻す（一意制約違反で取込全体を止めない）
    const past = await tx.query<{ version_id: string }>(
      `SELECT version_id FROM record_versions WHERE evidence_id=$1 AND source_id=$2 AND content_hash=$3`,
      [id, raw.sourceId, hash],
    );
    if (past.rows[0]) {
      await tx.query(`UPDATE record_versions SET is_current=true WHERE version_id=$1`, [past.rows[0].version_id]);
      await tx.query(
        `INSERT INTO integrity_events (evidence_id, kind, detected_via, status, detail) VALUES ($1,'source_version_change',$2,'candidate',$3)`,
        [id, raw.sourceId, `metadata reverted to record version #${past.rows[0].version_id}`],
      );
    } else {
      await tx.query(
        `INSERT INTO record_versions (evidence_id, source_id, run_id, retrieved_at, content_hash, change_kind, metadata)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [id, raw.sourceId, runId, raw.retrievedAt, hash, cur.rows[0] ? 'metadata_update' : 'initial', rawToStoredMetadata(raw)],
      );
    }
    await applyBibliographicUpdate(tx, id, raw);
    updated++;
  }
  return { inserted, duplicates, updated, conflicts, evidenceIds: [...new Set(evidenceIds)] };
}

/** records の列 ← RawRecord の項目。pub_date などは精度と対で更新する。 */
const BIB_FIELDS: { key: keyof RawRecord; cols: string[]; array?: boolean; value: (r: RawRecord) => unknown[] }[] = [
  { key: 'titleOriginal', cols: ['title_original'], value: (r) => [r.titleOriginal] },
  { key: 'titleLanguage', cols: ['title_language'], value: (r) => [r.titleLanguage] },
  { key: 'journal', cols: ['journal'], value: (r) => [r.journal] },
  { key: 'journalAbbr', cols: ['journal_abbr'], value: (r) => [r.journalAbbr] },
  { key: 'volume', cols: ['volume'], value: (r) => [r.volume] },
  { key: 'issue', cols: ['issue'], value: (r) => [r.issue] },
  { key: 'pages', cols: ['pages'], value: (r) => [r.pages] },
  { key: 'authors', cols: ['authors'], array: true, value: (r) => [r.authors] },
  { key: 'authorCount', cols: ['author_count'], value: (r) => [r.authorCount] },
  { key: 'publicationTypes', cols: ['publication_types'], array: true, value: (r) => [r.publicationTypes] },
  { key: 'pubDate', cols: ['pub_date', 'pub_date_precision'], value: (r) => [r.pubDate?.iso, r.pubDate?.precision] },
  { key: 'epubDate', cols: ['epub_date', 'epub_date_precision'], value: (r) => [r.epubDate?.iso, r.epubDate?.precision] },
  { key: 'languages', cols: ['languages'], array: true, value: (r) => [r.languages] },
];

/**
 * 既存書誌の保護つき更新。
 * - 取得元が返さなかった項目（undefined・null・空配列）は変更しない＝値を消さない
 * - 主情報源（records.primary_source_id）は返した項目を上書きできる。それ以外の情報源は空欄だけを埋める
 * 主情報源の値が誤っている場合の修正は、人の編集（監査記録つき）で行う。
 */
export async function applyBibliographicUpdate(tx: Tx, evidenceId: string, raw: RawRecord): Promise<void> {
  const p = await tx.query<{ primary_source_id: string | null }>(`SELECT primary_source_id FROM records WHERE evidence_id=$1`, [evidenceId]);
  const primary = p.rows[0]?.primary_source_id ?? null;
  const isPrimary = primary === null || primary === raw.sourceId;
  const sets: string[] = [];
  const params: unknown[] = [evidenceId];
  const param = (v: unknown) => '$' + String(params.push(v));
  for (const f of BIB_FIELDS) {
    const v = raw[f.key];
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)) continue;
    const vals = f.value(raw);
    const lead = f.cols[0]!;
    const empty = f.array ? `cardinality(${lead}) = 0` : `${lead} IS NULL`;
    f.cols.forEach((col, i) => {
      const ph = param(vals[i] ?? null);
      sets.push(isPrimary ? `${col} = ${ph}` : `${col} = CASE WHEN ${empty} THEN ${ph} ELSE ${col} END`);
    });
  }
  if (primary === null) sets.push(`primary_source_id = ${param(raw.sourceId)}`);
  if (sets.length) await tx.query(`UPDATE records SET ${sets.join(', ')} WHERE evidence_id = $1`, params);
}

/** 取得元が示した訂正・撤回・懸念・新版の関係を、対象の研究に候補として記録する（同じ通知は一度だけ）。 */
export async function recordNotices(tx: Tx, evidenceId: string, raw: RawRecord): Promise<number> {
  let n = 0;
  for (const notice of raw.notices ?? []) {
    const target = await noticeTarget(tx, evidenceId, notice);
    if (!target) continue; // 対象がDBにない（旧版など）。推測で別の研究に付けない
    const about = notice.target === 'self' ? 'self' : `${notice.target.type}:${notice.target.normalized}`;
    // 通知そのものの識別子を含める：解決済みの訂正のあとに別の訂正が出たら、新しい候補として記録する
    const noticeId = notice.noticeId ? `${notice.noticeId.type}:${notice.noticeId.normalized}` : 'unidentified';
    const key = `${raw.sourceId}|${notice.relation}|${about}|notice:${noticeId}|from:${evidenceId}`;
    const r = await tx.query(
      `INSERT INTO integrity_events (evidence_id, kind, detected_via, status, detail, notice_key)
       VALUES ($1,$2,$3,'candidate',$4,$5)
       ON CONFLICT (evidence_id, notice_key) WHERE notice_key IS NOT NULL DO NOTHING`,
      [target, notice.kind, raw.sourceId, `${notice.relation} (${notice.evidenceUrl})`, key],
    );
    n += r.rowCount ?? 0;
  }
  return n;
}

async function noticeTarget(tx: Tx, evidenceId: string, notice: IntegrityNotice): Promise<string | null> {
  if (notice.target === 'self') return evidenceId;
  const r = await tx.query<{ evidence_id: string }>(`SELECT evidence_id FROM identifiers WHERE id_type=$1 AND value_normalized=$2`, [
    notice.target.type, notice.target.normalized,
  ]);
  return r.rows[0]?.evidence_id ?? null;
}

async function assignTopics(tx: Tx, evidenceId: string, hints: string[]) {
  for (const t of hints) {
    await tx.query(
      `INSERT INTO record_topics (evidence_id, topic_id, assigned_by_kind)
       SELECT $1, topic_id, 'rule' FROM topics WHERE topic_id = $2 ON CONFLICT DO NOTHING`,
      [evidenceId, t],
    );
  }
}

/** 保存する書誌項目（抄録・本文を含まない） */
export function rawToStoredMetadata(r: RawRecord) {
  return {
    identifiers: r.identifiers.map((i) => ({ type: i.type, value: i.normalized })),
    title: r.titleOriginal,
    journal: r.journal,
    volume: r.volume,
    issue: r.issue,
    pages: r.pages,
    authors: r.authors,
    author_count: r.authorCount,
    publication_types: r.publicationTypes,
    pub_date: r.pubDate,
    epub_date: r.epubDate,
    languages: r.languages,
  };
}

/** 欠損期間回収：最終成功地点から現在までを、重なりを持たせた窓に分割する（純関数）。 */
export function computeWindows(lastSuccessEnd: Date | null, now: Date, opts: { overlapDays?: number; maxWindowDays?: number; initialLookbackDays?: number } = {}) {
  const day = 86_400_000;
  const overlap = (opts.overlapDays ?? 3) * day;
  const maxLen = (opts.maxWindowDays ?? 7) * day;
  const startBase = lastSuccessEnd ? lastSuccessEnd.getTime() - overlap : now.getTime() - (opts.initialLookbackDays ?? 7) * day;
  const windows: { start: Date; end: Date }[] = [];
  for (let s = startBase; s < now.getTime(); s += maxLen) {
    windows.push({ start: new Date(s), end: new Date(Math.min(s + maxLen, now.getTime())) });
  }
  return windows;
}
