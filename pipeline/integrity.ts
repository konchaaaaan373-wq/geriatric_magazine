import type { Db } from './db.ts';
import { audit } from './db.ts';

export type IntegrityKind = 'correction' | 'retraction' | 'expression_of_concern' | 'guideline_replaced' | 'source_version_change';

/** 検知は候補として記録する。確認前に「正式撤回」と断定しない。 */
export async function recordIntegrityCandidate(db: Db, evidenceId: string, kind: IntegrityKind, detectedVia: string, detail?: string) {
  const r = await db.query<{ integrity_id: string }>(
    `INSERT INTO integrity_events (evidence_id, kind, detected_via, detail) VALUES ($1,$2,$3,$4) RETURNING integrity_id`,
    [evidenceId, kind, detectedVia, detail ?? null],
  );
  return Number(r.rows[0]!.integrity_id);
}

/** 人が確認すると、依存する全ての編集資産が保留・要再確認になる（DBトリガ）。影響先を返す。 */
export async function confirmIntegrity(db: Db, integrityId: number, reviewerId: string): Promise<string[]> {
  const ev = await db.query<{ evidence_id: string }>(
    `UPDATE integrity_events SET status='confirmed', confirmed_by=$2, confirmed_at=now() WHERE integrity_id=$1 RETURNING evidence_id`,
    [integrityId, reviewerId],
  );
  const evidenceId = ev.rows[0]?.evidence_id;
  if (!evidenceId) throw new Error(`integrity event ${integrityId} not found`);
  await audit(db, reviewerId, 'confirm_integrity', String(integrityId), { evidence_id: evidenceId });
  return impactedAssets(db, evidenceId);
}

export async function impactedAssets(db: Db, evidenceId: string): Promise<string[]> {
  const r = await db.query<{ asset_id: string }>(
    `SELECT DISTINCT a.asset_id FROM editorial_assets a
       LEFT JOIN asset_versions v ON v.asset_id = a.asset_id
       LEFT JOIN asset_version_evidence e ON e.version_id = v.version_id
      WHERE a.primary_evidence_id = $1 OR e.evidence_id = $1 ORDER BY 1`,
    [evidenceId],
  );
  return r.rows.map((x) => x.asset_id);
}
