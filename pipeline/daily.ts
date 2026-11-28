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
import { PubmedClient, PUBMED_SOURCE_ID } from './sources/pubmed.ts';
import { writeSnapshot } from './snapshot.ts';

export interface DailyReport {
  started_at: string;
  sources: { source_id: string; status: 'skipped' | 'succeeded' | 'failed'; detail: string }[];
  public_changed: boolean;
  preview_changed: boolean;
  deploy_needed: boolean;
}

/** 有効化された情報源ごとの検索式（版管理する。変更時は query_version を上げる） */
export const QUERIES: Record<string, { version: string; term: string }> = {
  [PUBMED_SOURCE_ID]: {
    version: 'pubmed-themes-v1',
    term:
      '(("Geriatric Assessment"[Mesh] OR "comprehensive geriatric assessment"[tiab]) OR ("Frailty"[Mesh] OR frail*[tiab] OR sarcopen*[tiab] OR "intrinsic capacity"[tiab]) OR ("Polypharmacy"[Mesh] OR polypharmac*[tiab] OR deprescrib*[tiab])) AND ("Aged"[Mesh] OR older[tiab] OR geriatric*[tiab])',
  },
};

export async function runDaily(db: Db, now = new Date()): Promise<DailyReport> {
  const report: DailyReport = { started_at: now.toISOString(), sources: [], public_changed: false, preview_changed: false, deploy_needed: false };
  await recoverStaleRuns(db);
  const enabled = await db.query<{ source_id: string }>(`SELECT source_id FROM sources WHERE enabled ORDER BY source_id`);
  if (!config.externalFetchEnabled || enabled.rowCount === 0) {
    report.sources.push({ source_id: '*', status: 'skipped', detail: !config.externalFetchEnabled ? 'external fetch disabled' : 'no enabled sources' });
  }
  for (const { source_id } of config.externalFetchEnabled ? enabled.rows : []) {
    const q = QUERIES[source_id];
    if (!q) {
      report.sources.push({ source_id, status: 'skipped', detail: 'no connector/query' });
      continue;
    }
    const st = await db.query(`SELECT last_success_window_end FROM source_state WHERE source_id=$1`, [source_id]);
    const windows = computeWindows(st.rows[0]?.last_success_window_end ?? null, now);
    const client = new PubmedClient({ fetch: (u) => fetch(u), tool: config.ncbiTool });
    for (const w of windows) {
      try {
        const r = await runIngestion(db, {
          sourceId: source_id, queryVersion: q.version, window: w, mode: 'connector',
          fetchRecords: async () => client.summaries(await client.searchAll(q.term, w), new Date().toISOString()),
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
