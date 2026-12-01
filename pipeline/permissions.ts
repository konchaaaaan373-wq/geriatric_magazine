/**
 * 情報源の利用条件の記録（source_permissions）。人の判断（利用条件の役割、ADR-0014）として記録し、監査記録を残す。
 * 例：PubMed の抄録を取得・内部保存・AI 下書きに使い、公開はしない（2026-12-01 本人の決定、ADR-0015）。
 * DB のトリガが approved_by に rights_reviewer の役割を要求する。
 */
import type { Db } from './db.ts';
import { audit, withTx } from './db.ts';

export const PERMISSION_VALUES = ['unknown', 'denied', 'conditional', 'allowed'] as const;
export type PermissionValue = (typeof PERMISSION_VALUES)[number];
export const DATA_KINDS = ['identifier', 'metadata', 'abstract', 'fulltext', 'figure'] as const;
const KEYS = ['acquire', 'store', 'ai_process', 'publish'] as const;
type Key = (typeof KEYS)[number];

export interface PermissionInput {
  sourceId: string;
  dataKind: string;
  reviewerId: string;
  values: Partial<Record<Key, string>>;
  evidenceUrl?: string | null;
  note: string;
}

/** key=value の並び（acquire=conditional など）を読む。未知のキー・値は拒否する */
export function parsePermissionArgs(args: string[]): { values: Partial<Record<Key, string>>; evidenceUrl: string | null } {
  const values: Partial<Record<Key, string>> = {};
  let evidenceUrl: string | null = null;
  for (const a of args) {
    const m = a.match(/^([a-z_]+)=(.+)$/);
    if (!m) throw new Error(`key=value の形で指定してください：${a}`);
    const [, k, v] = m as unknown as [string, string, string];
    if (k === 'evidence_url') { evidenceUrl = v; continue; }
    if (!(KEYS as readonly string[]).includes(k)) throw new Error(`不明な項目：${k}（使える項目：${KEYS.join(', ')}, evidence_url）`);
    if (!(PERMISSION_VALUES as readonly string[]).includes(v)) throw new Error(`不明な値：${k}=${v}（${PERMISSION_VALUES.join(' / ')}）`);
    values[k as Key] = v;
  }
  return { values, evidenceUrl };
}

export async function recordSourcePermission(db: Db, i: PermissionInput): Promise<Record<string, unknown>> {
  if (!(DATA_KINDS as readonly string[]).includes(i.dataKind)) throw new Error(`不明なデータの種類：${i.dataKind}（${DATA_KINDS.join(' / ')}）`);
  if (!Object.keys(i.values).length) throw new Error('acquire / store / ai_process / publish のどれかを指定してください');
  if (!i.note.trim()) throw new Error('判断の理由（note）を書いてください');
  if (i.evidenceUrl && !/^https:\/\//.test(i.evidenceUrl)) throw new Error('evidence_url は https の URL にしてください');
  return withTx(db, async (tx) => {
    const src = await tx.query(`SELECT 1 FROM sources WHERE source_id=$1`, [i.sourceId]);
    if (!src.rowCount) throw new Error(`情報源 ${i.sourceId} は登録されていません`);
    const before = (await tx.query(`SELECT acquire, store, ai_process, publish, evidence_url FROM source_permissions WHERE source_id=$1 AND data_kind=$2`, [i.sourceId, i.dataKind])).rows[0] ?? null;
    const v = (k: Key) => i.values[k] ?? before?.[k] ?? 'unknown';
    const r = await tx.query(
      `INSERT INTO source_permissions (source_id, data_kind, acquire, store, ai_process, publish, evidence_url, approved_by, approved_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now())
       ON CONFLICT (source_id, data_kind) DO UPDATE SET acquire=EXCLUDED.acquire, store=EXCLUDED.store, ai_process=EXCLUDED.ai_process,
         publish=EXCLUDED.publish, evidence_url=EXCLUDED.evidence_url, approved_by=EXCLUDED.approved_by, approved_at=EXCLUDED.approved_at
       RETURNING source_id, data_kind, acquire, store, ai_process, publish, evidence_url, approved_by, approved_at`,
      [i.sourceId, i.dataKind, v('acquire'), v('store'), v('ai_process'), v('publish'), i.evidenceUrl ?? before?.evidence_url ?? null, i.reviewerId]);
    await audit(tx, i.reviewerId, 'record_source_permission', `${i.sourceId}/${i.dataKind}`, { before, after: r.rows[0], note: i.note });
    return r.rows[0] as Record<string, unknown>;
  });
}
