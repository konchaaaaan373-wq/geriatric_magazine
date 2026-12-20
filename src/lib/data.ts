/**
 * ビルド時にスナップショットを読む。サイトは正本DBに接続しない。
 * SNAPSHOT_CHANNEL 未指定時は public（承認済みのみ）。
 * 読む場所：SNAPSHOT_FILE があればそれ。なければ
 *   public  → data/published/public/snapshot.json（リポジトリで管理する公開用。npm run snapshot:publish で更新）
 *   preview → data/snapshots/preview/snapshot.json（手元の生成物、Git 管理外）
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AssetView, Channel, EvidenceView, Snapshot, TopicView } from '../../pipeline/snapshot-types.ts';
import { PUBLISHED_PUBLIC_SNAPSHOT } from '../../pipeline/published-snapshot.ts';
import { PUBLIC_SITE_ORIGIN } from './site-origin';

export const channel: Channel = process.env['SNAPSHOT_CHANNEL'] === 'preview' ? 'preview' : 'public';
export const isPreview = channel === 'preview';
/** 表示試験専用。実研究のfixtureや公開用スナップショットと混ぜない。 */
export const isDesignSpecimen = process.env['DESIGN_SPECIMEN'] === 'true';
if (isDesignSpecimen && !isPreview) throw new Error('Design specimens are local preview builds only');
/** 検索エンジンへの公開は本番公開の承認後に限る。既定は noindex。 */
export const allowIndexing = !isPreview && process.env['ALLOW_INDEXING'] === 'true';

let cache: Snapshot | null = null;

export function snapshot(): Snapshot {
  if (cache) return cache;
  const file =
    process.env['SNAPSHOT_FILE'] ||
    (channel === 'public' ? PUBLISHED_PUBLIC_SNAPSHOT : resolve(process.cwd(), 'data/snapshots/preview/snapshot.json'));
  let snap: Snapshot;
  try {
    snap = JSON.parse(readFileSync(file, 'utf8')) as Snapshot;
  } catch (e) {
    throw new Error(`snapshot not found: ${file}. ${channel === 'public' ? 'Run "npm run snapshot:publish" and commit the file.' : 'Run "npm run snapshot -- preview" or "npm run snapshot:fixture" first.'} (${(e as Error).message})`);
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
/** 基本概念（ADR-0012）。古い公開用スナップショット（concepts なし）も読めるようにする */
export const conceptList = (): AssetView[] => snapshot().concepts ?? [];
export const conceptSources = () => snapshot().concept_sources ?? [];
export const conceptBySlug = (slug: string) => conceptList().find((c) => c.slug === slug);
/** 論説（ADR-0013）。古い公開用スナップショット（perspectives なし）も読めるようにする */
export const perspectiveList = (): AssetView[] => snapshot().perspectives ?? [];
export const perspectiveBySlug = (slug: string) => perspectiveList().find((p) => p.slug === slug);
/** 恒久URLの基点（canonical・構造化データ・サイトマップ）。本番以外の確認用にのみ SITE_URL で切り替えられる。 */
export const siteOrigin = (process.env['SITE_URL'] ?? PUBLIC_SITE_ORIGIN).replace(/\/$/, '');
export const absoluteUrl = (path: string) => `${siteOrigin}${path}`;

/**
 * 論説（Perspective）を入口に出すか（2026-12-01 の本人の方針：論説は事業化まで出さない）。
 * 公開版では、人の承認を経た論説が1本以上あるときだけナビ・トップ・サイトマップに出す。試作版（非配信）では仕組みの確認のため出す。
 */
export const perspectivesVisible = (): boolean => isPreview || perspectiveList().some((p) => p.human_approved);
