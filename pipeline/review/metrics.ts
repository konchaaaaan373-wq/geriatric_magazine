/**
 * 監修作業の実測（O02）。
 *   - 研究の照合の所要時間（verification_events.elapsed_ms）
 *   - 作業台の送信1回ごとの所要時間（review_timings：基本概念の項目の照合・記事の編集・承認なども含む）
 * と、残っている照合の量から、監修にかかる時間を見積もる。見積りは計画のための目安で、評価・承認の条件には使わない。
 */
import type { Db } from '../db.ts';

export interface OpTiming { op: string; label: string; submits: number; items: number; median_s: number | null; per_item_s: number | null; p90_s: number | null }
export interface ReviewMetrics {
  per_reviewer: { reviewer_id: string; actions: number; timed: number; median_s: number | null; p90_s: number | null }[];
  per_action: { action: string; target_kind: string; n: number; median_s: number | null }[];
  /** 送信の種類ごと（直近90日）。per_item_s は「所要時間 ÷ まとめた項目の数」の中央値 */
  per_op: OpTiming[];
  pending: { fields: number; outcomes: number; criteria: number; blocking_issues: number; assets_in_review: number };
  /** 見積りの内訳（秒/件）。null は記録がまだない */
  basis: { study_item_s: number | null; concept_item_s: number | null };
  estimate_hours: number | null;
}

/** 長すぎる記録（席を外した等）は見積りから外す */
const MAX_MS = 30 * 60 * 1000;

export const OP_LABEL: Record<string, string> = {
  verify_many: '研究：まとめて照合', verify_outcome: '研究：数値の照合', correct_outcome: '研究：数値の修正', add_outcome: '研究：数値の追加',
  not_reported_outcome: '研究：数値の記載なし', unverify_outcome: '研究：照合の取り消し', verify_field: '研究：項目の照合', correct_field: '研究：項目の修正',
  integrity_confirm: '訂正・撤回の確認', integrity_dismiss: '訂正・撤回の却下', integrity_resolve: '訂正・撤回の解消', integrity_reopen: '訂正・撤回の再開',
  raise_issue: '未確認事項の起票', resolve_issue: '未確認事項の解消', revise_paragraph: '記事：段落の修正', article_edit: '記事：構成の編集',
  submit: '記事：監修に提出', approve: '記事：承認', request_changes: '記事：差し戻し', cards_approve: '書誌カード：承認', cards_publish: '書誌カード：公開',
  concept_check: '基準ページ：項目の照合（1件）', concept_check_batch: '基準ページ：項目をまとめて照合', concept_revise_text: '基準ページ：文の修正',
  concept_revise_criterion: '基準ページ：基準行の修正', concept_rights: '基準ページ：原典の利用判断', concept_coverage: '基準ページ：網羅の範囲',
  concept_submit: '基準ページ：監修に提出', concept_approve: '基準ページ：承認', concept_publish: '基準ページ：公開', concept_unpublish: '基準ページ：公開の取り消し',
  concept_request_changes: '基準ページ：差し戻し',
};

/** 人の作業ではない送信（機械の処理の時間）。所要時間を記録しない */
const UNTIMED = new Set(['publish_snapshot', 'cards_sync', 'sync_auto']);

/**
 * 送信1回でまとめて処理した項目の数。記録しない送信は null。
 * まとめて照合する操作は、選んだ項目の数で割って1件あたりの時間を出す。
 */
export function submissionItems(op: string, form: URLSearchParams): number | null {
  if (!/^[a-z][a-z_]{0,39}$/.test(op) || UNTIMED.has(op)) return null;
  const n = op === 'concept_check_batch' ? (form.get('only') ? 1 : form.getAll('item').length)
    : op === 'verify_many' ? form.getAll('item').length
      : op === 'cards_approve' || op === 'cards_publish' ? form.getAll('card').length
        : 1;
  return Math.min(Math.max(n, 1), 1000);
}

/**
 * 作業台の送信の所要時間を1行記録する（画面を描いた時刻 opened から）。記録できないときは何もしない。
 * done：まとめた操作で実際に済んだ項目の数（一部が失敗したとき、選んだ数ではなく済んだ数で割る）。0 なら記録しない
 */
export async function recordTiming(db: Db, i: { reviewerId: string; op: string; form: URLSearchParams; done?: number | undefined; now?: number }): Promise<boolean> {
  const opened = Number(i.form.get('opened'));
  if (!Number.isFinite(opened) || opened <= 0) return false;
  const elapsed = (i.now ?? Date.now()) - opened;
  if (elapsed < 0 || elapsed > 6 * 3600 * 1000) return false;
  const submitted = submissionItems(i.op, i.form);
  if (submitted == null) return false;
  const items = i.done === undefined ? submitted : Math.min(Math.trunc(i.done), 1000);
  if (!(items >= 1)) return false;
  const assetId = i.form.get('asset_id');
  await db.query(`INSERT INTO review_timings (reviewer_id, op, asset_id, items, elapsed_ms) VALUES ($1,$2,$3,$4,$5)`,
    [i.reviewerId, i.op, assetId && assetId.trim() ? assetId.trim() : null, items, Math.round(elapsed)]);
  return true;
}

export async function reviewMetrics(db: Db): Promise<ReviewMetrics> {
  const per = await db.query(`
    SELECT reviewer_id, count(*)::int AS actions, count(elapsed_ms) FILTER (WHERE elapsed_ms <= $1)::int AS timed,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY elapsed_ms) FILTER (WHERE elapsed_ms <= $1) AS median_ms,
      percentile_cont(0.9) WITHIN GROUP (ORDER BY elapsed_ms) FILTER (WHERE elapsed_ms <= $1) AS p90_ms
      FROM verification_events GROUP BY reviewer_id ORDER BY reviewer_id`, [MAX_MS]);
  const act = await db.query(`
    SELECT action, target_kind, count(*)::int AS n,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY elapsed_ms) FILTER (WHERE elapsed_ms <= $1) AS median_ms
      FROM verification_events GROUP BY action, target_kind ORDER BY target_kind, action`, [MAX_MS]);
  const ops = await db.query(`
    SELECT op, count(*)::int AS submits, sum(items)::int AS items,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY elapsed_ms) AS median_ms,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY elapsed_ms::float8 / items) AS per_item_ms,
      percentile_cont(0.9) WITHIN GROUP (ORDER BY elapsed_ms) AS p90_ms
      FROM review_timings WHERE elapsed_ms <= $1 AND created_at > now() - interval '90 days'
      GROUP BY op ORDER BY sum(elapsed_ms) DESC, op`, [MAX_MS]);
  const p = (await db.query(`
    SELECT (SELECT count(*) FROM study_fields WHERE verified_by IS NULL)::int AS fields,
           (SELECT count(*) FROM outcomes WHERE verified_by IS NULL)::int AS outcomes,
           (SELECT count(*) FROM editorial_assets a, concept_blockers(a.asset_id, a.current_version_id) b
             WHERE a.asset_kind='concept' AND a.editorial_status NOT IN ('archived','excluded') AND b.kind='item_unverified')::int AS criteria,
           (SELECT count(*) FROM review_issues WHERE status='open' AND severity='blocking')::int AS blocking_issues,
           (SELECT count(*) FROM editorial_assets WHERE editorial_status='in_review')::int AS assets_in_review,
           (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY elapsed_ms) FROM verification_events WHERE elapsed_ms <= $1) AS study_ms,
           (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY elapsed_ms::float8 / items) FROM review_timings
             WHERE op IN ('concept_check','concept_check_batch') AND elapsed_ms <= $1 AND created_at > now() - interval '90 days') AS concept_ms`, [MAX_MS])).rows[0];
  const s = (ms: unknown) => (ms == null ? null : Math.round(Number(ms) / 100) / 10);
  const studyMs = p.study_ms == null ? null : Number(p.study_ms);
  // 基本概念の項目の記録がまだなければ、研究の照合の中央値で代える（どちらもなければ見積りを出さない）
  const conceptMs = p.concept_ms == null ? studyMs : Number(p.concept_ms);
  const studyItems = p.fields + p.outcomes;
  const estimate = studyMs == null && conceptMs == null ? null
    : (studyItems * (studyMs ?? conceptMs ?? 0) + p.criteria * (conceptMs ?? 0)) / 3_600_000;
  return {
    per_reviewer: per.rows.map((r) => ({ reviewer_id: r.reviewer_id, actions: r.actions, timed: r.timed, median_s: s(r.median_ms), p90_s: s(r.p90_ms) })),
    per_action: act.rows.map((r) => ({ action: r.action, target_kind: r.target_kind, n: r.n, median_s: s(r.median_ms) })),
    per_op: ops.rows.map((r) => ({ op: r.op, label: OP_LABEL[r.op] ?? r.op, submits: r.submits, items: r.items, median_s: s(r.median_ms), per_item_s: s(r.per_item_ms), p90_s: s(r.p90_ms) })),
    pending: { fields: p.fields, outcomes: p.outcomes, criteria: p.criteria, blocking_issues: p.blocking_issues, assets_in_review: p.assets_in_review },
    basis: { study_item_s: s(studyMs), concept_item_s: s(p.concept_ms) },
    estimate_hours: estimate == null ? null : Math.round(estimate * 10) / 10,
  };
}

export function formatMetrics(m: ReviewMetrics): string {
  const L: string[] = [];
  L.push(`残りの照合：研究の項目 ${m.pending.fields}・結果 ${m.pending.outcomes}・基本概念の項目 ${m.pending.criteria}　重大な未確認事項 ${m.pending.blocking_issues}　監修中の資産 ${m.pending.assets_in_review}`);
  L.push(m.estimate_hours == null
    ? '所要時間の見積り：作業台での照合の記録がまだないため出せない'
    : `所要時間の見積り（1件の中央値 × 残り件数）：約 ${m.estimate_hours} 時間（研究 ${m.basis.study_item_s ?? '—'} 秒/件・基本概念 ${m.basis.concept_item_s ?? '記録なし（研究の値で代用）'} 秒/件。目安で、難しい項目ほど長い）`);
  if (m.per_op.length) {
    L.push('', '作業台の操作ごと（直近90日）：送信数・項目数・1回の中央値（秒）・1件あたりの中央値（秒）・90%点（秒）');
    for (const o of m.per_op) L.push(`  ${o.label}  ${o.submits}  ${o.items}  ${o.median_s ?? '—'}  ${o.per_item_s ?? '—'}  ${o.p90_s ?? '—'}`);
  }
  if (m.per_reviewer.length) {
    L.push('', '研究の照合：監修者ごと：記録数・時間を測れた数・中央値（秒）・90%点（秒）');
    for (const r of m.per_reviewer) L.push(`  ${r.reviewer_id}  ${r.actions}  ${r.timed}  ${r.median_s ?? '—'}  ${r.p90_s ?? '—'}`);
    L.push('', '研究の照合：操作ごと：件数・中央値（秒）');
    for (const a of m.per_action) L.push(`  ${a.target_kind}/${a.action}  ${a.n}  ${a.median_s ?? '—'}`);
  }
  return L.join('\n');
}
