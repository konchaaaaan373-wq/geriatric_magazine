/**
 * 論説の下書き（perspective-draft/1）を正本DBへ取り込む（ADR-0013）。
 *
 *   npm run import:perspective -- <非公開の perspective.json>
 *
 * - 受け渡しファイルはリポジトリの外（または Git 管理外の private-reference/）に置く。未監修の論説を公開リポジトリに入れない。
 * - AI の下書きは必ず「編集部」の署名（editorial_board）で取り込む。実在の執筆者の署名（named_authors）の版は、
 *   執筆者本人が作業台・CLI で人の版として作る（AI の下書きを専門家の意見として取り込まない）。
 * - asset_kind='perspective'、AI の版（created_by_kind='ai'、ai_runs）。人が編集した現行版は上書きしない。内容が同じなら版を作らない。
 * - 引用する研究（evidence）は asset_version_evidence に結ぶ（訂正・撤回の通知で論説も保留される）。
 * - 承認できるかは DB（perspective_blockers）が決める。
 */
import { readFile } from 'node:fs/promises';
import type { Db, Tx } from '../db.ts';
import { audit, withTx } from '../db.ts';
import { createVersion, versionHash, type VersionInput } from '../editorial.ts';
import { sha256 } from '../hash.ts';
import { assertPrivateInput } from './reference.ts';
import { perspectiveEvidenceIds, perspectiveProblems, perspectiveSourceKeys, type PerspectiveContent } from '../perspective/content.ts';

export const PERSPECTIVE_TAG = 'perspective-draft/1';
export const perspectiveAssetId = (id: string) => `perspective-${id}`;

export interface PerspectiveDraft { id: string; title: string; dek: string; topic_id?: string | null; content: PerspectiveContent }
export interface PerspectiveBundle {
  schema_version: 'perspective-draft/1';
  visibility: 'private_review';
  not_human_medical_approval: true;
  created_by: { kind: 'ai'; provider: string; model: string };
  perspectives: PerspectiveDraft[];
}

const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const text = (x: unknown): x is string => typeof x === 'string' && x.trim().length > 0;

export function assertPerspectiveBundle(raw: unknown): asserts raw is PerspectiveBundle {
  const fail = (m: string): never => { throw new Error(m); };
  if (!obj(raw)) fail('perspective bundle must be an object');
  const b = raw as Record<string, unknown>;
  if (b['schema_version'] !== PERSPECTIVE_TAG || b['visibility'] !== 'private_review' || b['not_human_medical_approval'] !== true) fail('Private AI perspective declaration required');
  const by = b['created_by'];
  if (!obj(by) || by['kind'] !== 'ai' || !text(by['provider']) || !text(by['model'])) fail('AI provenance required');
  if (!Array.isArray(b['perspectives']) || b['perspectives'].length === 0) fail('perspectives required');
  const seen = new Set<string>();
  const forbidden = /^(approved|approved_by|verified_by|verified_at|human_verified|human_approved|published|signed_by|signoff)$/i;
  const scan = (x: unknown): void => {
    if (Array.isArray(x)) { x.forEach(scan); return; }
    if (!obj(x)) return;
    for (const [k, v] of Object.entries(x)) { if (forbidden.test(k) && v !== null && v !== false) fail(`perspective drafts cannot carry approval: ${k}`); scan(v); }
  };
  scan(b['perspectives']);
  for (const p of b['perspectives'] as unknown[]) {
    if (!obj(p) || typeof p['id'] !== 'string' || !/^[a-z][a-z0-9-]*$/.test(p['id']) || seen.has(p['id'])) fail(`invalid or duplicate perspective id: ${String(obj(p) ? p['id'] : p)}`);
    seen.add((p as Record<string, unknown>)['id'] as string);
    const q = p as Record<string, unknown>;
    if (!text(q['title']) || !text(q['dek'])) fail(`${String(q['id'])}: title and dek required`);
    const problems = perspectiveProblems(q['content']);
    if (problems.length) fail(`${String(q['id'])}: ${problems.join('; ')}`);
    const c = q['content'] as PerspectiveContent;
    if (c.byline.kind !== 'editorial_board') fail(`${String(q['id'])}: AI drafts must be signed by the editorial board; named authors create their own human version`);
  }
}

async function ensureAiRun(tx: Tx, b: PerspectiveBundle, hash: string): Promise<number> {
  const note = `${PERSPECTIVE_TAG} import (editorial drafts; not human medical approval, not an expert opinion)`;
  const found = await tx.query<{ ai_run_id: string }>(`SELECT ai_run_id FROM ai_runs WHERE input_hash=$1 AND note=$2`, [hash, note]);
  if (found.rows[0]) return Number(found.rows[0].ai_run_id);
  const r = await tx.query<{ ai_run_id: string }>(
    `INSERT INTO ai_runs (provider, model, purpose, input_hash, input_source_kinds, status, note)
     VALUES ($1, $2, 'draft_article', $3, $4, 'manual_session', $5) RETURNING ai_run_id`,
    [b.created_by.provider, b.created_by.model, hash, ['metadata', 'abstract'], note]);
  return Number(r.rows[0]!.ai_run_id);
}

export interface PerspectiveImportResult { perspectives: number; versions: number; skippedHuman: string[]; missingEvidence: string[] }

export async function importPerspectiveBundle(db: Db, raw: unknown, actor = 'pipeline'): Promise<PerspectiveImportResult> {
  assertPerspectiveBundle(raw);
  const b = raw;
  return withTx(db, async (tx) => {
    const aiRunId = await ensureAiRun(tx, b, sha256(b));
    let versions = 0;
    const skippedHuman: string[] = [];
    const missingEvidence: string[] = [];
    for (const p of b.perspectives) {
      const assetId = perspectiveAssetId(p.id);
      const ids = perspectiveEvidenceIds(p.content);
      const known = new Set((await tx.query<{ evidence_id: string }>(`SELECT evidence_id FROM records WHERE evidence_id = ANY($1)`, [ids])).rows.map((r) => r.evidence_id));
      for (const id of ids) if (!known.has(id)) missingEvidence.push(`${p.id}:${id}`);
      const v: VersionInput = {
        assetId, title: p.title, dek: p.dek, body: [],
        extra: { origin: PERSPECTIVE_TAG, perspective: p.content, source_keys: perspectiveSourceKeys(p.content) },
        evidence: ids.filter((id) => known.has(id)).map((evidenceId) => ({ evidenceId, role: p.content.subject.evidence_ids.includes(evidenceId) ? 'primary' as const : 'supports' as const })),
        createdByKind: 'ai', aiRunId,
      };
      const cur = await tx.query<{ asset_kind: string; created_by_kind: string | null; content_hash: string | null }>(
        `SELECT a.asset_kind, v.created_by_kind, v.content_hash FROM editorial_assets a LEFT JOIN asset_versions v ON v.version_id=a.current_version_id WHERE a.asset_id=$1`, [assetId]);
      if (cur.rowCount === 0) {
        await tx.query(`INSERT INTO editorial_assets (asset_id, asset_kind, audience, slug, topic_id) VALUES ($1,'perspective','professional',$2,$3)`,
          [assetId, p.id, p.topic_id ?? null]);
      } else if (cur.rows[0]!.asset_kind !== 'perspective') {
        throw new Error(`${assetId} exists and is not a perspective`);
      } else if (cur.rows[0]!.created_by_kind === 'human') {
        skippedHuman.push(assetId);
        continue;
      } else if (cur.rows[0]!.content_hash === versionHash(v)) {
        continue;
      }
      await createVersion(tx, v);
      versions++;
    }
    await audit(tx, actor, 'perspective_import', null, { perspectives: b.perspectives.length, versions, skipped_human: skippedHuman, missing_evidence: missingEvidence });
    return { perspectives: b.perspectives.length, versions, skippedHuman, missingEvidence };
  });
}

export async function importPerspectiveFile(db: Db, path: string, actor = 'cli'): Promise<PerspectiveImportResult> {
  assertPrivateInput(path);
  return importPerspectiveBundle(db, JSON.parse(await readFile(path, 'utf8')), actor);
}

/** 執筆者の署名（人の操作）。DB が執筆者であること・公開表示の同意・現行版であることを確かめる */
export async function signPerspective(db: Db, assetId: string, reviewerId: string, statement: string): Promise<void> {
  await withTx(db, async (tx) => {
    const r = await tx.query<{ current_version_id: string | null }>(`SELECT current_version_id FROM editorial_assets WHERE asset_id=$1 AND asset_kind='perspective'`, [assetId]);
    const versionId = r.rows[0]?.current_version_id;
    if (!versionId) throw new Error(`perspective ${assetId} not found`);
    await tx.query(`INSERT INTO perspective_signoffs (asset_id, version_id, reviewer_id, content_hash, statement) VALUES ($1,$2,$3,'(set by db)',$4)`,
      [assetId, versionId, reviewerId, statement]);
    await audit(tx, reviewerId, 'perspective_signoff', assetId, { version_id: Number(versionId) });
  });
}
