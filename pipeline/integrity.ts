/**
 * 訂正・撤回・懸念表明・書誌の変更の通知と、その人による裁定。
 *
 *   candidate（候補）─ confirm ─▶ confirmed（通知は本物でこの研究に当たる）
 *        │                          │
 *        ├──── dismiss ─────────────┴──▶ dismissed（この研究には当たらない・誤検知）
 *        └──── resolve ─────────────────▶ resolved（内容を確認し、照合・要約へ反映した）
 *   dismissed / resolved ─ reopen ─▶ candidate（裁定のやり直し。依存資産は再び保留）
 *
 * - 確認・裁定は有効な人のレビュアーだけ。裁定には理由が必要（移行 20261130000100 の CHECK とトリガ）
 * - 訂正・撤回・懸念表明は候補の段階で依存資産を保留し、裁定しても自動では再公開しない
 *   （保留より後の人の再承認が必要。review submit → approve → publish）
 * - 撤回は resolved でも撤回のまま（retracted_evidence）。公開版に入らない
 */
import type { Db, Tx } from './db.ts';
import { audit, withTx } from './db.ts';

export type IntegrityKind = 'correction' | 'retraction' | 'expression_of_concern' | 'guideline_replaced' | 'source_version_change';
export type IntegrityStatus = 'candidate' | 'confirmed' | 'dismissed' | 'resolved';

/** 公開を止める種類（0003 の公開ゲートと同じ） */
export const BLOCKING_KINDS: readonly IntegrityKind[] = ['correction', 'retraction', 'expression_of_concern'];

export class IntegrityError extends Error {}

/** 検知は候補として記録する。確認前に「正式撤回」と断定しない。 */
export async function recordIntegrityCandidate(db: Db, evidenceId: string, kind: IntegrityKind, detectedVia: string, detail?: string) {
  const r = await db.query<{ integrity_id: string }>(
    `INSERT INTO integrity_events (evidence_id, kind, detected_via, detail) VALUES ($1,$2,$3,$4) RETURNING integrity_id`,
    [evidenceId, kind, detectedVia, detail ?? null],
  );
  return Number(r.rows[0]!.integrity_id);
}

interface EventRow {
  integrity_id: string;
  evidence_id: string;
  kind: IntegrityKind;
  status: IntegrityStatus;
  detected_at: Date;
}

async function lockEvent(tx: Tx, integrityId: number): Promise<EventRow> {
  if (!Number.isInteger(integrityId)) throw new IntegrityError(`通知の番号が不正：${integrityId}`);
  const r = await tx.query<EventRow>(
    `SELECT integrity_id, evidence_id, kind, status, detected_at FROM integrity_events WHERE integrity_id=$1 FOR UPDATE`, [integrityId]);
  if (!r.rows[0]) throw new IntegrityError(`通知 #${integrityId} がない`);
  return r.rows[0];
}

function requireStatus(ev: EventRow, allowed: IntegrityStatus[], action: string) {
  if (!allowed.includes(ev.status)) {
    throw new IntegrityError(`通知 #${ev.integrity_id} は ${ev.status} のため${action}できない（${allowed.join(' / ')} のときだけ）`);
  }
}

function requireReason(reason: string | undefined): string {
  if (!reason?.trim()) throw new IntegrityError('裁定の理由が必要（何を確認して、なぜそう判断したか）');
  return reason.trim();
}

/** 人が通知を本物と確認する。依存する編集資産は保留・要再確認のまま（DBトリガ）。影響先を返す。 */
export async function confirmIntegrity(db: Db, integrityId: number, reviewerId: string): Promise<string[]> {
  return withTx(db, async (tx) => {
    const ev = await lockEvent(tx, integrityId);
    requireStatus(ev, ['candidate'], '確認');
    await tx.query(`UPDATE integrity_events SET status='confirmed', confirmed_by=$2, confirmed_at=now() WHERE integrity_id=$1`, [integrityId, reviewerId]);
    await audit(tx, reviewerId, 'confirm_integrity', String(integrityId), { evidence_id: ev.evidence_id });
    return impactedAssets(tx, ev.evidence_id);
  });
}

/** 通知がこの研究に当たらない（誤検知・旧版との関係など）と裁定する。 */
export async function dismissIntegrity(db: Db, integrityId: number, reviewerId: string, reason: string): Promise<string[]> {
  const note = requireReason(reason);
  return withTx(db, async (tx) => {
    const ev = await lockEvent(tx, integrityId);
    requireStatus(ev, ['candidate', 'confirmed'], '却下');
    await tx.query(
      `UPDATE integrity_events SET status='dismissed', adjudicated_by=$2, adjudicated_at=now(), adjudication_note=$3 WHERE integrity_id=$1`,
      [integrityId, reviewerId, note]);
    await audit(tx, reviewerId, 'dismiss_integrity', String(integrityId), { evidence_id: ev.evidence_id, from: ev.status, reason: note });
    return impactedAssets(tx, ev.evidence_id);
  });
}

export interface StaleVerification {
  target: string;
  verified_by: string;
  verified_at: string;
}

/** 通知を記録した時点より前に照合された項目・結果（通知の内容で変わっていないか確かめる必要がある） */
export async function verificationsBefore(db: Db | Tx, evidenceId: string, at: Date): Promise<StaleVerification[]> {
  const r = await db.query<{ target: string; verified_by: string; verified_at: Date }>(
    `SELECT evidence_id || ':' || field_key AS target, verified_by, verified_at FROM study_fields
      WHERE evidence_id=$1 AND verified_at < $2
     UNION ALL
     SELECT 'outcome:' || outcome_id, verified_by, verified_at FROM outcomes
      WHERE evidence_id=$1 AND verified_at < $2
     ORDER BY 1`, [evidenceId, at]);
  return r.rows.map((x) => ({ target: x.target, verified_by: x.verified_by, verified_at: x.verified_at.toISOString() }));
}

/**
 * 通知の内容を確認し、照合・要約への影響を反映したと裁定する。
 * 訂正・撤回・懸念表明で、通知より前に照合した値が残っている場合は止める。
 * 照合し直す（verify field / outcome）か、変更がないことを確かめたうえで keepVerifications を指定する。
 */
export async function resolveIntegrity(
  db: Db, integrityId: number, reviewerId: string, reason: string, opts: { keepVerifications?: boolean } = {},
): Promise<{ impacted: string[]; keptVerifications: number }> {
  const note = requireReason(reason);
  return withTx(db, async (tx) => {
    const ev = await lockEvent(tx, integrityId);
    requireStatus(ev, ['candidate', 'confirmed'], '解決');
    const stale = BLOCKING_KINDS.includes(ev.kind) ? await verificationsBefore(tx, ev.evidence_id, ev.detected_at) : [];
    if (stale.length && !opts.keepVerifications) {
      throw new IntegrityError(
        `通知より前に照合された値が ${stale.length} 件ある：${stale.map((s) => s.target).join(', ')}\n` +
        '通知の内容で変わっていないか原文で確かめ、照合し直す（verify field / outcome）か、変更がないことを確かめたうえで --keep-verifications を付ける');
    }
    await tx.query(
      `UPDATE integrity_events SET status='resolved',
         confirmed_by = COALESCE(confirmed_by, $2), confirmed_at = COALESCE(confirmed_at, now()),
         adjudicated_by=$2, adjudicated_at=now(), adjudication_note=$3
       WHERE integrity_id=$1`, [integrityId, reviewerId, note]);
    await audit(tx, reviewerId, 'resolve_integrity', String(integrityId), {
      evidence_id: ev.evidence_id, from: ev.status, reason: note, kept_verifications: stale.map((s) => s.target),
    });
    return { impacted: await impactedAssets(tx, ev.evidence_id), keptVerifications: stale.length };
  });
}

/** 裁定をやり直す。候補に戻り、訂正・撤回・懸念表明なら依存資産は再び保留される（DBトリガ）。 */
export async function reopenIntegrity(db: Db, integrityId: number, reviewerId: string, reason: string): Promise<string[]> {
  const note = requireReason(reason);
  return withTx(db, async (tx) => {
    const ev = await lockEvent(tx, integrityId);
    requireStatus(ev, ['dismissed', 'resolved'], '再開');
    const rev = await tx.query<{ roles: string[] }>(`SELECT roles FROM reviewers WHERE reviewer_id=$1 AND active`, [reviewerId]);
    if (!rev.rowCount) throw new IntegrityError(`${reviewerId} は有効なレビュアーとして登録されていない`);
    if (!rev.rows[0]!.roles.includes('adjudicator')) throw new IntegrityError(`裁定のやり直しには「訂正・撤回の裁定」の役割が必要（${reviewerId}）`);
    // やり直した人を行に残す。DB のトリガが adjudicator の役割を確かめる（20261201000300）
    await tx.query(
      `UPDATE integrity_events SET status='candidate', confirmed_by=NULL, confirmed_at=NULL,
         adjudicated_by=NULL, adjudicated_at=NULL, adjudication_note=NULL, reopened_by=$2, reopened_at=now() WHERE integrity_id=$1`, [integrityId, reviewerId]);
    await audit(tx, reviewerId, 'reopen_integrity', String(integrityId), { evidence_id: ev.evidence_id, from: ev.status, reason: note });
    return impactedAssets(tx, ev.evidence_id);
  });
}

export async function impactedAssets(db: Db | Tx, evidenceId: string): Promise<string[]> {
  const r = await db.query<{ asset_id: string }>(
    `SELECT DISTINCT a.asset_id FROM editorial_assets a
       LEFT JOIN asset_versions v ON v.asset_id = a.asset_id
       LEFT JOIN asset_version_evidence e ON e.version_id = v.version_id
      WHERE a.primary_evidence_id = $1 OR e.evidence_id = $1 ORDER BY 1`,
    [evidenceId],
  );
  return r.rows.map((x) => x.asset_id);
}

// ------------------------------------------------------------------
// 一覧と詳細（裁定の作業用）
// ------------------------------------------------------------------
export interface IntegrityItem {
  integrity_id: number;
  evidence_id: string;
  title_original: string;
  kind: IntegrityKind;
  status: IntegrityStatus;
  blocking: boolean;
  detected_via: string;
  detected_at: string;
  detail: string | null;
  notice_key: string | null;
  confirmed_by: string | null;
  adjudicated_by: string | null;
  adjudicated_at: string | null;
  adjudication_note: string | null;
  assets: { asset_id: string; editorial_status: string; hold_reason: string | null }[];
}

const isoOf = (d: unknown) => (d instanceof Date ? d.toISOString() : d == null ? null : String(d));

/** 既定は未裁定（candidate / confirmed）だけ。all で裁定済みも含める。 */
export async function listIntegrity(db: Db, opts: { all?: boolean; integrityId?: number } = {}): Promise<IntegrityItem[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (!opts.all && opts.integrityId === undefined) where.push(`i.status IN ('candidate','confirmed')`);
  if (opts.integrityId !== undefined) { params.push(opts.integrityId); where.push(`i.integrity_id = $${params.length}`); }
  const r = await db.query(`
    SELECT i.*, r.title_original FROM integrity_events i JOIN records r ON r.evidence_id = i.evidence_id
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY (i.kind IN ('correction','retraction','expression_of_concern')) DESC, i.integrity_id`, params);
  const out: IntegrityItem[] = [];
  for (const i of r.rows) {
    const assets = await db.query(
      `SELECT asset_id, editorial_status, hold_reason FROM editorial_assets WHERE asset_id = ANY($1) ORDER BY asset_id`,
      [await impactedAssets(db, i.evidence_id)]);
    out.push({
      integrity_id: Number(i.integrity_id), evidence_id: i.evidence_id, title_original: i.title_original, kind: i.kind, status: i.status,
      blocking: BLOCKING_KINDS.includes(i.kind), detected_via: i.detected_via, detected_at: isoOf(i.detected_at)!, detail: i.detail,
      notice_key: i.notice_key, confirmed_by: i.confirmed_by, adjudicated_by: i.adjudicated_by, adjudicated_at: isoOf(i.adjudicated_at),
      adjudication_note: i.adjudication_note, assets: assets.rows,
    });
  }
  return out;
}

const STATUS_LABEL: Record<IntegrityStatus, string> = {
  candidate: '候補（未裁定）', confirmed: '確認済み（未解決）', dismissed: '却下（該当しない）', resolved: '解決（反映済み）',
};

export function formatIntegrity(items: IntegrityItem[]): string {
  if (!items.length) return '該当する通知はない';
  const L: string[] = [];
  for (const i of items) {
    L.push(`#${i.integrity_id}  ${i.kind}  ${STATUS_LABEL[i.status]}${i.blocking ? '  ※公開を止める種類' : ''}`);
    L.push(`    研究：${i.evidence_id}  ${i.title_original}`);
    L.push(`    検出：${i.detected_via}、${i.detected_at.slice(0, 10)}${i.detail ? `  ${i.detail}` : ''}`);
    if (i.confirmed_by) L.push(`    確認：${i.confirmed_by}`);
    if (i.adjudicated_by) L.push(`    裁定：${i.adjudicated_by}、${i.adjudicated_at?.slice(0, 10)}  理由：${i.adjudication_note}`);
    for (const a of i.assets) L.push(`    影響：${a.asset_id}  ${a.editorial_status}${a.hold_reason ? `（保留：${a.hold_reason}）` : ''}`);
    L.push('');
  }
  return L.join('\n').trimEnd();
}
