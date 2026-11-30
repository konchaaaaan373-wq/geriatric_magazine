/**
 * 編集状態の操作。DB側のトリガが最終的な強制を行い、ここでは利用者に分かりやすいエラーを先に返す。
 */
import type { Db, Tx } from './db.ts';
import { audit, withTx } from './db.ts';
import { sha256 } from './hash.ts';
import type { EditorialStatus } from './types.ts';

export interface BodySection {
  heading: string;
  blocks: ({ type: 'paragraphs'; text: string[] } | { type: 'list'; items: string[] } | { type: 'questions'; items: string[] })[];
}

export interface VersionInput {
  assetId: string;
  title: string;
  dek?: string | null;
  body: BodySection[];
  extra?: Record<string, unknown>; // consult 等の構造化項目
  evidence: { evidenceId: string; role: 'primary' | 'supports' | 'context' }[];
  createdByKind: 'human' | 'ai';
  aiRunId?: number | null;
}

/** 許される編集状態の遷移（公開・承認はDBトリガでも強制） */
const TRANSITIONS: Record<EditorialStatus, EditorialStatus[]> = {
  candidate: ['draft', 'excluded'],
  draft: ['in_review', 'excluded', 'archived'],
  in_review: ['approved', 'changes_requested', 'excluded'],
  changes_requested: ['draft', 'in_review', 'excluded'],
  approved: ['published', 'draft', 'changes_requested'],
  published: ['draft', 'needs_recheck', 'archived', 'approved'],
  needs_recheck: ['draft', 'in_review', 'archived'],
  excluded: ['candidate'],
  archived: [],
};

export function canTransition(from: EditorialStatus, to: EditorialStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function versionHash(v: Pick<VersionInput, 'title' | 'dek' | 'body' | 'extra' | 'evidence'>): string {
  return sha256({ title: v.title, dek: v.dek ?? null, body: v.body, extra: v.extra ?? {}, evidence: v.evidence });
}

export async function createVersion(tx: Tx, v: VersionInput): Promise<{ versionId: number; hash: string; versionNo: number }> {
  const hash = versionHash(v);
  const n = await tx.query<{ n: number }>('SELECT COALESCE(MAX(version_no),0)+1 AS n FROM asset_versions WHERE asset_id=$1', [v.assetId]);
  const versionNo = Number(n.rows[0]!.n);
  const r = await tx.query<{ version_id: string }>(
    `INSERT INTO asset_versions (asset_id, version_no, title, dek, body, content_hash, created_by_kind, ai_run_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING version_id`,
    [v.assetId, versionNo, v.title, v.dek ?? null, JSON.stringify({ sections: v.body, extra: v.extra ?? {} }), hash, v.createdByKind, v.aiRunId ?? null],
  );
  const versionId = Number(r.rows[0]!.version_id);
  for (const e of v.evidence) {
    await tx.query(
      `INSERT INTO asset_version_evidence (version_id, evidence_id, record_version_id, role)
       SELECT $1, $2, (SELECT version_id FROM record_versions WHERE evidence_id=$2 AND is_current ORDER BY version_id DESC LIMIT 1), $3`,
      [versionId, e.evidenceId, e.role],
    );
  }
  return { versionId, hash, versionNo };
}

/** 画面で見た版と、記録しようとしている版が食い違う */
export class VersionConflict extends Error {}

async function currentStatus(db: Db | Tx, assetId: string, forUpdate = false) {
  const r = await db.query<{ editorial_status: EditorialStatus; current_version_id: string | null }>(
    `SELECT editorial_status, current_version_id FROM editorial_assets WHERE asset_id=$1${forUpdate ? ' FOR UPDATE' : ''}`, [assetId]);
  if (!r.rows[0]) throw new Error(`asset ${assetId} not found`);
  return r.rows[0];
}

export async function submitForReview(db: Db, assetId: string, actor: string) {
  const cur = await currentStatus(db, assetId);
  if (!canTransition(cur.editorial_status, 'in_review')) throw new Error(`cannot submit from ${cur.editorial_status}`);
  await db.query(`UPDATE editorial_assets SET editorial_status='in_review' WHERE asset_id=$1`, [assetId]);
  await audit(db, actor, 'submit_for_review', assetId);
}

export async function recordReview(
  db: Db,
  input: {
    assetId: string; reviewerId: string; action: 'approve' | 'request_changes' | 'comment' | 'exclude';
    checklist?: Record<string, boolean>; note?: string | undefined;
    /** 審査者が見た版。指定すると、行ロックの下で現在の版と一致する場合だけ記録する */
    expectedVersionId?: string | undefined;
  },
) {
  return withTx(db, async (tx) => {
    // 行ロックで版の差し替え（createVersion の UPDATE）と直列化し、確認した版と記録する版を同じトランザクションで結び付ける
    const cur = await currentStatus(tx, input.assetId, true);
    // bigint は pg では文字列、組み込みDB（PGlite）では数値で返るため、文字列にそろえて比べる
    if (input.expectedVersionId !== undefined && String(cur.current_version_id) !== String(input.expectedVersionId)) {
      throw new VersionConflict(`asset ${input.assetId} was revised after it was opened`);
    }
    if (input.action === 'approve' && cur.editorial_status !== 'in_review') {
      throw new Error(`approve requires in_review (current: ${cur.editorial_status})`);
    }
    const v = await tx.query<{ version_id: string; content_hash: string }>(
      'SELECT version_id, content_hash FROM asset_versions WHERE version_id=$1', [cur.current_version_id]);
    const row = v.rows[0];
    if (!row) throw new Error('asset has no version');
    await tx.query(
      `INSERT INTO review_events (asset_id, version_id, content_hash, reviewer_id, action, checklist, note)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [input.assetId, row.version_id, row.content_hash, input.reviewerId, input.action, input.checklist ?? {}, input.note ?? null],
    );
    await audit(tx, input.reviewerId, `review_${input.action}`, input.assetId, { version_id: row.version_id });
  });
}

export async function publish(db: Db, assetId: string, actorId: string) {
  return withTx(db, async (tx) => {
    const cur = await currentStatus(tx, assetId);
    await tx.query(`INSERT INTO publication_events (asset_id, version_id, action, actor_id) VALUES ($1,$2,'publish',$3)`, [
      assetId, cur.current_version_id, actorId,
    ]);
    await audit(tx, actorId, 'publish', assetId, { version_id: cur.current_version_id });
  });
}

/** 重大な訂正・撤回の臨時経路：日次処理を待たず公開対象から外す */
export async function emergencyUnpublish(db: Db, assetId: string, actorId: string, reason: string) {
  return withTx(db, async (tx) => {
    await tx.query(`INSERT INTO publication_events (asset_id, action, actor_id, reason) VALUES ($1,'emergency_unpublish',$2,$3)`, [
      assetId, actorId, reason,
    ]);
    await audit(tx, actorId, 'emergency_unpublish', assetId, { reason });
  });
}
