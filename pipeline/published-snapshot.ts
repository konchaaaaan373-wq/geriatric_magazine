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
import type { Snapshot } from './snapshot-types.ts';
import { BRIEF_MAX_LINES, briefLines } from './evidence-brief.ts';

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
  const body = { evidence: snap.evidence, topics: snap.topics, articles: snap.articles, concepts: snap.concepts, concept_sources: snap.concept_sources, perspectives: snap.perspectives, internal: snap.internal };
  if (sha256(body) !== snap.meta.content_hash) add('content-hash', 'content does not match meta.content_hash (edited by hand?)');
  for (const e of snap.evidence) {
    // 承認済みの要約か、承認済みの書誌カード（ADR-0015）のどちらかが必要
    if (!e.summary?.human_approved && !e.card?.human_approved) add('snapshot-unapproved-evidence', e.evidence_id);
    if (e.summary && !e.summary.human_approved) add('snapshot-unapproved-summary', e.evidence_id);
    if (e.retracted) add('snapshot-retracted-evidence', e.evidence_id);
    // 30秒サマリーの一言は2〜3行（docs/data-spec.md §5）。表示で切らずにここで止める（承認した文の一部だけを公開しない）
    if (e.summary && briefLines(e.summary.extra).length > BRIEF_MAX_LINES) add('snapshot-brief-too-long', e.evidence_id);
    if (e.notice_open) add('snapshot-open-notice', e.evidence_id);
    for (const [k, f] of Object.entries(e.fields)) if (!f.human_verified) add('snapshot-unverified-field', `${e.evidence_id}.${k}`);
    for (const o of e.outcomes) {
      if (!o.human_verified) add('snapshot-unverified-outcome', e.evidence_id);
      if (o.locator && Object.keys(o.locator).some((k) => k !== 'section' && k !== 'source_url')) add('snapshot-outcome-ai-note', e.evidence_id);
    }
  }
  for (const a of snap.articles) if (!a.human_approved) add('snapshot-unapproved-article', a.asset_id);
  for (const t of snap.topics) if (t.page && !t.page.human_approved) add('snapshot-unapproved-topic-page', t.topic_id);
  if (!Array.isArray(snap.concepts) || !Array.isArray(snap.concept_sources)) add('snapshot-shape', 'concepts / concept_sources missing (regenerate with npm run snapshot:publish)');
  for (const c of snap.concepts ?? []) {
    if (!c.human_approved || c.asset_kind !== 'concept') add('snapshot-unapproved-concept', c.asset_id);
    if (!c.extra['concept']) add('snapshot-concept-without-content', c.asset_id);
  }
  for (const s of snap.concept_sources ?? []) if (s.rights_decision !== 'approved_for_summary') add('snapshot-concept-source-rights', s.source_key);
  if (!Array.isArray(snap.perspectives)) add('snapshot-shape', 'perspectives missing (regenerate with npm run snapshot:publish)');
  for (const x of snap.perspectives ?? []) {
    if (!x.human_approved || x.asset_kind !== 'perspective') add('snapshot-unapproved-perspective', x.asset_id);
    const c = x.extra['perspective'] as { byline?: { kind?: string } } | undefined;
    if (!c) add('snapshot-perspective-without-content', x.asset_id);
    // 実在の執筆者の論説には、署名済みで公開表示に同意した執筆者のクレジットが必ずある（ないなら DB の規則を経ていない）
    if (c?.byline?.kind === 'named_authors' && !(x.credits ?? []).some((k) => k.role === 'author' || k.role === 'co_author')) add('snapshot-perspective-without-author', x.asset_id);
  }
  // クレジットは公開中の版だけ。未承認の資産に名前を載せない
  for (const a of [...snap.articles, ...(snap.concepts ?? []), ...(snap.perspectives ?? [])]) if (!a.human_approved && a.credits?.length) add('snapshot-credit-on-unapproved', a.asset_id);
  return p;
}
