/**
 * 収集 → 重複排除 → 原文版の保存。
 * - 冪等：同じ入力を何度流しても、記録件数は変わらない（識別子の一意制約＋内容ハッシュ）
 * - 排他：source ごとに running は1件（部分一意インデックス）。重複起動は AlreadyRunningError
 * - 失敗時：run を failed にし、source_state.last_success は進めない
 * - 識別子が別々の既存レコードを指す場合は自動統合せず identity_conflicts に記録
 */
import type { Db, Tx } from './db.ts';
import { audit, withTx } from './db.ts';
import { sha256 } from './hash.ts';
import type { RawRecord } from './types.ts';
import { FetchError } from './sources/pubmed.ts';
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
  const { retrievedAt: _r, topicHints: _t, ...rest } = r;
  return sha256(rest);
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
    const kind = e instanceof FetchError ? e.kind : 'other';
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
            authors, author_count, publication_types, pub_date, pub_date_precision, epub_date, epub_date_precision, languages, created_by_run)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING evidence_id`,
        [raw.documentType, raw.titleOriginal, raw.titleLanguage, raw.journal, raw.journalAbbr, raw.volume, raw.issue, raw.pages,
          raw.authors, raw.authorCount, raw.publicationTypes, raw.pubDate?.iso ?? null, raw.pubDate?.precision ?? null,
          raw.epubDate?.iso ?? null, raw.epubDate?.precision ?? null, raw.languages, runId],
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
      const design = designFromPublicationTypes(raw.publicationTypes, raw.titleOriginal);
      if (design) {
        await tx.query(
          `INSERT INTO study_fields (evidence_id, field_key, value, statement_kind, data_status, derived_from, source_version_id, extracted_by_kind)
           VALUES ($1,'study_design',$2,'fact','not_verified','pubmed_publication_type',$3,'rule')`,
          [id, design, Number(v.rows[0]!.version_id)],
        );
      }
      await assignTopics(tx, id, raw.topicHints);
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
    await tx.query(
      `UPDATE records SET title_original=$2, journal=$3, journal_abbr=$4, volume=$5, issue=$6, pages=$7, authors=$8,
          author_count=$9, publication_types=$10, pub_date=$11, pub_date_precision=$12, epub_date=$13, epub_date_precision=$14
        WHERE evidence_id=$1`,
      [id, raw.titleOriginal, raw.journal, raw.journalAbbr, raw.volume, raw.issue, raw.pages, raw.authors, raw.authorCount,
        raw.publicationTypes, raw.pubDate?.iso ?? null, raw.pubDate?.precision ?? null, raw.epubDate?.iso ?? null, raw.epubDate?.precision ?? null],
    );
    updated++;
  }
  return { inserted, duplicates, updated, conflicts, evidenceIds: [...new Set(evidenceIds)] };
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
