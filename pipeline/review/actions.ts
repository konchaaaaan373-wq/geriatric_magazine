/**
 * 監修作業台の操作。照合・修正・未確認事項・本文の修正・承認。
 * 承認と公開の最終的な強制は DB トリガ（人の承認・版とハッシュの一致・未解決の重大な未確認事項なし）が行う。
 * ここでは、画面を開いた後に他の人が変更していないか（row_hash・版）を確かめ、分かりやすいエラーを先に返す。
 */
import type { Db, Tx } from '../db.ts';
import { audit, withTx } from '../db.ts';
import { createVersion, recordReview, submitForReview, VersionConflict, type BodySection } from '../editorial.ts';
import { assetDetail, fieldHash, outcomeHash, type OutcomeRow } from './model.ts';

export class ReviewConflict extends Error {}

export const CHECKLIST = [
  ['source_checked', '原著の該当箇所（本文・表）と照合した'],
  ['numbers_checked', '数値・信頼区間・分母・時点を照合した'],
  ['wording_checked', '結果を誇張せず、因果や個人の効果に言い換えていない'],
  ['applicability_checked', '対象者と適用範囲、未確認事項を本文に明記している'],
] as const;
export type ChecklistKey = (typeof CHECKLIST)[number][0];

async function lockOutcome(tx: Tx, outcomeId: number) {
  const r = (await tx.query(`SELECT * FROM outcomes WHERE outcome_id=$1 FOR UPDATE`, [outcomeId])).rows[0];
  if (!r) throw new Error(`outcome ${outcomeId} not found`);
  return r as Record<string, unknown>;
}

function outcomeView(r: Record<string, unknown>): Omit<OutcomeRow, 'row_hash'> {
  const n = (v: unknown) => (v == null ? null : Number(v));
  return {
    outcome_id: Number(r['outcome_id']), evidence_id: String(r['evidence_id']), name: String(r['name']),
    comparison: (r['comparison'] as string) ?? null, population: (r['population'] as string) ?? null, timepoint: (r['timepoint'] as string) ?? null,
    measure: (r['measure'] as string) ?? null, value: n(r['value']), ci_low: n(r['ci_low']), ci_high: n(r['ci_high']), ci_level: Number(r['ci_level']),
    ci_sided: String(r['ci_sided'] ?? 'two_sided'), ci_lower_unbounded: Boolean(r['ci_lower_unbounded']), ci_upper_unbounded: Boolean(r['ci_upper_unbounded']),
    unit: (r['unit'] as string) ?? null, data_status: String(r['data_status']), locator: null, extracted_by_kind: null,
    verified_by: (r['verified_by'] as string) ?? null, verified_at: null,
  };
}

/** 照合した位置を locator（jsonb）に足す。照合済みの「記載あり」には位置が必要（移行 20261130000100 の CHECK） */
function hasLocator(l: unknown): boolean {
  return l != null && typeof l === 'object' && !Array.isArray(l) && Object.keys(l as object).length > 0;
}
const LOCATOR_MERGE = (urlParam: string, secParam: string) =>
  `COALESCE(locator,'{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object('source_url', ${urlParam}::text, 'section', ${secParam}::text))`;

function checkHash(actual: string, expected: string | undefined, what: string) {
  if (expected !== undefined && actual !== expected) throw new ReviewConflict(`${what} は画面を開いた後に変更されています。開き直してから操作してください。`);
}

/**
 * 人が直した・追加した結果の信頼区間の規則（ADR-0011）。満たさなければ理由を返す。
 * - 水準は 0〜1 の小数（0.975 を 97.5% として表示する。丸めない）
 * - 片側区間は反対側を無限とし、その側の値を持たない（999 などの代用値を入れない）
 * - 両側区間は上下とも記載があるか、両方とも記載なし
 */
export function intervalProblem(o: { ci_low: number | null; ci_high: number | null; ci_level: number; ci_sided: string; ci_lower_unbounded: boolean; ci_upper_unbounded: boolean }): string | null {
  if (!(o.ci_level > 0 && o.ci_level < 1)) return `信頼水準は 0〜1 の小数で入力してください（例 0.95、0.975。入力：${o.ci_level}）。`;
  if (o.ci_sided === 'lower_one_sided') {
    if (o.ci_high != null || !o.ci_upper_unbounded || o.ci_lower_unbounded) return '片側（下限）の区間は、上限を空欄にして「上限は ∞」だけを選んでください。';
    if (o.ci_low == null) return '片側（下限）の区間には下限が必要です。';
  } else if (o.ci_sided === 'upper_one_sided') {
    if (o.ci_low != null || !o.ci_lower_unbounded || o.ci_upper_unbounded) return '片側（上限）の区間は、下限を空欄にして「下限は −∞」だけを選んでください。';
    if (o.ci_high == null) return '片側（上限）の区間には上限が必要です。';
  } else if (o.ci_sided === 'two_sided') {
    if (o.ci_lower_unbounded || o.ci_upper_unbounded) return '両側の区間に無限の端は使えません。';
    if ((o.ci_low == null) !== (o.ci_high == null)) return '両側の区間は下限と上限の両方を入力してください（記載がなければ両方とも空欄）。';
  } else {
    return `区間の種類が不明です：${o.ci_sided}`;
  }
  if (o.ci_low != null && o.ci_high != null && o.ci_low > o.ci_high) return '信頼区間の下限が上限より大きくなっています。';
  return null;
}

const EDITABLE_OUTCOME = ['name', 'comparison', 'population', 'timepoint', 'measure', 'value', 'ci_low', 'ci_high', 'ci_level', 'ci_sided', 'ci_lower_unbounded', 'ci_upper_unbounded', 'unit'] as const;
export type OutcomePatch = Partial<Pick<OutcomeRow, (typeof EDITABLE_OUTCOME)[number]>>;

/** 結果の数値を、表示どおり原著と一致したとして照合済みにする */
export async function verifyOutcome(db: Db, i: { reviewerId: string; outcomeId: number; expectedHash?: string | undefined; sourceUrl?: string | null; locator?: string | null; note?: string | null; locatorOnlyIfMissing?: boolean }) {
  return withTx(db, async (tx) => {
    const r = await lockOutcome(tx, i.outcomeId);
    // まとめて照合の共通の位置は、位置の記録がない数値にだけ使う（記録済みの位置を上書きしない）
    if (i.locatorOnlyIfMissing && hasLocator(r['locator'])) i = { ...i, locator: null, sourceUrl: null };
    const before = outcomeView(r);
    checkHash(outcomeHash(before), i.expectedHash, `結果 ${i.outcomeId}`);
    if (before.value == null) throw new Error('値のない結果は照合済みにできません。「報告なし」か修正を使ってください。');
    if (!hasLocator(r['locator']) && !i.locator?.trim()) throw new Error('照合には、原著の該当箇所（例：Results, Table 3）が必要です。');
    await tx.query(
      `UPDATE outcomes SET verified_by=$1, verified_at=clock_timestamp(), data_status='reported', extracted_by_kind=COALESCE(extracted_by_kind,'human'),
         locator = ${LOCATOR_MERGE('$3', '$4')}
       WHERE outcome_id=$2`,
      [i.reviewerId, i.outcomeId, i.sourceUrl?.trim() || null, i.locator?.trim() || null]);
    const after = outcomeView(await lockOutcome(tx, i.outcomeId));
    await tx.query(
      `INSERT INTO verification_events (evidence_id, target_kind, outcome_id, action, reviewer_id, before_value, after_value, source_url, locator, note)
       VALUES ($1,'outcome',$2,'verify',$3,$4,$5,$6,$7,$8)`,
      [before.evidence_id, i.outcomeId, i.reviewerId, before, after, i.sourceUrl ?? null, i.locator ?? null, i.note ?? null]);
    await audit(tx, i.reviewerId, 'verify_outcome', before.evidence_id, { outcome_id: i.outcomeId });
  });
}

/** 結果の数値を原著に合わせて直し、照合済みにする。出典と位置は必須 */
export async function correctOutcome(db: Db, i: { reviewerId: string; outcomeId: number; expectedHash?: string | undefined; patch: OutcomePatch; sourceUrl: string; locator: string; note?: string | null }) {
  if (!i.sourceUrl || !/^https:\/\//.test(i.sourceUrl)) throw new Error('修正には、照合した原著の URL（https）が必要です。');
  if (!i.locator?.trim()) throw new Error('修正には、照合した位置（例：Results, Table 3）が必要です。');
  return withTx(db, async (tx) => {
    const r = await lockOutcome(tx, i.outcomeId);
    const before = outcomeView(r);
    checkHash(outcomeHash(before), i.expectedHash, `結果 ${i.outcomeId}`);
    const next = { ...before, ...i.patch };
    if (next.value == null) throw new Error('値を空にする場合は「報告なし」を使ってください。');
    const bad = intervalProblem(next);
    if (bad) throw new Error(bad);
    const sets = EDITABLE_OUTCOME.map((k, n) => `${k}=$${n + 3}`).join(', ');
    await tx.query(
      `UPDATE outcomes SET ${sets}, verified_by=$1, verified_at=clock_timestamp(), data_status='reported', extracted_by_kind='human',
         locator = COALESCE(locator,'{}'::jsonb) || jsonb_build_object('source_url', $${EDITABLE_OUTCOME.length + 3}::text, 'section', $${EDITABLE_OUTCOME.length + 4}::text)
       WHERE outcome_id=$2`,
      [i.reviewerId, i.outcomeId, ...EDITABLE_OUTCOME.map((k) => next[k]), i.sourceUrl, i.locator]);
    const after = outcomeView(await lockOutcome(tx, i.outcomeId));
    await tx.query(
      `INSERT INTO verification_events (evidence_id, target_kind, outcome_id, action, reviewer_id, before_value, after_value, source_url, locator, note)
       VALUES ($1,'outcome',$2,'correct',$3,$4,$5,$6,$7,$8)`,
      [before.evidence_id, i.outcomeId, i.reviewerId, before, after, i.sourceUrl, i.locator, i.note ?? null]);
    await audit(tx, i.reviewerId, 'correct_outcome', before.evidence_id, { outcome_id: i.outcomeId });
  });
}

/** 原著にあるが記録されていない結果を、人が原著から追加する（追加と同時に照合済み）。出典と位置は必須 */
export async function addOutcome(db: Db, i: { reviewerId: string; evidenceId: string; patch: OutcomePatch & { name: string; value: number }; sourceUrl: string; locator: string; note?: string | null }) {
  if (!i.patch.name?.trim()) throw new Error('結果の名前を入力してください。');
  if (i.patch.value == null || !Number.isFinite(i.patch.value)) throw new Error('値を入力してください。');
  if (!i.sourceUrl || !/^https:\/\//.test(i.sourceUrl)) throw new Error('追加には、照合した原著の URL（https）が必要です。');
  if (!i.locator?.trim()) throw new Error('追加には、照合した位置（例：Results, Table 2）が必要です。');
  const p = { ci_level: 0.95, ci_sided: 'two_sided', ci_lower_unbounded: false, ci_upper_unbounded: false, ...i.patch };
  const bad = intervalProblem({ ci_low: p.ci_low ?? null, ci_high: p.ci_high ?? null, ci_level: p.ci_level, ci_sided: p.ci_sided, ci_lower_unbounded: p.ci_lower_unbounded, ci_upper_unbounded: p.ci_upper_unbounded });
  if (bad) throw new Error(bad);
  return withTx(db, async (tx) => {
    const r = await tx.query<{ outcome_id: string }>(
      `INSERT INTO outcomes (evidence_id, name, comparison, population, timepoint, measure, value, ci_low, ci_high, ci_level, ci_sided,
          ci_lower_unbounded, ci_upper_unbounded, unit, data_status, locator, extracted_by_kind, verified_by, verified_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'reported',$15,'human',$16,clock_timestamp()) RETURNING outcome_id`,
      [i.evidenceId, p.name.trim(), p.comparison ?? null, p.population ?? null, p.timepoint ?? null, p.measure ?? null, p.value, p.ci_low ?? null, p.ci_high ?? null,
        p.ci_level, p.ci_sided, p.ci_lower_unbounded, p.ci_upper_unbounded, p.unit ?? null, { source_url: i.sourceUrl, section: i.locator.trim() }, i.reviewerId]);
    const outcomeId = Number(r.rows[0]!.outcome_id);
    const after = outcomeView(await lockOutcome(tx, outcomeId));
    await tx.query(
      `INSERT INTO verification_events (evidence_id, target_kind, outcome_id, action, reviewer_id, before_value, after_value, source_url, locator, note)
       VALUES ($1,'outcome',$2,'correct',$3,'{}',$4,$5,$6,$7)`,
      [i.evidenceId, outcomeId, i.reviewerId, after, i.sourceUrl, i.locator.trim(), i.note ?? '原著から追加']);
    await audit(tx, i.reviewerId, 'add_outcome', i.evidenceId, { outcome_id: outcomeId });
    return outcomeId;
  });
}

/** 原著に報告がないことを確認した（値を消し、照合済みの「報告なし」にする） */
export async function markOutcomeNotReported(db: Db, i: { reviewerId: string; outcomeId: number; expectedHash?: string | undefined; sourceUrl?: string | null; locator?: string | null; note: string }) {
  if (!i.note?.trim()) throw new Error('「報告なし」には、確認した範囲のメモが必要です。');
  return withTx(db, async (tx) => {
    const before = outcomeView(await lockOutcome(tx, i.outcomeId));
    checkHash(outcomeHash(before), i.expectedHash, `結果 ${i.outcomeId}`);
    await tx.query(`UPDATE outcomes SET value=NULL, ci_low=NULL, ci_high=NULL, data_status='not_reported', verified_by=$1, verified_at=clock_timestamp() WHERE outcome_id=$2`, [i.reviewerId, i.outcomeId]);
    const after = outcomeView(await lockOutcome(tx, i.outcomeId));
    await tx.query(
      `INSERT INTO verification_events (evidence_id, target_kind, outcome_id, action, reviewer_id, before_value, after_value, source_url, locator, note)
       VALUES ($1,'outcome',$2,'mark_not_reported',$3,$4,$5,$6,$7,$8)`,
      [before.evidence_id, i.outcomeId, i.reviewerId, before, after, i.sourceUrl ?? null, i.locator ?? null, i.note]);
    await audit(tx, i.reviewerId, 'outcome_not_reported', before.evidence_id, { outcome_id: i.outcomeId });
  });
}

/** 照合を取り消す（誤って照合した場合）。値は残し、未照合に戻す */
export async function unverifyOutcome(db: Db, i: { reviewerId: string; outcomeId: number; expectedHash?: string | undefined; note: string }) {
  if (!i.note?.trim()) throw new Error('照合の取り消しには理由が必要です。');
  return withTx(db, async (tx) => {
    const before = outcomeView(await lockOutcome(tx, i.outcomeId));
    checkHash(outcomeHash(before), i.expectedHash, `結果 ${i.outcomeId}`);
    await tx.query(`UPDATE outcomes SET verified_by=NULL, verified_at=NULL, data_status='not_verified' WHERE outcome_id=$1`, [i.outcomeId]);
    const after = outcomeView(await lockOutcome(tx, i.outcomeId));
    await tx.query(
      `INSERT INTO verification_events (evidence_id, target_kind, outcome_id, action, reviewer_id, before_value, after_value, note)
       VALUES ($1,'outcome',$2,'unverify',$3,$4,$5,$6)`,
      [before.evidence_id, i.outcomeId, i.reviewerId, before, after, i.note]);
    await audit(tx, i.reviewerId, 'unverify_outcome', before.evidence_id, { outcome_id: i.outcomeId });
  });
}

async function lockField(tx: Tx, evidenceId: string, fieldKey: string) {
  const r = (await tx.query(`SELECT * FROM study_fields WHERE evidence_id=$1 AND field_key=$2 FOR UPDATE`, [evidenceId, fieldKey])).rows[0];
  if (!r) throw new Error(`field ${evidenceId}.${fieldKey} not found`);
  return { evidence_id: evidenceId, field_key: fieldKey, value: r.value, statement_kind: r.statement_kind, data_status: r.data_status, locator: null, extracted_by_kind: null, verified_by: r.verified_by ?? null, verified_at: null };
}

/** 構造化項目（対象・設計・限界など）を照合済みにする。値を直す場合は value を渡す（出典と位置が必須） */
export async function verifyField(db: Db, i: { reviewerId: string; evidenceId: string; fieldKey: string; expectedHash?: string | undefined; value?: unknown; sourceUrl?: string | null; locator?: string | null; note?: string | null; locatorOnlyIfMissing?: boolean }) {
  const correcting = i.value !== undefined;
  if (correcting && (!i.sourceUrl || !/^https:\/\//.test(i.sourceUrl) || !i.locator?.trim())) throw new Error('項目の修正には、照合した原著の URL と位置が必要です。');
  return withTx(db, async (tx) => {
    const before = await lockField(tx, i.evidenceId, i.fieldKey);
    checkHash(fieldHash(before), i.expectedHash, `項目 ${i.fieldKey}`);
    const value = correcting ? i.value : before.value;
    if (value == null) throw new Error('値のない項目は照合済みにできません。');
    const stored = (await tx.query(`SELECT locator FROM study_fields WHERE evidence_id=$1 AND field_key=$2`, [i.evidenceId, i.fieldKey])).rows[0]?.locator;
    if (i.locatorOnlyIfMissing && hasLocator(stored)) i = { ...i, locator: null, sourceUrl: null }; // 記録済みの位置を上書きしない
    if (before.statement_kind === 'fact' && !hasLocator(stored) && !i.locator?.trim()) {
      throw new Error('原著に記載がある事実を照合済みにするには、原著の該当箇所（例：Methods）が必要です。');
    }
    // 値を訂正した場合は人の入力とし、AI・規則による由来を外す。確かめただけなら由来を残す
    await tx.query(
      `UPDATE study_fields SET value=$3, data_status='reported', verified_by=$4, verified_at=clock_timestamp(),
         extracted_by_kind=CASE WHEN $5 THEN 'human' ELSE extracted_by_kind END,
         ai_run_id=CASE WHEN $5 THEN NULL ELSE ai_run_id END,
         derived_from=CASE WHEN $5 THEN NULL ELSE derived_from END,
         locator = ${LOCATOR_MERGE('$6', '$7')}
       WHERE evidence_id=$1 AND field_key=$2`,
      [i.evidenceId, i.fieldKey, JSON.stringify(value), i.reviewerId, correcting, i.sourceUrl?.trim() || null, i.locator?.trim() || null]);
    const after = await lockField(tx, i.evidenceId, i.fieldKey);
    await tx.query(
      `INSERT INTO verification_events (evidence_id, target_kind, field_key, action, reviewer_id, before_value, after_value, source_url, locator, note)
       VALUES ($1,'field',$2,$3,$4,$5,$6,$7,$8,$9)`,
      [i.evidenceId, i.fieldKey, correcting ? 'correct' : 'verify', i.reviewerId, before, after, i.sourceUrl ?? null, i.locator ?? null, i.note ?? null]);
    await audit(tx, i.reviewerId, correcting ? 'correct_field' : 'verify_field', i.evidenceId, { field_key: i.fieldKey });
  });
}

// ------------------------------------------------------------------
// 未確認事項
// ------------------------------------------------------------------
export async function raiseIssue(db: Db, i: { reviewerId: string; evidenceId?: string | null; assetId?: string | null; outcomeId?: number | null; severity: 'blocking' | 'advisory'; summary: string; detail?: string | null; sourceUrl?: string | null; locator?: string | null }) {
  if (!i.summary?.trim()) throw new Error('未確認事項の要旨を入力してください。');
  if (!i.evidenceId && !i.assetId) throw new Error('研究か記事のどちらかに紐づけてください。');
  const key = `reviewer:${i.reviewerId}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
  const r = await db.query<{ issue_id: string }>(
    `INSERT INTO review_issues (issue_key, evidence_id, asset_id, outcome_id, severity, category, summary, detail, source_urls, locator, origin, raised_by)
     VALUES ($1,$2,$3,$4,$5,'reviewer_note',$6,$7,$8,$9,'reviewer',$10) RETURNING issue_id`,
    [key, i.evidenceId ?? null, i.assetId ?? null, i.outcomeId ?? null, i.severity, i.summary.trim(), i.detail ?? null, i.sourceUrl ? [i.sourceUrl] : [], i.locator ?? null, i.reviewerId]);
  await audit(db, i.reviewerId, 'raise_issue', i.assetId ?? i.evidenceId ?? null, { issue_id: Number(r.rows[0]!.issue_id) });
  return Number(r.rows[0]!.issue_id);
}

export async function resolveIssue(db: Db, i: { reviewerId: string; issueId: number; status: 'resolved' | 'wont_fix'; resolution: string }) {
  if (!i.resolution?.trim()) throw new Error('解決の内容（何を確認し、どう直したか）を入力してください。');
  return withTx(db, async (tx) => {
    const cur = (await tx.query(`SELECT origin, status FROM review_issues WHERE issue_id=$1 FOR UPDATE`, [i.issueId])).rows[0];
    if (!cur) throw new Error(`issue ${i.issueId} not found`);
    if (cur.status !== 'open') throw new ReviewConflict('この未確認事項はすでに閉じられています。');
    if (cur.origin === 'auto_check') throw new Error('自動照合の事項は、数値の照合か本文の修正で解消してください（手で閉じられません）。');
    await tx.query(`UPDATE review_issues SET status=$2, resolved_by=$3, resolved_at=now(), resolution=$4 WHERE issue_id=$1`, [i.issueId, i.status, i.reviewerId, i.resolution.trim()]);
    await audit(tx, i.reviewerId, `issue_${i.status}`, null, { issue_id: i.issueId });
  });
}

/** 記事の自動照合：数値の照合状態から未確認事項を作り、条件が消えたものを閉じる。開いている自動の事項の件数を返す */
export async function syncAutoIssues(db: Db, assetId: string): Promise<{ open: number; blocking: number }> {
  const d = await assetDetail(db, assetId);
  if (!d) throw new Error(`asset ${assetId} not found`);
  const prefix = `auto:${assetId}:`;
  const want = new Map<string, { severity: 'blocking' | 'advisory'; category: string; summary: string; detail: string; evidenceId: string | null }>();
  for (const p of d.paragraphs) {
    const unmatched = p.numbers.filter((n) => n.status === 'unmatched').map((n) => n.token.raw);
    const unverified = p.numbers.filter((n) => n.status === 'unverified').map((n) => n.token.raw);
    const where = `${p.section || '本文'} 第${p.paragraphIndex + 1}段落`;
    const k = `${prefix}${d.header.content_hash.slice(0, 12)}:${p.sectionIndex}.${p.blockIndex}.${p.paragraphIndex}`;
    if (unverified.length) {
      want.set(`${k}:unverified`, { severity: 'blocking', category: 'number_unverified', summary: `${where}：未照合の数値 ${unverified.join('、')}`, detail: '根拠の研究の値と一致するが、人がまだ照合していない。研究の画面で照合するか、本文を直す。', evidenceId: p.evidenceIds.length === 1 ? p.evidenceIds[0]! : null });
    }
    if (unmatched.length) {
      // [n] で研究を指す段落の数値は根拠に見当たらなければ重大。参照のない段落（一般的な文脈）は注意にとどめる
      want.set(`${k}:unmatched`, { severity: p.explicitRefs ? 'blocking' : 'advisory', category: 'number_unmatched', summary: `${where}：根拠の研究に見当たらない数値 ${unmatched.join('、')}`, detail: p.explicitRefs ? '参照している研究の結果・項目に同じ値がない。原著で確かめて結果を追加・修正するか、本文を直す。' : '参照のない段落の数値。一般的な事実なら出典を付けるか、表現を見直す。', evidenceId: null });
    }
  }
  return withTx(db, async (tx) => {
    const open = (await tx.query<{ issue_key: string }>(`SELECT issue_key FROM review_issues WHERE origin='auto_check' AND asset_id=$1 AND status='open'`, [assetId])).rows.map((r) => r.issue_key);
    for (const key of open) if (!want.has(key)) await tx.query(`UPDATE review_issues SET status='resolved', resolved_at=now(), resolution='自動照合：条件が解消した（数値の照合または本文の修正）' WHERE issue_key=$1`, [key]);
    for (const [key, w] of want) {
      await tx.query(
        `INSERT INTO review_issues (issue_key, asset_id, evidence_id, severity, category, summary, detail, origin)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'auto_check')
         ON CONFLICT (issue_key) DO UPDATE SET severity=EXCLUDED.severity, summary=EXCLUDED.summary, detail=EXCLUDED.detail,
           status='open', resolved_at=NULL, resolution=NULL`,
        [key, assetId, w.evidenceId, w.severity, w.category, w.summary, w.detail]);
    }
    return { open: want.size, blocking: [...want.values()].filter((w) => w.severity === 'blocking').length };
  });
}

// ------------------------------------------------------------------
// 本文の修正・提出・承認
// ------------------------------------------------------------------
/** 段落を1つ直して、人の新しい版を作る（承認は失効し、編集状態は draft に戻る） */
export async function reviseParagraph(db: Db, i: { reviewerId: string; assetId: string; expectedVersionNo: number; sectionIndex: number; blockIndex: number; paragraphIndex: number; text: string; note?: string | null }) {
  const text = i.text.replace(/\r\n/g, '\n').trim();
  if (!text) throw new Error('段落を空にはできません。');
  const r = await withTx(db, async (tx) => {
    const a = (await tx.query(
      `SELECT v.version_no, v.title, v.dek, v.body FROM editorial_assets a JOIN asset_versions v ON v.version_id=a.current_version_id WHERE a.asset_id=$1 FOR UPDATE OF a`, [i.assetId])).rows[0];
    if (!a) throw new Error(`asset ${i.assetId} not found`);
    if (Number(a.version_no) !== i.expectedVersionNo) throw new ReviewConflict(`記事は画面を開いた後に更新されています（現在 第${a.version_no}版）。開き直してください。`);
    const body = structuredClone(a.body) as { sections: BodySection[]; extra?: Record<string, unknown> };
    const block = body.sections[i.sectionIndex]?.blocks[i.blockIndex];
    if (!block) throw new Error('段落の位置が見つかりません。');
    const list = block.type === 'paragraphs' ? block.text : block.items;
    if (i.paragraphIndex < 0 || i.paragraphIndex >= list.length) throw new Error('段落の位置が見つかりません。');
    if (list[i.paragraphIndex] === text) return null;
    list[i.paragraphIndex] = text;
    const evidence = (await tx.query<{ evidence_id: string; role: 'primary' | 'supports' | 'context' }>(
      `SELECT e.evidence_id, e.role FROM asset_version_evidence e JOIN editorial_assets a ON a.current_version_id=e.version_id WHERE a.asset_id=$1 ORDER BY e.evidence_id`, [i.assetId])).rows;
    const v = await createVersion(tx, {
      assetId: i.assetId, title: a.title, dek: a.dek, body: body.sections, extra: body.extra ?? {},
      evidence: evidence.map((e) => ({ evidenceId: e.evidence_id, role: e.role })), createdByKind: 'human',
    });
    await audit(tx, i.reviewerId, 'revise_paragraph', i.assetId, { version_no: v.versionNo, at: [i.sectionIndex, i.blockIndex, i.paragraphIndex], note: i.note ?? null });
    return v;
  });
  await syncAutoIssues(db, i.assetId);
  return r;
}

/** 記事の構造の編集（段落・節の追加・削除・並べ替え、見出し・題・リードの変更）。1回の操作で人の新しい版を1つ作る */
export type ArticleEdit =
  | { kind: 'insert_paragraph'; s: number; b: number; after: number; text: string }
  | { kind: 'delete_paragraph'; s: number; b: number; p: number }
  | { kind: 'move_paragraph'; s: number; b: number; p: number; dir: 'up' | 'down' }
  | { kind: 'edit_heading'; s: number; heading: string }
  | { kind: 'insert_section'; after: number; heading: string; text: string }
  | { kind: 'delete_section'; s: number }
  | { kind: 'move_section'; s: number; dir: 'up' | 'down' }
  | { kind: 'edit_title'; title: string; dek: string | null };

const swap = <T>(xs: T[], i: number, dir: 'up' | 'down') => {
  const j = dir === 'up' ? i - 1 : i + 1;
  if (i < 0 || i >= xs.length || j < 0 || j >= xs.length) throw new Error('これ以上動かせません。');
  [xs[i], xs[j]] = [xs[j]!, xs[i]!];
};

/** body と題・リードに編集を当てる（純粋な関数。DB に触らない） */
export function applyArticleEdit(v: { title: string; dek: string | null; sections: BodySection[] }, e: ArticleEdit): { title: string; dek: string | null; sections: BodySection[] } {
  const out = structuredClone(v);
  const clean = (t: string, what: string) => { const x = t.replace(/\r\n/g, '\n').trim(); if (!x) throw new Error(`${what}を空にはできません。`); return x; };
  const section = (i: number) => { const x = out.sections[i]; if (!x) throw new Error('節の位置が見つかりません。'); return x; };
  const list = (si: number, bi: number) => { const b = section(si).blocks[bi]; if (!b) throw new Error('段落の位置が見つかりません。'); return b.type === 'paragraphs' ? b.text : b.items; };
  switch (e.kind) {
    case 'insert_paragraph': { const l = list(e.s, e.b); if (e.after < -1 || e.after >= l.length) throw new Error('段落の位置が見つかりません。'); l.splice(e.after + 1, 0, clean(e.text, '段落')); break; }
    case 'delete_paragraph': {
      const l = list(e.s, e.b); if (e.p < 0 || e.p >= l.length) throw new Error('段落の位置が見つかりません。');
      l.splice(e.p, 1);
      if (l.length === 0) section(e.s).blocks.splice(e.b, 1); // 空になったまとまりは消す（空の節は残す。節の削除は別の操作）
      break;
    }
    case 'move_paragraph': swap(list(e.s, e.b), e.p, e.dir); break;
    case 'edit_heading': section(e.s).heading = e.heading.trim(); break;
    case 'insert_section': {
      if (e.after < -1 || e.after >= out.sections.length) throw new Error('節の位置が見つかりません。');
      out.sections.splice(e.after + 1, 0, { heading: clean(e.heading, '見出し'), blocks: [{ type: 'paragraphs', text: [clean(e.text, '段落')] }] });
      break;
    }
    case 'delete_section': { section(e.s); if (out.sections.length <= 1) throw new Error('最後の節は消せません。'); out.sections.splice(e.s, 1); break; }
    case 'move_section': swap(out.sections, e.s, e.dir); break;
    case 'edit_title': out.title = clean(e.title, '題'); out.dek = e.dek?.trim() || null; break;
  }
  return out;
}

export async function editArticle(db: Db, i: { reviewerId: string; assetId: string; expectedVersionNo: number; edit: ArticleEdit; note?: string | null }) {
  const r = await withTx(db, async (tx) => {
    const a = (await tx.query(
      `SELECT a.asset_kind, v.version_no, v.title, v.dek, v.body FROM editorial_assets a JOIN asset_versions v ON v.version_id=a.current_version_id WHERE a.asset_id=$1 FOR UPDATE OF a`, [i.assetId])).rows[0];
    if (!a) throw new Error(`asset ${i.assetId} not found`);
    if (!['article', 'evidence_summary', 'topic_page'].includes(a.asset_kind)) throw new Error('この種類の資産は作業台で構造を編集できません。');
    if (Number(a.version_no) !== i.expectedVersionNo) throw new ReviewConflict(`記事は画面を開いた後に更新されています（現在 第${a.version_no}版）。開き直してください。`);
    const body = a.body as { sections: BodySection[]; extra?: Record<string, unknown> };
    const next = applyArticleEdit({ title: a.title, dek: a.dek, sections: body.sections }, i.edit);
    if (JSON.stringify(next) === JSON.stringify({ title: a.title, dek: a.dek, sections: body.sections })) return null;
    const evidence = (await tx.query<{ evidence_id: string; role: 'primary' | 'supports' | 'context' }>(
      `SELECT e.evidence_id, e.role FROM asset_version_evidence e JOIN editorial_assets a ON a.current_version_id=e.version_id WHERE a.asset_id=$1 ORDER BY e.evidence_id`, [i.assetId])).rows;
    const v = await createVersion(tx, {
      assetId: i.assetId, title: next.title, dek: next.dek, body: next.sections, extra: body.extra ?? {},
      evidence: evidence.map((e) => ({ evidenceId: e.evidence_id, role: e.role })), createdByKind: 'human',
    });
    await audit(tx, i.reviewerId, `article_${i.edit.kind}`, i.assetId, { version_no: v.versionNo, edit: i.edit, note: i.note ?? null });
    return v;
  });
  await syncAutoIssues(db, i.assetId);
  return r;
}

export async function submitAsset(db: Db, i: { actorId: string; assetId: string }) {
  await submitForReview(db, i.assetId, i.actorId);
  return syncAutoIssues(db, i.assetId);
}

/**
 * 承認。チェックリストをすべて満たし、自動照合を最新にしたうえで記録する。
 * 未解決の重大な未確認事項が残っていれば DB トリガが拒否する。
 */
export async function approveAsset(db: Db, i: { reviewerId: string; assetId: string; expectedVersionNo: number; checklist: Partial<Record<ChecklistKey, boolean>>; note?: string | null }) {
  const missing = CHECKLIST.filter(([k]) => i.checklist[k] !== true).map(([, label]) => label);
  if (missing.length) throw new Error(`承認の前に確認してください：${missing.join(' / ')}`);
  const cur = (await db.query(`SELECT v.version_no, v.version_id FROM editorial_assets a JOIN asset_versions v ON v.version_id=a.current_version_id WHERE a.asset_id=$1`, [i.assetId])).rows[0];
  if (!cur) throw new Error(`asset ${i.assetId} not found`);
  const stale = () => new ReviewConflict(`記事は画面を開いた後に更新されています。開き直してください。`);
  if (Number(cur.version_no) !== i.expectedVersionNo) throw stale();
  await syncAutoIssues(db, i.assetId);
  try {
    // 確認した版の ID を渡し、記録時に行ロックの下で再照合する（照合と記録の間に別の改稿が入った場合は拒否）
    await recordReview(db, { assetId: i.assetId, reviewerId: i.reviewerId, action: 'approve', checklist: i.checklist as Record<string, boolean>, note: i.note ?? undefined, expectedVersionId: String(cur.version_id) });
  } catch (e) {
    if (e instanceof VersionConflict) throw stale();
    throw e;
  }
}

export async function requestChanges(db: Db, i: { reviewerId: string; assetId: string; note: string }) {
  if (!i.note?.trim()) throw new Error('差し戻しの理由を入力してください。');
  await syncAutoIssues(db, i.assetId);
  await recordReview(db, { assetId: i.assetId, reviewerId: i.reviewerId, action: 'request_changes', note: i.note });
}

export type VerifyItem =
  | { kind: 'field'; evidenceId: string; fieldKey: string; expectedHash: string }
  | { kind: 'outcome'; outcomeId: number; expectedHash: string };

/**
 * 選んだ項目・数値をまとめて照合済みにする（監修の操作数を減らす）。1件ずつ別のトランザクションで、
 * 画面で見た内容（expectedHash）と同じものだけを記録する。位置の記録がない事実・数値には、共通の位置（locator）を使う。
 * 失敗した分（変更された・値がない・位置がない など）は理由とともに返し、残りは記録する。
 */
export async function verifyMany(db: Db, reviewerId: string, items: VerifyItem[], opts: { locator?: string | null; sourceUrl?: string | null } = {}) {
  const out: { ok: number; failed: { item: string; error: string }[] } = { ok: 0, failed: [] };
  for (const it of items) {
    try {
      if (it.kind === 'field') await verifyField(db, { reviewerId, evidenceId: it.evidenceId, fieldKey: it.fieldKey, expectedHash: it.expectedHash, locator: opts.locator ?? null, sourceUrl: opts.sourceUrl ?? null, locatorOnlyIfMissing: true });
      else await verifyOutcome(db, { reviewerId, outcomeId: it.outcomeId, expectedHash: it.expectedHash, locator: opts.locator ?? null, sourceUrl: opts.sourceUrl ?? null, locatorOnlyIfMissing: true });
      out.ok++;
    } catch (e) {
      out.failed.push({ item: it.kind === 'field' ? it.fieldKey : `結果 ${it.outcomeId}`, error: (e as Error).message });
    }
  }
  return out;
}

