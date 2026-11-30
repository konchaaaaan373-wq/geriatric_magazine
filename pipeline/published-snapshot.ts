/**
 * 公開用スナップショット（リポジトリで管理する、承認済みだけのスナップショット）。
 *
 * 公開サイトのビルド（npm run build）は DB に接続せず、このファイルだけを読む。
 * 更新は npm run snapshot:publish（scripts/publish-snapshot.ts）が行い、内容が変わったときだけ書き換える。
 * 将来の日次更新では、承認後に有効化するジョブが同じコマンドを DB から実行してコミットし、
 * そのプッシュで Netlify が再ビルドする（ADR-0006）。人の手作業は要らない。
 *
 * ここでの検査は、公開ゲートの3段のうち2段目にあたる。
 *   1. selectForChannel（pipeline/snapshot.ts）：承認済みだけを選ぶ
 *   2. verifyPublicSnapshot（ここ）：書き出す前・コミットされたファイルを CI で検査
 *   3. verifyPublicBuild（scripts/verify-public-build.ts）：ビルド結果の漏えい検査
 */
import { resolve } from 'node:path';
import { sha256 } from './hash.ts';
import { snapshotHashBody, type Snapshot } from './snapshot-types.ts';

export const PUBLISHED_PUBLIC_SNAPSHOT_PATH = 'data/published/public/snapshot.json';
/** ビルド・検査はリポジトリ直下から実行する（npm scripts）。Astro のバンドル後も変わらないよう cwd 基準にする */
export const PUBLISHED_PUBLIC_SNAPSHOT = resolve(process.cwd(), PUBLISHED_PUBLIC_SNAPSHOT_PATH);

export interface SnapshotProblem { rule: string; detail: string }

/** 公開してよいスナップショットかを検査する。問題がなければ空配列 */
export function verifyPublicSnapshot(snap: Snapshot): SnapshotProblem[] {
  const p: SnapshotProblem[] = [];
  const add = (rule: string, detail: string) => p.push({ rule, detail });
  if (snap.meta.channel !== 'public') add('channel', `snapshot channel is ${snap.meta.channel}`);
  if (snap.internal !== null) add('internal-in-snapshot', 'public snapshot carries internal view');
  if (sha256(snapshotHashBody(snap)) !== snap.meta.content_hash) add('content-hash', 'content does not match meta.content_hash (edited by hand?)');
  for (const e of snap.evidence) {
    if (!e.summary?.human_approved) add('snapshot-unapproved-evidence', e.evidence_id);
    if (e.retracted) add('snapshot-retracted-evidence', e.evidence_id);
    if (e.notice_open) add('snapshot-open-notice', e.evidence_id);
    for (const [k, f] of Object.entries(e.fields)) if (!f.human_verified) add('snapshot-unverified-field', `${e.evidence_id}.${k}`);
    for (const o of e.outcomes) {
      if (!o.human_verified) add('snapshot-unverified-outcome', e.evidence_id);
      if (o.locator && Object.keys(o.locator).some((k) => k !== 'section' && k !== 'source_url')) add('snapshot-outcome-ai-note', e.evidence_id);
    }
  }
  for (const a of snap.articles) if (!a.human_approved) add('snapshot-unapproved-article', a.asset_id);
  for (const t of snap.topics) if (t.page && !t.page.human_approved) add('snapshot-unapproved-topic-page', t.topic_id);
  for (const c of snap.concepts ?? []) {
    if (!c.page?.human_approved) add('snapshot-unapproved-concept', c.concept_id);
    if (c.criteria.length === 0) add('snapshot-concept-without-criteria', c.concept_id);
    for (const k of c.criteria) {
      if (!k.human_verified || k.data_status !== 'reported') add('snapshot-unverified-criterion', `${c.concept_id}.${k.criterion_key}`);
      if (k.threshold_kind === 'numeric' && (k.comparator == null || k.value == null || k.unit == null)) add('snapshot-criterion-boundary-missing', `${c.concept_id}.${k.criterion_key}`);
    }
  }
  return p;
}
