/**
 * ビルド時にスナップショットを読む。サイトは正本DBに接続しない。
 * SNAPSHOT_CHANNEL 未指定時は public（承認済みのみ）。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AssetView, Channel, EvidenceView, Snapshot, TopicView } from '../../pipeline/snapshot-types.ts';

export const channel: Channel = process.env['SNAPSHOT_CHANNEL'] === 'preview' ? 'preview' : 'public';
export const isPreview = channel === 'preview';
/** 検索エンジンへの公開は本番公開の承認後に限る。既定は noindex。 */
export const allowIndexing = !isPreview && process.env['ALLOW_INDEXING'] === 'true';

let cache: Snapshot | null = null;

export function snapshot(): Snapshot {
  if (cache) return cache;
  const file = process.env['SNAPSHOT_FILE'] ?? resolve(process.cwd(), `data/snapshots/${channel}/snapshot.json`);
  let snap: Snapshot;
  try {
    snap = JSON.parse(readFileSync(file, 'utf8')) as Snapshot;
  } catch (e) {
    throw new Error(`snapshot not found: ${file}. Run "npm run snapshot -- ${channel}" first. (${(e as Error).message})`);
  }
  if (snap.meta.channel !== channel) {
    // 取り違え防止：public ビルドに preview スナップショットを読ませない
    throw new Error(`snapshot channel mismatch: build=${channel}, file=${snap.meta.channel}`);
  }
  cache = snap;
  return snap;
}

export const evidenceList = (): EvidenceView[] => snapshot().evidence;
export const topicList = (): TopicView[] => snapshot().topics;
export const articleList = (): AssetView[] => snapshot().articles;
export const evidenceById = (id: string) => snapshot().evidence.find((e) => e.evidence_id === id);
export const topicById = (id: string) => snapshot().topics.find((t) => t.topic_id === id);
export const articleById = (id: string) => snapshot().articles.find((a) => a.asset_id === id);
