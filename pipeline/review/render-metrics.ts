/**
 * 作業台の「監修の所要時間」画面（/metrics）。残りの照合の量、見積り、操作ごとの所要時間を示す（O02）。
 * 計画と作業台の改善の手がかりで、評価・承認の条件には使わない。
 */
import type { ReviewMetrics } from './metrics.ts';
import { esc, layout, type PageContext } from './render.ts';

const sec = (v: number | null) => (v == null ? '—' : v >= 120 ? `${Math.round(v / 6) / 10} 分` : `${v} 秒`);

export function renderMetrics(ctx: PageContext, m: ReviewMetrics): string {
  const p = m.pending;
  const est = m.estimate_hours == null
    ? '<p class="note">作業台での照合の記録がまだないため、見積りは出せません。照合を始めると、1件あたりの時間が記録されます。</p>'
    : `<p><strong>残りの照合の見積り：約 ${esc(m.estimate_hours)} 時間</strong></p>
<p class="note">1件あたりの中央値 × 残りの件数（研究 ${esc(sec(m.basis.study_item_s))}／件・基準ページ ${m.basis.concept_item_s == null ? '記録なし（研究の値で代用）' : `${esc(sec(m.basis.concept_item_s))}／件`}）。席を外したなどで30分を超えた記録は除いています。難しい項目ほど長くかかる目安です。</p>`;
  const slow = m.per_op.filter((o) => o.submits >= 3).sort((a, b) => (b.per_item_s ?? 0) - (a.per_item_s ?? 0))[0];
  const ops = m.per_op.length
    ? `<table><thead><tr><th>操作</th><th>送信</th><th>項目</th><th>1回（中央値）</th><th>1件あたり（中央値）</th><th>1回（90%点）</th></tr></thead><tbody>${m.per_op.map((o) => `<tr><td>${esc(o.label)}</td><td>${o.submits}</td><td>${o.items}</td><td>${esc(sec(o.median_s))}</td><td>${esc(sec(o.per_item_s))}</td><td>${esc(sec(o.p90_s))}</td></tr>`).join('')}</tbody></table>
${slow ? `<p class="note">1件あたりで最も時間がかかっている操作：${esc(slow.label)}（${esc(sec(slow.per_item_s))}）。手順や画面を減らす候補です。</p>` : ''}`
    : '<p class="note">まだ記録がありません。</p>';
  return layout(ctx, '監修の所要時間', `<p><a href="/">← 一覧</a></p><h1>監修の所要時間</h1>
<p class="note">画面を開いてから記録が済むまでの時間を、送信ごとに記録しています（手元の正本DBだけ。公開版には出ません）。計画と作業台の改善のための目安で、監修の評価や承認の条件には使いません。</p>
<h2>残りの照合</h2>
<p>研究の項目 ${p.fields}・研究の数値 ${p.outcomes}・基準ページの項目 ${p.criteria}／重大な未確認事項 ${p.blocking_issues}・監修中 ${p.assets_in_review}</p>
${est}
<h2>操作ごとの所要時間（直近90日）</h2>
${ops}`);
}
