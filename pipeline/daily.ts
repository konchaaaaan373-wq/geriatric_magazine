/**
 * 日次バッチ：情報源 → 収集 → 重複排除 → スナップショット → 差分があればデプロイ要求。
 * - 外部取得が無効（既定）なら収集は「skipped」と記録し、成功扱いにしない
 * - 承認済みの差分がない日は deploy_needed=false（再デプロイしない）
 * - AI下書き生成は承認前は無効（AI境界は NullProvider）
 */
import type { Db } from './db.ts';
import { audit } from './db.ts';
import { config } from './config.ts';
import { computeWindows, recoverStaleRuns, runIngestion, PermissionError } from './ingest.ts';
import { MetadataHttp } from './collect/http.ts';
import { Pubmed } from './collect/pubmed.ts';
import { topicQueries, type Topic } from './collect/queries.ts';
import { metadataToRaw } from './collect/to-raw.ts';
import { PUBMED_SOURCE_ID } from './collect/vocab.ts';
import type { RawRecord } from './types.ts';
import { writeSnapshot } from './snapshot.ts';

export interface DailyReport {
  started_at: string;
  sources: { source_id: string; status: 'skipped' | 'succeeded' | 'failed'; detail: string }[];
  public_changed: boolean;
  preview_changed: boolean;
  deploy_needed: boolean;
}

/** 検索式の版。collect/queries.ts の式を変えたら上げる。 */
export const QUERY_VERSION: Record<string, string> = { [PUBMED_SOURCE_ID]: 'pubmed-topics-v2' };

const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * PubMed：テーマごとに、作成日（crdt）または最終改訂日（lr）が窓に入る記録を EFetch で取得する。
 * 改訂日も見るため、後から付いた訂正・撤回の関係（CommentsCorrections）を拾える。
 */
export function pubmedFetcher(http: MetadataHttp, w: { start: Date; end: Date }, abstractAcquisitionPermitted = false): () => Promise<RawRecord[]> {
  return async () => {
    const client = new Pubmed(http, { abstractAcquisitionPermitted });
    const out: RawRecord[] = [];
    for (const topic of Object.keys(topicQueries) as Topic[]) {
      const page = await client.collect(topicQueries[topic].pubmed, { from: day(w.start), to: day(w.end) }, { dateMode: 'both' });
      out.push(...page.records.map((r) => metadataToRaw(r, 'pubmed', [topic])));
    }
    return out;
  };
}

/** EFetch は抄録を含むため、抄録の取得許可（人が記録したもの）が必要 */
export async function pubmedAbstractAcquisitionPermitted(db: Db): Promise<boolean> {
  const r = await db.query<{ acquire: string }>(`SELECT acquire FROM source_permissions WHERE source_id=$1 AND data_kind='abstract'`, [PUBMED_SOURCE_ID]);
  return r.rows[0]?.acquire === 'allowed' || r.rows[0]?.acquire === 'conditional';
}

export async function runDaily(db: Db, now = new Date()): Promise<DailyReport> {
  const report: DailyReport = { started_at: now.toISOString(), sources: [], public_changed: false, preview_changed: false, deploy_needed: false };
  await recoverStaleRuns(db);
  const enabled = await db.query<{ source_id: string }>(`SELECT source_id FROM sources WHERE enabled ORDER BY source_id`);
  if (!config.externalFetchEnabled || enabled.rowCount === 0) {
    report.sources.push({ source_id: '*', status: 'skipped', detail: !config.externalFetchEnabled ? 'external fetch disabled' : 'no enabled sources' });
  }
  for (const { source_id } of config.externalFetchEnabled ? enabled.rows : []) {
    const version = QUERY_VERSION[source_id];
    if (!version) {
      report.sources.push({ source_id, status: 'skipped', detail: 'no connector/query' });
      continue;
    }
    const st = await db.query(`SELECT last_success_window_end FROM source_state WHERE source_id=$1`, [source_id]);
    const windows = computeWindows(st.rows[0]?.last_success_window_end ?? null, now);
    const permitted = await pubmedAbstractAcquisitionPermitted(db);
    if (!permitted) {
      report.sources.push({ source_id, status: 'skipped', detail: 'PubMed EFetch includes abstracts; abstract acquisition permission not recorded' });
      continue;
    }
    const http = new MetadataHttp({ live: config.externalFetchEnabled, allowedSources: ['pubmed'] });
    for (const w of windows) {
      try {
        const r = await runIngestion(db, {
          sourceId: source_id, queryVersion: version, window: w, mode: 'connector',
          fetchRecords: pubmedFetcher(http, w, permitted),
        }, config.externalFetchEnabled);
        report.sources.push({ source_id, status: r.status, detail: `${w.start.toISOString()}..${w.end.toISOString()} +${r.inserted} dup${r.duplicates} upd${r.updated}` });
        if (r.status === 'failed') break; // 失敗した窓より先へ進めない（欠損期間を作らない）
      } catch (e) {
        report.sources.push({ source_id, status: e instanceof PermissionError ? 'skipped' : 'failed', detail: (e as Error).message });
        break;
      }
    }
  }
  report.public_changed = (await writeSnapshot(db, 'public')).changed;
  report.preview_changed = (await writeSnapshot(db, 'preview')).changed;
  report.deploy_needed = report.public_changed;
  await audit(db, 'pipeline', 'daily_run', null, report as unknown as Record<string, unknown>);
  return report;
}
