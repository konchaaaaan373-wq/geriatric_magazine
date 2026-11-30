/**
 * 監修作業の実測（O02）。作業台の照合・修正の所要時間（verification_events.elapsed_ms。基本概念の項目の照合は対象外）と、残っている照合の量から、
 * 監修にかかる時間を見積もる。見積りは計画のための目安で、評価・承認の条件には使わない。
 */
import type { Db } from '../db.ts';

export interface ReviewMetrics {
  per_reviewer: { reviewer_id: string; actions: number; timed: number; median_s: number | null; p90_s: number | null }[];
  per_action: { action: string; target_kind: string; n: number; median_s: number | null }[];
  pending: { fields: number; outcomes: number; criteria: number; blocking_issues: number; assets_in_review: number };
  estimate_hours: number | null;
}

/** 長すぎる記録（席を外した等）は見積りから外す */
const MAX_MS = 30 * 60 * 1000;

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
  const p = (await db.query(`
    SELECT (SELECT count(*) FROM study_fields WHERE verified_by IS NULL)::int AS fields,
           (SELECT count(*) FROM outcomes WHERE verified_by IS NULL)::int AS outcomes,
           (SELECT count(*) FROM editorial_assets a, concept_blockers(a.asset_id, a.current_version_id) b
             WHERE a.asset_kind='concept' AND a.editorial_status NOT IN ('archived','excluded') AND b.kind='item_unverified')::int AS criteria,
           (SELECT count(*) FROM review_issues WHERE status='open' AND severity='blocking')::int AS blocking_issues,
           (SELECT count(*) FROM editorial_assets WHERE editorial_status='in_review')::int AS assets_in_review,
           (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY elapsed_ms) FROM verification_events WHERE elapsed_ms <= $1) AS median_ms`, [MAX_MS])).rows[0];
  const s = (ms: unknown) => (ms == null ? null : Math.round(Number(ms) / 100) / 10);
  const items = p.fields + p.outcomes + p.criteria;
  return {
    per_reviewer: per.rows.map((r) => ({ reviewer_id: r.reviewer_id, actions: r.actions, timed: r.timed, median_s: s(r.median_ms), p90_s: s(r.p90_ms) })),
    per_action: act.rows.map((r) => ({ action: r.action, target_kind: r.target_kind, n: r.n, median_s: s(r.median_ms) })),
    pending: { fields: p.fields, outcomes: p.outcomes, criteria: p.criteria, blocking_issues: p.blocking_issues, assets_in_review: p.assets_in_review },
    estimate_hours: p.median_ms == null ? null : Math.round((items * Number(p.median_ms)) / 360000) / 10,
  };
}

export function formatMetrics(m: ReviewMetrics): string {
  const L: string[] = [];
  L.push(`残りの照合：研究の項目 ${m.pending.fields}・結果 ${m.pending.outcomes}・基本概念の項目 ${m.pending.criteria}　重大な未確認事項 ${m.pending.blocking_issues}　監修中の資産 ${m.pending.assets_in_review}`);
  L.push(m.estimate_hours == null
    ? '所要時間の見積り：作業台での照合の記録がまだないため出せない'
    : `所要時間の見積り（照合1件の中央値 × 残り件数）：約 ${m.estimate_hours} 時間（目安。難しい項目ほど長い）`);
  if (m.per_reviewer.length) {
    L.push('', '監修者ごと：記録数・時間を測れた数・中央値（秒）・90%点（秒）');
    for (const r of m.per_reviewer) L.push(`  ${r.reviewer_id}  ${r.actions}  ${r.timed}  ${r.median_s ?? '—'}  ${r.p90_s ?? '—'}`);
    L.push('', '操作ごと：件数・中央値（秒）');
    for (const a of m.per_action) L.push(`  ${a.target_kind}/${a.action}  ${a.n}  ${a.median_s ?? '—'}`);
  }
  return L.join('\n');
}
