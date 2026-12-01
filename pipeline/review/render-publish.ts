/**
 * 作業台の「公開版のデータを更新」画面（/publish）。公開中の件数、最後の実行結果、実行の操作、コミットの手順を示す。
 */
import type { PublishPrResult } from './publish-pr.ts';
import { can, esc, hidden, lacks, layout, type PageContext } from './render.ts';

const KIND_JA: Record<string, string> = { evidence_card: '書誌カード', evidence_summary: '研究の要約', article: '記事', concept: '基本概念', topic_page: 'テーマ解説', perspective: '論説' };

export function renderPublish(ctx: PageContext, d: { live: { asset_kind: string; n: number }[]; waiting: number; last: PublishPrResult | null; running: boolean }): string {
  const live = d.live.length ? d.live.map((x) => `${esc(KIND_JA[x.asset_kind] ?? x.asset_kind)} ${x.n}`).join('・') : 'なし';
  const r = d.last;
  const steps = r?.run?.steps ?? [];
  const last = r ? `<h2>最後の実行（${esc((r.run?.started_at ?? new Date().toISOString()).slice(0, 16).replace('T', ' '))} UTC）</h2>
  <p>${r.ok ? `<span class="badge b-ok">${esc(r.message)}</span>` : `<span class="badge b-bad">止まりました</span> ${esc(r.message)}`}</p>
  ${r.prUrl ? `<p><a href="${esc(r.prUrl)}" rel="noreferrer noopener" target="_blank">PR を開く</a>（CI の公開ビルドと漏えい検査が合格してからマージ）</p>` : r.compareUrl ? `<p><a href="${esc(r.compareUrl)}" rel="noreferrer noopener" target="_blank">GitHub で PR を作る</a>（ブランチ ${esc(r.branch ?? '')} は push 済み）</p>` : ''}
  ${steps.map((s) => `<h3>${s.ok ? '✓' : '✗'} ${esc(s.name)}（${Math.round(s.ms / 1000)}秒）</h3><p class="note"><code>${esc(s.command)}</code></p><pre class="note">${esc(s.tail)}</pre>`).join('')}` : '<p class="note">まだ実行していません。</p>';
  return layout(ctx, '公開版のデータを更新', `<p><a href="/">← 一覧</a></p><h1>公開版のデータを更新</h1>
<p>公開中（人の承認を経て公開を記録したもの）：${live}。承認済み・公開待ち ${d.waiting} 件。</p>
<p class="note">公開を記録しただけでは公開版のサイトに出ません。ここで、①前提の確認（未コミットの変更がない・main が最新）、②公開用スナップショットを正本DBから作り直し（承認・公開済みだけを選び、公開ゲートを検査）、③公開ビルドと漏えい検査、④変更があれば publish/&lt;日時&gt; ブランチにコミットして push し、PR を作る、までを順に行います（main へは push しません）。数十秒かかります。PR の CI が合格してからマージするのは本人です。</p>
${d.running ? '<p class="flash">実行中です。終わるまでお待ちください。</p>'
    : !can(ctx, 'publisher') ? lacks('publisher')
      : `<form method="post" action="/action">${hidden(ctx, { op: 'publish_snapshot', back: '/publish' })}<button>承認済みデータから公開用 PR を作る</button></form>`}
${last}`);
}
