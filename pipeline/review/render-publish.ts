/**
 * 作業台の「公開版のデータを更新」画面（/publish）。公開中の件数、最後の実行結果、実行の操作、コミットの手順を示す。
 */
import type { PublishRun } from './publish-run.ts';
import { can, esc, hidden, lacks, layout, type PageContext } from './render.ts';

const KIND_JA: Record<string, string> = { evidence_card: '書誌カード', evidence_summary: '研究の要約', article: '記事', concept: '基本概念', topic_page: 'テーマ解説', perspective: '論説' };

export function renderPublish(ctx: PageContext, d: { live: { asset_kind: string; n: number }[]; waiting: number; last: PublishRun | null; running: boolean }): string {
  const live = d.live.length ? d.live.map((x) => `${esc(KIND_JA[x.asset_kind] ?? x.asset_kind)} ${x.n}`).join('・') : 'なし';
  const last = d.last ? `<h2>最後の実行（${esc(d.last.started_at.slice(0, 16).replace('T', ' '))} UTC）</h2>
  <p>${d.last.ok ? '<span class="badge b-ok">成功：公開用スナップショットを作り直し、公開ビルドと漏えい検査に合格</span>' : '<span class="badge b-bad">失敗：下の出力を確かめてください（公開用スナップショットは、失敗した手順の前の状態のままです）</span>'}</p>
  ${d.last.steps.map((s) => `<h3>${s.ok ? '✓' : '✗'} ${esc(s.name)}（${Math.round(s.ms / 1000)}秒）</h3><p class="note"><code>${esc(s.command)}</code></p><pre class="note">${esc(s.tail)}</pre>`).join('')}
  ${d.last.ok ? (d.last.snapshot_changed === false
    ? '<p class="note">公開用スナップショットに変更はありません（公開中の内容は前回と同じ）。コミットは不要です。</p>'
    : `<h2>次に端末ですること（PR を経て main へ）</h2><pre>git switch -c publish/${esc(d.last.started_at.slice(0, 10))}
git add data/published/public/snapshot.json
git commit -m "公開：公開版のデータを更新"
git push -u origin HEAD</pre><p class="note">GitHub でこのブランチの PR を作り、CI（公開ビルドと漏えい検査）が合格してからマージします。main へ直接 push はしません（AGENTS.md）。main に入ると Netlify が公開版を作り直します。</p>`) : ''}` : '<p class="note">まだ実行していません。</p>';
  return layout(ctx, '公開版のデータを更新', `<p><a href="/">← 一覧</a></p><h1>公開版のデータを更新</h1>
<p>公開中（人の承認を経て公開を記録したもの）：${live}。承認済み・公開待ち ${d.waiting} 件。</p>
<p class="note">公開を記録しただけでは公開版のサイトに出ません。ここで、①公開用スナップショットを正本DBから作り直し（承認・公開済みだけを選び、公開ゲートを検査）、②公開ビルドと漏えい検査を、順に実行します。数十秒かかります。コミットと PR は人が行います。</p>
${d.running ? '<p class="flash">実行中です。終わるまでお待ちください。</p>'
    : !can(ctx, 'publisher') ? lacks('publisher')
      : `<form method="post" action="/action">${hidden(ctx, { op: 'publish_snapshot', back: '/publish' })}<button>公開用スナップショットを作り直し、ビルドと漏えい検査を行う</button></form>`}
${last}`);
}
