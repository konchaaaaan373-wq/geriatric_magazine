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
import { syncEvidenceCards } from './evidence-card.ts';
import { loadModel, selectForChannel, writeSnapshot } from './snapshot.ts';
import { PUBLISHED_PUBLIC_SNAPSHOT, verifyPublicSnapshot } from './published-snapshot.ts';
import type { Snapshot } from './snapshot-types.ts';

export interface DailyReport {
  started_at: string;
  dry_run: boolean;
  sources: { source_id: string; status: 'skipped' | 'succeeded' | 'failed'; detail: string }[];
  public_changed: boolean;
  preview_changed: boolean;
  /** 配信に使う公開用スナップショット（data/published/public/snapshot.json）と、正本DBから作った公開版が違う */
  published_stale: boolean;
  /** 正本DBから作った公開版が公開ゲートの検査に通らない（配信してはいけない） */
  gate_problems: string[];
  deploy_needed: boolean;
  failed: boolean;
  /** 書誌カードの同期（ADR-0015）：新しく作った・書誌が変わって新しい版にしたカード。dry run では作る予定の数 */
  cards?: { created: number; updated: number };
}

/** 配信に使う公開用スナップショットの content_hash（ファイルがなければ null） */
async function publishedHash(file = PUBLISHED_PUBLIC_SNAPSHOT): Promise<string | null> {
  const { readFile } = await import('node:fs/promises');
  try {
    return (JSON.parse(await readFile(file, 'utf8')) as Snapshot).meta.content_hash;
  } catch {
    return null;
  }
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

/**
 * dryRun：取得・スナップショットの書き出し・記録を行わず、正本DBから作った公開版と配信中の公開用スナップショットを比べるだけ（S07）。
 * 本稼働（定期実行・外部取得）は本人の承認まで無効（ADR-0007）。
 */
export async function runDaily(db: Db, now = new Date(), opts: { dryRun?: boolean; publishedFile?: string } = {}): Promise<DailyReport> {
  const dryRun = opts.dryRun === true;
  const report: DailyReport = {
    started_at: now.toISOString(), dry_run: dryRun, sources: [], public_changed: false, preview_changed: false,
    published_stale: false, gate_problems: [], deploy_needed: false, failed: false,
  };
  if (dryRun) {
    report.sources.push({ source_id: '*', status: 'skipped', detail: 'dry run (no fetch, no writes)' });
    const c = await syncEvidenceCards(db, 'pipeline', { dryRun: true });
    report.cards = { created: c.created.length, updated: c.updated.length };
    return finishReport(db, report, opts.publishedFile);
  }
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
  // 取り込んだ研究の書誌カードを作る・書誌が変わったカードを新しい版にする（確認待ちに置くだけ。承認・公開は人）
  const c = await syncEvidenceCards(db, 'pipeline');
  report.cards = { created: c.created.length, updated: c.updated.length };
  report.public_changed = (await writeSnapshot(db, 'public')).changed;
  report.preview_changed = (await writeSnapshot(db, 'preview')).changed;
  return finishReport(db, report, opts.publishedFile);
}

/** 公開用スナップショットとの比較・公開ゲートの検査・失敗の判定。dry run では記録しない */
async function finishReport(db: Db, report: DailyReport, publishedFile?: string): Promise<DailyReport> {
  const next = selectForChannel(await loadModel(db), 'public', report.started_at);
  report.gate_problems = verifyPublicSnapshot(next).map((p) => `${p.rule}: ${p.detail}`);
  report.published_stale = (await publishedHash(publishedFile)) !== next.meta.content_hash;
  report.failed = report.sources.some((s) => s.status === 'failed') || report.gate_problems.length > 0;
  // 配信が必要なのは、公開用スナップショットが古く、新しい公開版がゲートに通るときだけ
  report.deploy_needed = report.published_stale && report.gate_problems.length === 0;
  if (!report.dry_run) await audit(db, 'pipeline', 'daily_run', null, report as unknown as Record<string, unknown>);
  return report;
}
