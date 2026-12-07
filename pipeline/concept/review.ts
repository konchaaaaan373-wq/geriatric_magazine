/**
 * 監修作業台の「基本概念」：読み出しと操作（ADR-0012）。
 * - 項目ごとの原典照合（照合済み／原典と不一致／原典を確認できない／取り消し）は concept_item_checks に追記する
 * - 段落・基準の編集は人の新しい版を作る（承認は失効）。内容が変わらない項目の照合は、同じ人の照合を新しい版へ引き継ぐ
 * - 原典の利用判断は reference_sources に人が記録する
 * - 提出・承認・差し戻しは既存の editorial（review_events）を使う。承認の可否は DB の concept_blockers が強制する
 */
import type { Db, Tx } from '../db.ts';
import { audit, withTx } from '../db.ts';
import { createVersion, recordReview, submitForReview, VersionConflict } from '../editorial.ts';
import { sha256 } from '../hash.ts';
import { sqlDateOnly } from '../dates.ts';
import type { ReferenceCriterion } from '../reference/types.ts';
import { ROLE_LABEL, SEX_LABEL, conceptItems, conceptSourceKeys, diffConcept, itemSourceKeys, type ConceptContent, type ConceptItemRef } from './content.ts';
import type { IssueRow } from '../review/model.ts';
import { REFERENCE_CLUSTERS, pageTypeLabel, criteriaSet, findPage, pagePath } from '../reference/catalog.ts';

export class ConceptConflict extends Error {}

export const CONCEPT_CHECKLIST = [
  ['items_checked', 'すべての項目を、原典の示した位置（表・本文）と照合した'],
  ['editions_checked', '基準の版・対象集団・性別・測定法・補正・単位を原典どおりに区別した'],
  ['rights_checked', '引用する原典の利用条件を確認し、転載ではなく独自の要約とリンクにした'],
  ['wording_checked', '診断・治療の指示や個人の判定に読める表現にしていない'],
] as const;

export interface ConceptSourceRow {
  source_key: string; title: string; url: string; doi: string | null; pmid: string | null; evidence_id: string | null;
  kind: string; edition: string; scope: string; checked_on: string;
  rights_proposal: string; rights_basis_url: string; rights_note: string;
  rights_decision: 'pending' | 'approved_for_summary' | 'rejected'; rights_decided_by: string | null; rights_decided_at: string | null; rights_decision_note: string | null;
}
export interface ItemCheck { check_id: number; action: string; reviewer_id: string; locator: string | null; note: string | null; created_at: string; current: boolean; carried: boolean }
export interface ConceptItemView extends ConceptItemRef { check: ItemCheck | null; verified: boolean; sources: string[] }
export interface ConceptDetail {
  header: {
    asset_id: string; slug: string; editorial_status: string; hold_reason: string | null; version_id: number; version_no: number;
    content_hash: string; created_by_kind: string; title: string; dek: string | null;
    /** 公開中の版（live_assets）。公開していない・保留で外れているときは null */
    live_version_no: number | null;
  };
  concept: ConceptContent;
  items: ConceptItemView[];
  sources: ConceptSourceRow[];
  blockers: { kind: string; ref: string; detail: string }[];
  issues: IssueRow[];
  reviews: { review_id: number; version_no: number; reviewer_id: string; action: string; note: string | null; created_at: string; current: boolean }[];
  versions: { version_no: number; created_by_kind: string; created_at: string; content_hash: string; diff: { added: string[]; removed: string[]; changed: string[] } }[];
  /** 直前の版から変わった項目の、前の版の内容 */
  previous: Map<string, ConceptItemRef>;
}
export interface ConceptQueueRow {
  asset_id: string; slug: string; title: string; editorial_status: string; version_no: number; created_by_kind: string;
  items: number; verified: number; rights_pending: number; blockers: number; blocking_issues: number;
  /** 目録（ADR-0013）の位置。目録にないページは null（一覧の最後に出す） */
  catalog: { cluster: string; cluster_name: string; page_type: string; priority: number; path: string; criteria_set: string | null; order: number } | null;
  criteria_coverage: 'complete' | 'partial' | null;
  /** 公開中の版（live_assets）。null は公開していない */
  live_version_no: number | null;
}

/** 目録の順（クラスタの順 → 優先度 → 目録内の順）。監修は優先度1から進める */
export function catalogInfo(slug: string): ConceptQueueRow['catalog'] {
  const ref = findPage(slug);
  if (!ref) return null;
  const ci = REFERENCE_CLUSTERS.indexOf(ref.cluster);
  const pi = ref.cluster.pages.indexOf(ref.page);
  const set = ref.page.criteria_set ? criteriaSet(ref.cluster, ref.page.criteria_set) : undefined;
  return { cluster: ref.cluster.id, cluster_name: ref.cluster.name, page_type: pageTypeLabel(ref.page), priority: ref.page.priority, path: pagePath(ref), criteria_set: set?.label ?? null, order: ci * 1000 + pi };
}

const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : d == null ? null : String(d));
const contentOf = (body: unknown): ConceptContent => {
  const c = (body as { extra?: { concept?: ConceptContent } }).extra?.concept;
  if (!c) throw new Error('version has no concept content');
  return c;
};

export async function conceptQueue(db: Db): Promise<ConceptQueueRow[]> {
  const r = await db.query(`
    SELECT a.asset_id, a.slug, v.title, a.editorial_status, v.version_no, v.created_by_kind, v.body #>> '{extra,concept,criteria_coverage}' AS criteria_coverage,
      (SELECT count(*) FROM concept_items(v.body))::int AS items,
      (SELECT count(*) FROM concept_items(v.body) c WHERE NOT EXISTS (SELECT 1 FROM concept_blockers(a.asset_id, v.version_id) b WHERE b.kind='item_unverified' AND b.ref=c.item_id))::int AS verified,
      (SELECT count(*) FROM concept_blockers(a.asset_id, v.version_id) b WHERE b.kind LIKE 'rights_%')::int AS rights_pending,
      (SELECT count(*) FROM concept_blockers(a.asset_id, v.version_id))::int AS blockers,
      (SELECT count(*) FROM review_issues x WHERE x.asset_id=a.asset_id AND x.status='open' AND x.severity='blocking')::int AS blocking_issues,
      (SELECT lv.version_no FROM live_assets l JOIN asset_versions lv ON lv.version_id=l.version_id WHERE l.asset_id=a.asset_id) AS live_version_no
    FROM editorial_assets a JOIN asset_versions v ON v.version_id=a.current_version_id
    WHERE a.asset_kind='concept' AND a.editorial_status NOT IN ('archived','excluded')
    ORDER BY a.asset_id`);
  const rows = r.rows.map((x) => ({
    ...x, version_no: Number(x.version_no), catalog: catalogInfo(x.slug), criteria_coverage: x.criteria_coverage ?? null,
    live_version_no: x.live_version_no == null ? null : Number(x.live_version_no),
  })) as ConceptQueueRow[];
  const rank = (x: ConceptQueueRow) => (x.catalog ? [Math.floor(x.catalog.order / 1000), x.catalog.priority, x.catalog.order] : [1e9, 9, 0]);
  return rows.sort((a, b) => {
    const ra = rank(a), rb = rank(b);
    return ra[0]! - rb[0]! || ra[1]! - rb[1]! || ra[2]! - rb[2]! || a.asset_id.localeCompare(b.asset_id);
  });
}

export async function conceptDetail(db: Db, assetId: string): Promise<ConceptDetail | null> {
  const a = (await db.query(
    `SELECT a.asset_id, a.asset_kind, a.slug, a.editorial_status, a.hold_reason, v.version_id, v.version_no, v.content_hash, v.created_by_kind, v.title, v.dek, v.body,
       (SELECT lv.version_no FROM live_assets l JOIN asset_versions lv ON lv.version_id=l.version_id WHERE l.asset_id=a.asset_id) AS live_version_no
       FROM editorial_assets a JOIN asset_versions v ON v.version_id=a.current_version_id WHERE a.asset_id=$1`, [assetId])).rows[0];
  if (!a || a.asset_kind !== 'concept') return null;
  const concept = contentOf(a.body);
  const versionId = Number(a.version_id);
  const blockers = (await db.query<{ kind: string; ref: string; detail: string }>(`SELECT * FROM concept_blockers($1,$2) ORDER BY kind, ref`, [assetId, versionId])).rows;
  const unverified = new Set(blockers.filter((b) => b.kind === 'item_unverified').map((b) => b.ref));
  const checks = (await db.query(
    `SELECT DISTINCT ON (k.item_id) k.*, k.item_hash = concept_item_hash(c.item) AS current
       FROM concept_item_checks k JOIN concept_items((SELECT body FROM asset_versions WHERE version_id=$1)) c ON c.item_id=k.item_id
      WHERE k.version_id=$1 ORDER BY k.item_id, k.check_id DESC`, [versionId])).rows;
  const byItem = new Map(checks.map((k) => [k.item_id as string, {
    check_id: Number(k.check_id), action: k.action, reviewer_id: k.reviewer_id, locator: k.locator, note: k.note, created_at: iso(k.created_at)!, current: k.current === true, carried: k.carried_from != null,
  } satisfies ItemCheck]));
  const items: ConceptItemView[] = conceptItems(concept).map((i) => ({ ...i, check: byItem.get(i.id) ?? null, verified: !unverified.has(i.id), sources: itemSourceKeys(i.item) }));
  const keys = conceptSourceKeys(concept);
  const sources = (await db.query(`SELECT * FROM reference_sources WHERE source_key = ANY($1) ORDER BY source_key`, [keys])).rows.map((s) => ({
    ...s, checked_on: sqlDateOnly(s.checked_on)!, rights_decided_at: iso(s.rights_decided_at),
  })) as ConceptSourceRow[];
  sources.sort((x, y) => keys.indexOf(x.source_key) - keys.indexOf(y.source_key));
  const issues = (await db.query(`SELECT * FROM review_issues WHERE asset_id=$1 ORDER BY status='open' DESC, severity, issue_id`, [assetId])).rows.map((r) => ({
    ...r, issue_id: Number(r.issue_id), outcome_id: r.outcome_id == null ? null : Number(r.outcome_id), created_at: iso(r.created_at)!, resolved_at: iso(r.resolved_at),
  })) as IssueRow[];
  const reviews = (await db.query(
    `SELECT r.review_id, v.version_no, r.reviewer_id, r.action, r.note, r.created_at, r.version_id=$2 AS current
       FROM review_events r JOIN asset_versions v ON v.version_id=r.version_id WHERE r.asset_id=$1 ORDER BY r.review_id DESC`, [assetId, versionId])).rows
    .map((r) => ({ ...r, review_id: Number(r.review_id), version_no: Number(r.version_no), created_at: iso(r.created_at)! }));
  const vrows = (await db.query(`SELECT version_no, created_by_kind, created_at, content_hash, body FROM asset_versions WHERE asset_id=$1 ORDER BY version_no`, [assetId])).rows;
  const versions: ConceptDetail['versions'] = [];
  const previous = new Map<string, ConceptItemRef>();
  let prev: ConceptContent | null = null;
  for (const v of vrows) {
    const c = contentOf(v.body);
    const diff = diffConcept(prev, c, sha256);
    versions.push({ version_no: Number(v.version_no), created_by_kind: v.created_by_kind, created_at: iso(v.created_at)!, content_hash: v.content_hash, diff });
    if (Number(v.version_no) === Number(a.version_no) && prev) {
      for (const i of conceptItems(prev)) if (diff.changed.includes(i.id) || diff.removed.includes(i.id)) previous.set(i.id, i);
    }
    prev = c;
  }
  versions.reverse();
  return {
    header: {
      asset_id: a.asset_id, slug: a.slug, editorial_status: a.editorial_status, hold_reason: a.hold_reason, version_id: versionId,
      version_no: Number(a.version_no), content_hash: a.content_hash, created_by_kind: a.created_by_kind, title: a.title, dek: a.dek,
      live_version_no: a.live_version_no == null ? null : Number(a.live_version_no),
    },
    concept, items, sources, blockers, issues, reviews, versions, previous,
  };
}

// ------------------------------------------------------------------
// 操作
// ------------------------------------------------------------------
async function lockCurrent(tx: Tx, assetId: string, expectedVersionNo: number) {
  const a = (await tx.query(
    `SELECT a.asset_kind, v.version_id, v.version_no, v.title, v.dek, v.body FROM editorial_assets a JOIN asset_versions v ON v.version_id=a.current_version_id
      WHERE a.asset_id=$1 FOR UPDATE OF a`, [assetId])).rows[0];
  if (!a || a.asset_kind !== 'concept') throw new Error(`concept ${assetId} not found`);
  if (Number(a.version_no) !== expectedVersionNo) throw new ConceptConflict(`基本概念は画面を開いた後に更新されています（現在 第${a.version_no}版）。開き直してください。`);
  return { versionId: Number(a.version_id), versionNo: Number(a.version_no), title: a.title as string, dek: a.dek as string | null, body: a.body as { sections: []; extra: Record<string, unknown> } };
}

/** 項目の照合を記録する。verify には原典の位置、それ以外には理由が必要（DB でも強制） */
export async function checkConceptItem(db: Db, i: {
  reviewerId: string; assetId: string; expectedVersionNo: number; itemId: string;
  action: 'verify' | 'mismatch' | 'not_accessible' | 'unverify'; locator?: string | null; note?: string | null;
}) {
  if (i.action === 'verify' && !i.locator?.trim()) throw new Error('照合には、原典の該当箇所（例：Table 2、本文 p.3）が必要です。');
  if (i.action !== 'verify' && !i.note?.trim()) throw new Error('理由（何を確かめ、何が違ったか）を入力してください。');
  return withTx(db, async (tx) => {
    const cur = await lockCurrent(tx, i.assetId, i.expectedVersionNo);
    await tx.query(
      `INSERT INTO concept_item_checks (asset_id, version_id, item_id, item_hash, action, reviewer_id, locator, note) VALUES ($1,$2,$3,'',$4,$5,$6,$7)`,
      [i.assetId, cur.versionId, i.itemId, i.action, i.reviewerId, i.locator?.trim() || null, i.note?.trim() || null]);
    if (i.action === 'mismatch' || i.action === 'not_accessible') {
      await tx.query(
        `INSERT INTO review_issues (issue_key, asset_id, field_key, severity, category, summary, detail, origin, raised_by)
         VALUES ($1,$2,$3,'blocking',$4,$5,$6,'reviewer',$7)`,
        [`concept:${i.assetId}:${i.itemId}:${i.action}:${Date.now()}`, i.assetId, i.itemId, `concept_${i.action}`,
          `${i.itemId}：${i.action === 'mismatch' ? '原典と一致しない' : '原典を確認できない'}`, i.note?.trim() ?? null, i.reviewerId]);
    }
    await audit(tx, i.reviewerId, `concept_item_${i.action}`, i.assetId, { item_id: i.itemId, version_no: cur.versionNo });
  });
}

/**
 * 複数の項目を一度に「照合済み」にする（優先②：操作数の削減）。項目ごとに原典の位置が必要で、
 * 人が項目ごとにチェックしたものだけを送る（全選択は作業台に置かない）。すべて同じ版に対して1つのトランザクションで記録し、
 * 1件でも記録できなければ（版が変わった・項目がない等）何も記録しない。
 */
export async function verifyConceptItems(db: Db, i: { reviewerId: string; assetId: string; expectedVersionNo: number; items: { itemId: string; locator: string }[] }) {
  if (i.items.length === 0) throw new Error('照合済みにする項目にチェックを入れてください。');
  const missing = i.items.filter((x) => !x.locator?.trim()).map((x) => x.itemId);
  if (missing.length) throw new Error(`照合には、原典の該当箇所が必要です（${missing.join('、')}）。`);
  if (new Set(i.items.map((x) => x.itemId)).size !== i.items.length) throw new Error('同じ項目が重複しています。');
  return withTx(db, async (tx) => {
    const cur = await lockCurrent(tx, i.assetId, i.expectedVersionNo);
    for (const x of i.items) {
      await tx.query(
        `INSERT INTO concept_item_checks (asset_id, version_id, item_id, item_hash, action, reviewer_id, locator) VALUES ($1,$2,$3,'','verify',$4,$5)`,
        [i.assetId, cur.versionId, x.itemId, i.reviewerId, x.locator.trim()]);
    }
    await audit(tx, i.reviewerId, 'concept_item_verify_batch', i.assetId, { item_ids: i.items.map((x) => x.itemId), version_no: cur.versionNo });
    return { verified: i.items.length };
  });
}

export type CriterionPatch = Partial<Pick<ReferenceCriterion, 'edition' | 'role' | 'component' | 'population' | 'age' | 'sex' | 'method' | 'normalization' | 'comparator' | 'value' | 'unit' | 'locator' | 'note'>>;

/** 人の新しい版を作り、内容が変わらない項目について同じ人の照合を引き継ぐ */
async function reviseConcept(tx: Tx, reviewerId: string, assetId: string, expectedVersionNo: number, mutate: (c: ConceptContent) => boolean | void, auditDetail: Record<string, unknown>) {
  const cur = await lockCurrent(tx, assetId, expectedVersionNo);
  const concept = structuredClone(contentOf(cur.body));
  if (mutate(concept) === false) return null;
  if (sha256(contentOf(cur.body)) === sha256(concept)) return null;
  const sourceKeys = conceptSourceKeys(concept);
  const known = new Set((await tx.query<{ source_key: string }>(`SELECT source_key FROM reference_sources WHERE source_key = ANY($1)`, [sourceKeys])).rows.map((r) => r.source_key));
  const missing = sourceKeys.filter((k) => !known.has(k));
  if (missing.length) throw new Error(`登録されていない原典があります：${missing.join(', ')}`);
  const evidence = (await tx.query<{ evidence_id: string; role: 'primary' | 'supports' | 'context' }>(
    `SELECT evidence_id, role FROM asset_version_evidence WHERE version_id=$1 ORDER BY evidence_id`, [cur.versionId])).rows;
  const v = await createVersion(tx, {
    assetId, title: cur.title, dek: cur.dek, body: [], extra: { ...cur.body.extra, concept, source_keys: sourceKeys },
    evidence: evidence.map((e) => ({ evidenceId: e.evidence_id, role: e.role })), createdByKind: 'human',
  });
  // 引き継ぎ：前の版で最新の記録が「照合済み」で、内容（と原典）が変わっていない項目だけ。DB が同一性を確かめる。
  // 照合した人が今も有効で、照合の役割（ADR-0014）を持つ場合だけ。役割を失った人の照合は引き継がず、その項目は未照合に戻る（照合し直す）
  const carried = await tx.query(
    `WITH latest AS (
       SELECT DISTINCT ON (item_id) * FROM concept_item_checks WHERE version_id=$1 ORDER BY item_id, check_id DESC
     )
     INSERT INTO concept_item_checks (asset_id, version_id, item_id, item_hash, action, reviewer_id, locator, note, carried_from)
     SELECT $2, $3, l.item_id, '', 'verify', l.reviewer_id, l.locator, '第' || $4::text || '版から引き継ぎ（内容は同じ）', l.check_id
       FROM latest l JOIN concept_items((SELECT body FROM asset_versions WHERE version_id=$3)) c ON c.item_id=l.item_id
      WHERE l.action='verify' AND l.item_hash = concept_item_hash(c.item)
        AND EXISTS (SELECT 1 FROM reviewers r WHERE r.reviewer_id=l.reviewer_id AND r.active AND 'verifier' = ANY(r.roles))`,
    [cur.versionId, assetId, v.versionId, cur.versionNo]);
  await audit(tx, reviewerId, 'revise_concept', assetId, { ...auditDetail, version_no: v.versionNo, carried_checks: carried.rowCount ?? 0 });
  return v;
}

function findParagraph(c: ConceptContent, itemId: string) {
  if (c.definition.id === itemId) return c.definition;
  for (const s of c.sections) for (const p of s.paragraphs) if (p.id === itemId) return p;
  return c.timeline.find((t) => t.id === itemId) ?? null;
}

/** 定義・段落・年表の文を直す */
export async function reviseConceptText(db: Db, i: { reviewerId: string; assetId: string; expectedVersionNo: number; itemId: string; text: string; locator?: string | null; note?: string | null }) {
  const text = i.text.replace(/\r\n/g, '\n').trim();
  if (!text) throw new Error('文を空にはできません。');
  return withTx(db, (tx) => reviseConcept(tx, i.reviewerId, i.assetId, i.expectedVersionNo, (c) => {
    const p = findParagraph(c, i.itemId);
    if (!p) throw new Error('項目が見つかりません。');
    p.text = text;
    if (i.locator?.trim() && p.citations.length === 1) p.citations[0]!.locator = i.locator.trim();
  }, { item_id: i.itemId, note: i.note ?? null }));
}

const COMPARATORS = ['<', '<=', '>', '>=', '='] as const;
/** 基準の項目（版・対象・境界・単位・位置など）を直す。境界の欠けは推測で埋めない（空欄は「未確認」のまま） */
export async function reviseCriterion(db: Db, i: { reviewerId: string; assetId: string; expectedVersionNo: number; itemId: string; patch: CriterionPatch; note?: string | null }) {
  const p = i.patch;
  if (p.comparator != null && !COMPARATORS.includes(p.comparator)) throw new Error('不等号は < ≤ > ≥ = のいずれかです。');
  if (p.value != null && !Number.isFinite(p.value)) throw new Error('値は数値で入力してください。');
  if (p.role !== undefined && !(p.role in ROLE_LABEL)) throw new Error('役割が不明です。');
  if (p.sex !== undefined && !(p.sex in SEX_LABEL)) throw new Error('性別の区分が不明です。');
  for (const k of ['edition', 'component', 'population', 'age', 'method', 'normalization', 'locator'] as const) {
    if (k in p && !String(p[k] ?? '').trim()) throw new Error(`「${k}」は空にできません。`);
  }
  return withTx(db, (tx) => reviseConcept(tx, i.reviewerId, i.assetId, i.expectedVersionNo, (c) => {
    const k = c.criteria.find((x) => x.id === i.itemId);
    if (!k) throw new Error('基準が見つかりません。');
    Object.assign(k, p);
  }, { item_id: i.itemId, note: i.note ?? null }));
}

/** 原典の利用判断（人だけ）。承認済みの判断を取り消すと、引用する概念は DB が保留にする */
export async function decideSourceRights(db: Db, i: { reviewerId: string; sourceKey: string; decision: 'approved_for_summary' | 'rejected' | 'pending'; note: string; expectedDecision?: string | undefined }) {
  if (!i.note?.trim()) throw new Error('判断の根拠（確認した利用条件・URL）を入力してください。');
  return withTx(db, async (tx) => {
    const cur = (await tx.query(`SELECT rights_decision FROM reference_sources WHERE source_key=$1 FOR UPDATE`, [i.sourceKey])).rows[0];
    if (!cur) throw new Error(`原典 ${i.sourceKey} が見つかりません。`);
    if (i.expectedDecision !== undefined && cur.rights_decision !== i.expectedDecision) throw new ConceptConflict('原典の利用判断は画面を開いた後に変更されています。開き直してください。');
    if (i.decision === 'pending') {
      await tx.query(`UPDATE reference_sources SET rights_decision='pending', rights_decided_by=NULL, rights_decided_at=NULL, rights_decision_note=NULL WHERE source_key=$1`, [i.sourceKey]);
    } else {
      await tx.query(`UPDATE reference_sources SET rights_decision=$2, rights_decided_by=$3, rights_decided_at=clock_timestamp(), rights_decision_note=$4 WHERE source_key=$1`,
        [i.sourceKey, i.decision, i.reviewerId, i.note.trim()]);
    }
    await audit(tx, i.reviewerId, 'reference_rights_decision', i.sourceKey, { decision: i.decision, note: i.note.trim() });
  });
}

/**
 * 基準ページが、その版の基準の構成要素をすべて掲載しているか（criteria_coverage、ADR-0013）を人が記録する。
 * 人の新しい版になり（承認は失効）、内容が変わらない項目の照合は引き継ぐ。比較表は両方の版が complete のときだけ「追加・削除」を出す。
 * 判断は原文照合か医学監修の役割を持つ人だけ（アプリで確かめる。版の承認は DB のゲートを通る）。
 */
export async function setCriteriaCoverage(db: Db, i: { reviewerId: string; assetId: string; expectedVersionNo: number; coverage: 'complete' | 'partial'; note: string }) {
  if (i.coverage !== 'complete' && i.coverage !== 'partial') throw new Error('掲載の範囲の指定が不明です。');
  if (!i.note?.trim()) throw new Error('判断の根拠（原典のどの表・本文と見比べたか）を入力してください。');
  const who = (await db.query<{ roles: string[]; active: boolean }>(`SELECT roles, active FROM reviewers WHERE reviewer_id=$1`, [i.reviewerId])).rows[0];
  if (!who?.active || !who.roles.some((r) => r === 'verifier' || r === 'medical_reviewer')) throw new Error('この判断には「原文照合」か「医学監修」の役割が必要です。');
  return withTx(db, (tx) => reviseConcept(tx, i.reviewerId, i.assetId, i.expectedVersionNo, (c) => {
    if (c.criteria.length === 0) throw new Error('基準の行がないページには記録できません。');
    if ((c.criteria_coverage ?? 'partial') === i.coverage) return false;
    if (i.coverage === 'complete') c.criteria_coverage = 'complete';
    else delete c.criteria_coverage;
    return true;
  }, { criteria_coverage: i.coverage, note: i.note.trim() }));
}

export async function submitConcept(db: Db, i: { actorId: string; assetId: string }) {
  await submitForReview(db, i.assetId, i.actorId);
}

/** 承認。チェックリスト・版の一致を確かめて記録する。項目の照合と原典の利用判断は DB トリガが強制する */
export async function approveConcept(db: Db, i: { reviewerId: string; assetId: string; expectedVersionNo: number; checklist: Record<string, boolean>; note?: string | null }) {
  const missing = CONCEPT_CHECKLIST.filter(([k]) => i.checklist[k] !== true).map(([, label]) => label);
  if (missing.length) throw new Error(`承認の前に確認してください：${missing.join(' / ')}`);
  const cur = (await db.query(`SELECT v.version_no, v.version_id FROM editorial_assets a JOIN asset_versions v ON v.version_id=a.current_version_id WHERE a.asset_id=$1 AND a.asset_kind='concept'`, [i.assetId])).rows[0];
  if (!cur) throw new Error(`concept ${i.assetId} not found`);
  const stale = () => new ConceptConflict('基本概念は画面を開いた後に更新されています。開き直してください。');
  if (Number(cur.version_no) !== i.expectedVersionNo) throw stale();
  const blockers = (await db.query(`SELECT kind, ref FROM concept_blockers($1,$2)`, [i.assetId, cur.version_id])).rows;
  if (blockers.length) {
    const items = blockers.filter((b) => b.kind === 'item_unverified').length;
    const rights = blockers.filter((b) => String(b.kind).startsWith('rights_')).length;
    throw new Error(`承認できません：未照合の項目 ${items} 件、利用判断のない原典 ${rights} 件${blockers.length - items - rights ? `、その他 ${blockers.length - items - rights} 件` : ''}。`);
  }
  try {
    await recordReview(db, { assetId: i.assetId, reviewerId: i.reviewerId, action: 'approve', checklist: i.checklist, note: i.note ?? undefined, expectedVersionId: String(cur.version_id) });
  } catch (e) {
    if (e instanceof VersionConflict) throw stale();
    throw e;
  }
}

/**
 * 承認済みの現行版を公開する（画面で見た版と一致するときだけ）。公開担当の役割・有効な人の承認・照合・利用判断は
 * DB のトリガ（publication_event_role・publication_event_checked・publication_event_concept_gate）が再確認する。
 * 公開版のサイトに出るのは、この後に公開用スナップショットを正本DBから作り直してビルドしたとき。
 */
export async function publishConcept(db: Db, i: { reviewerId: string; assetId: string; expectedVersionNo: number }) {
  return withTx(db, async (tx) => {
    const cur = await lockCurrent(tx, i.assetId, i.expectedVersionNo);
    const status = (await tx.query(`SELECT editorial_status FROM editorial_assets WHERE asset_id=$1`, [i.assetId])).rows[0]?.editorial_status;
    if (status !== 'approved') throw new Error(status === 'published' ? 'この版はすでに公開しています。' : `承認済みの版だけを公開できます（現在：${status}）。`);
    await tx.query(`INSERT INTO publication_events (asset_id, version_id, action, actor_id) VALUES ($1,$2,'publish',$3)`, [i.assetId, cur.versionId, i.reviewerId]);
    await audit(tx, i.reviewerId, 'publish', i.assetId, { version_id: cur.versionId, via: 'workbench' });
    return { versionNo: cur.versionNo };
  });
}

/** 公開中の基本概念を臨時に公開から外す（理由は必須）。再公開には新たな承認が要る（has_valid_approval は保留より後の承認だけを数える） */
export async function emergencyUnpublishConcept(db: Db, i: { reviewerId: string; assetId: string; reason: string }) {
  if (!i.reason?.trim()) throw new Error('公開を止める理由を入力してください。');
  return withTx(db, async (tx) => {
    const a = (await tx.query(`SELECT asset_kind FROM editorial_assets WHERE asset_id=$1 FOR UPDATE`, [i.assetId])).rows[0];
    if (!a || a.asset_kind !== 'concept') throw new Error(`concept ${i.assetId} not found`);
    const live = (await tx.query(`SELECT 1 FROM live_assets WHERE asset_id=$1`, [i.assetId])).rows[0];
    if (!live) throw new Error('この基本概念は公開されていません。');
    await tx.query(`INSERT INTO publication_events (asset_id, action, actor_id, reason) VALUES ($1,'emergency_unpublish',$2,$3)`, [i.assetId, i.reviewerId, i.reason.trim()]);
    await audit(tx, i.reviewerId, 'emergency_unpublish', i.assetId, { reason: i.reason.trim(), via: 'workbench' });
  });
}

export async function requestConceptChanges(db: Db, i: { reviewerId: string; assetId: string; note: string }) {
  if (!i.note?.trim()) throw new Error('差し戻しの理由を入力してください。');
  await recordReview(db, { assetId: i.assetId, reviewerId: i.reviewerId, action: 'request_changes', note: i.note });
}
