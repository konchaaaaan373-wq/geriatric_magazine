/**
 * 書誌カードの同期・確認・公開（ADR-0015）。
 *
 * - syncEvidenceCards：書誌の公開が認められた情報源の研究ごとに、書誌からカードの版を作る（system）。
 *   中身が変わったときだけ新しい版にし、確認待ち（in_review）に置く。公開中の版は人が承認し直すまで変わらない
 *   （中身が書誌と食い違うあいだ、公開版のスナップショットはその研究を出さない。pipeline/snapshot.ts）
 * - approveCards：人が原典と照合したカードを承認する。版ごとに、画面で見た版と同じ場合だけ記録する
 * - publishApproved：承認済みで未公開の資産をまとめて公開する（公開の役割。DB が承認と通知を確かめる）
 *
 * 承認・公開の最終的な強制は DB（has_valid_approval・役割・通知の保留）。ここは手間を減らすための入口。
 */
import type { Db } from './db.ts';
import { audit, withTx } from './db.ts';
import { createVersion, publish, recordReview, versionHash, VersionConflict } from './editorial.ts';
import { identifierUrl, type IdType } from './ids.ts';
import { loadModel } from './snapshot.ts';
import { cardAssetId, cardContent, type EvidenceCard } from './evidence-card-content.ts';

export interface CardSyncResult { created: string[]; updated: string[]; unchanged: number; skipped: { evidence_id: string; reason: string }[] }

/** カードの版の入力。title は原題、本文の節は持たない */
function cardVersion(card: EvidenceCard) {
  return {
    title: card.title_original, dek: null, body: [], extra: { card },
    evidence: [{ evidenceId: card.evidence_id, role: 'primary' as const }],
  };
}

export async function syncEvidenceCards(db: Db, actor = 'pipeline', opts: { dryRun?: boolean } = {}): Promise<CardSyncResult> {
  const model = await loadModel(db);
  const existing = new Map((await db.query<{ primary_evidence_id: string; asset_id: string; editorial_status: string; content_hash: string | null }>(
    `SELECT a.primary_evidence_id, a.asset_id, a.editorial_status, v.content_hash
       FROM editorial_assets a LEFT JOIN asset_versions v ON v.version_id = a.current_version_id
      WHERE a.asset_kind = 'evidence_card'`)).rows.map((r) => [r.primary_evidence_id, r]));
  const out: CardSyncResult = { created: [], updated: [], unchanged: 0, skipped: [] };
  for (const e of model.evidence) {
    if (e.retracted) { out.skipped.push({ evidence_id: e.evidence_id, reason: 'retracted' }); continue; }
    if (!model.metadataPublishable[e.source_id]) { out.skipped.push({ evidence_id: e.evidence_id, reason: `source ${e.source_id} does not allow publishing bibliographic data` }); continue; }
    const card = cardContent(e);
    const v = cardVersion(card);
    const hash = versionHash(v);
    const cur = existing.get(e.evidence_id);
    if (cur && ['excluded', 'archived'].includes(cur.editorial_status)) { out.skipped.push({ evidence_id: e.evidence_id, reason: cur.editorial_status }); continue; }
    if (cur && cur.content_hash === hash) { out.unchanged++; continue; }
    if (opts.dryRun) { (cur ? out.updated : out.created).push(cur?.asset_id ?? cardAssetId(e.evidence_id)); continue; }
    const assetId = cur?.asset_id ?? cardAssetId(e.evidence_id);
    await withTx(db, async (tx) => {
      if (!cur) {
        await tx.query(
          `INSERT INTO editorial_assets (asset_id, asset_kind, audience, slug, primary_evidence_id) VALUES ($1,'evidence_card','professional',$2,$3)`,
          [assetId, e.evidence_id.toLowerCase(), e.evidence_id]);
      }
      await createVersion(tx, { assetId, ...v, createdByKind: 'system' });
      // 書誌から作るだけで編集の工程がないので、そのまま確認待ちにする
      await tx.query(`UPDATE editorial_assets SET editorial_status='in_review' WHERE asset_id=$1 AND editorial_status='draft'`, [assetId]);
      await audit(tx, actor, cur ? 'update_evidence_card' : 'create_evidence_card', assetId, { evidence_id: e.evidence_id });
    });
    (cur ? out.updated : out.created).push(assetId);
  }
  return out;
}

export interface CardQueueItem {
  asset_id: string;
  evidence_id: string;
  version_id: string;
  version_no: number;
  editorial_status: string;
  hold_reason: string | null;
  card: EvidenceCard;
  /** 公開中の版があり、現在の版と違う（書誌が変わった） */
  live_differs: boolean;
  links: { label: string; href: string }[];
  topic_names: string[];
}

/** 確認待ち（in_review / needs_recheck）と承認済み・未公開のカード */
export async function cardQueue(db: Db, opts: { statuses?: string[] } = {}): Promise<CardQueueItem[]> {
  const statuses = opts.statuses ?? ['in_review', 'needs_recheck', 'approved'];
  const topics = new Map((await db.query<{ topic_id: string; name_ja: string }>(`SELECT topic_id, name_ja FROM topics`)).rows.map((t) => [t.topic_id, t.name_ja]));
  const r = await db.query<{ asset_id: string; primary_evidence_id: string; version_id: string; version_no: number; editorial_status: string; hold_reason: string | null; body: { extra: { card: EvidenceCard } }; live_version_id: string | null }>(
    `SELECT a.asset_id, a.primary_evidence_id, v.version_id, v.version_no, a.editorial_status, a.hold_reason, v.body, l.version_id AS live_version_id
       FROM editorial_assets a JOIN asset_versions v ON v.version_id = a.current_version_id
       LEFT JOIN live_assets l ON l.asset_id = a.asset_id
      WHERE a.asset_kind = 'evidence_card' AND a.editorial_status = ANY($1::text[])
      ORDER BY a.primary_evidence_id`, [statuses]);
  return r.rows.map((x) => {
    const card = x.body.extra.card;
    const links = card.identifiers.flatMap((i) => {
      const href = identifierUrl({ type: i.type as IdType, normalized: i.value });
      return href ? [{ label: `${i.type.toUpperCase()} ${i.value}`, href }] : [];
    });
    return {
      asset_id: x.asset_id, evidence_id: x.primary_evidence_id, version_id: String(x.version_id), version_no: Number(x.version_no),
      editorial_status: x.editorial_status, hold_reason: x.hold_reason, card,
      live_differs: x.live_version_id != null && String(x.live_version_id) !== String(x.version_id),
      links, topic_names: card.topics.map((t) => topics.get(t) ?? t),
    };
  });
}

export interface BatchResult { ok: string[]; failed: { asset_id: string; error: string }[] }

/**
 * 人が原典と照合したカードを承認する。画面で見た版（expectedVersionId）と同じときだけ記録する。
 * チェックリストは全項目が確認済みであること（作業台・CLI が渡す）。1枚ずつ別のトランザクションで、失敗した分だけ返す。
 */
export async function approveCards(db: Db, reviewerId: string, items: { assetId: string; expectedVersionId: string }[], checklist: Record<string, boolean>): Promise<BatchResult> {
  if (!Object.values(checklist).length || Object.values(checklist).some((x) => !x)) throw new Error('カードの承認には、チェックリストのすべての確認が必要です');
  const out: BatchResult = { ok: [], failed: [] };
  for (const it of items) {
    const kind = (await db.query<{ asset_kind: string }>(`SELECT asset_kind FROM editorial_assets WHERE asset_id=$1`, [it.assetId])).rows[0]?.asset_kind;
    if (kind !== 'evidence_card') { out.failed.push({ asset_id: it.assetId, error: '書誌カードではありません' }); continue; }
    try {
      // 通知の裁定などで要再確認になったカードは、編集の工程がないので、そのまま確認に戻してから承認する（通知が未裁定なら公開は DB が止める）
      await db.query(`UPDATE editorial_assets SET editorial_status='in_review' WHERE asset_id=$1 AND editorial_status='needs_recheck'`, [it.assetId]);
      await recordReview(db, { assetId: it.assetId, reviewerId, action: 'approve', checklist, expectedVersionId: it.expectedVersionId });
      out.ok.push(it.assetId);
    } catch (e) {
      out.failed.push({ asset_id: it.assetId, error: e instanceof VersionConflict ? '画面を開いた後に書誌が更新されました。開き直して確かめてください' : (e as Error).message });
    }
  }
  return out;
}

/** 承認済みで未公開の資産を公開する。kinds を指定すると、その種類だけ */
export async function publishApproved(db: Db, actorId: string, opts: { kinds?: string[]; assetIds?: string[] } = {}): Promise<BatchResult> {
  const r = await db.query<{ asset_id: string }>(
    `SELECT asset_id FROM editorial_assets
      WHERE editorial_status = 'approved'
        AND ($1::text[] IS NULL OR asset_kind = ANY($1::text[]))
        AND ($2::text[] IS NULL OR asset_id = ANY($2::text[]))
      ORDER BY asset_id`, [opts.kinds ?? null, opts.assetIds ?? null]);
  const out: BatchResult = { ok: [], failed: [] };
  for (const { asset_id } of r.rows) {
    try {
      await publish(db, asset_id, actorId);
      out.ok.push(asset_id);
    } catch (e) {
      out.failed.push({ asset_id, error: (e as Error).message });
    }
  }
  return out;
}
