/**
 * 書誌カードの確認画面（ADR-0015）。原典（PubMed・DOI）を開いて書誌を照合し、選んだカードをまとめて承認・公開する。
 * 承認は版ごとに記録し（画面で見た版と同じ場合だけ）、最終的な強制は DB（役割・承認・通知の保留）。
 */
import type { CardQueueItem } from '../evidence-card.ts';
import { CARD_CHECKLIST } from '../evidence-card-content.ts';
import { formatPartialDateJa } from '../dates.ts';
import { can, editorialBadge, esc, hidden, lacks, layout, type PageContext } from './render.ts';

function authors(c: CardQueueItem['card']): string {
  const shown = c.authors.slice(0, 3).join(', ');
  const total = c.author_count ?? c.authors.length;
  return total > 3 ? `${shown} ほか（計${total}名）` : shown || '著者情報なし';
}

function biblio(c: CardQueueItem['card']): string {
  const vol = c.volume ? `${c.volume}${c.issue ? `(${c.issue})` : ''}${c.pages ? `:${c.pages}` : ''}` : '';
  return [c.journal ?? c.journal_abbr ?? '雑誌名なし', vol, formatPartialDateJa(c.pub_date)].filter(Boolean).join('　');
}

function row(i: CardQueueItem, selectable: boolean): string {
  const c = i.card;
  const links = i.links.map((l) => `<a href="${esc(l.href)}" target="_blank" rel="noreferrer noopener">${esc(l.label)}</a>`).join('<br>');
  return `<tr id="card-${esc(i.evidence_id)}">
    <td>${selectable ? `<input type="checkbox" name="card" value="${esc(`${i.asset_id}:${i.version_id}`)}" aria-label="${esc(i.evidence_id)} を選ぶ">` : ''}</td>
    <td><a href="/evidence/${esc(i.evidence_id)}">${esc(i.evidence_id)}</a><br><span class="note">第${i.version_no}版</span></td>
    <td><span lang="en">${esc(c.title_original)}</span><br><span class="note">${esc(biblio(c))}</span><br><span class="note">${esc(authors(c))}</span>
      ${c.publication_types.length ? `<br><span class="note">出版種別：${esc(c.publication_types.join('、'))}</span>` : ''}
      ${i.live_differs ? '<br><span class="badge b-warn">公開中の版から書誌が変わりました（承認し直すまで公開版から外れています）</span>' : ''}
      ${i.hold_reason ? `<br><span class="badge b-bad">保留：${esc(i.hold_reason)}</span>` : ''}</td>
    <td>${links || '<span class="note">識別子なし</span>'}</td>
    <td>${esc(i.topic_names.join('、') || '—')}</td>
    <td>${editorialBadge(i.editorial_status)}</td></tr>`;
}

const HEAD = '<thead><tr><th scope="col">選ぶ</th><th scope="col">研究</th><th scope="col">書誌（カードの中身）</th><th scope="col">原典</th><th scope="col">テーマ</th><th scope="col">状態</th></tr></thead>';

export function renderCards(ctx: PageContext, items: CardQueueItem[]): string {
  const waiting = items.filter((i) => i.editorial_status === 'in_review' || i.editorial_status === 'needs_recheck');
  const approved = items.filter((i) => i.editorial_status === 'approved');
  const back = '/cards';
  const approveForm = !can(ctx, 'medical_reviewer') ? lacks('medical_reviewer') : waiting.length ? `<form method="post" action="/action">${hidden(ctx, { op: 'cards_approve', back })}
  <fieldset><legend>承認の確認（選んだカードのすべてに当てはまること）</legend>${CARD_CHECKLIST.map(([k, label]) => `<label><input type="checkbox" name="${k}" value="1" required> ${esc(label)}</label>`).join('')}</fieldset>
  <table>${HEAD}<tbody>${waiting.map((i) => row(i, true)).join('')}</tbody></table>
  ${can(ctx, 'publisher') ? '<label><input type="checkbox" name="publish_now" value="1"> 承認と同時に公開する</label>' : ''}
  <button>選んだカードを承認する</button>
  <p class="note">カードは書誌から機械的に作ったもので、要約・AI の文章は含みません。承認は画面に出した版に結びつき、書誌が後から変わると公開版から外れます（承認し直すまで）。</p></form>` : '<p class="note">確認待ちのカードはありません。</p>';
  const publishForm = !can(ctx, 'publisher') ? lacks('publisher') : approved.length ? `<form method="post" action="/action">${hidden(ctx, { op: 'cards_publish', back })}
  <table>${HEAD}<tbody>${approved.map((i) => row(i, true)).join('')}</tbody></table>
  <button>選んだカードを公開する</button>
  <p class="note">公開の記録は DB が承認と通知を確かめてから作ります。サイトへの反映は、公開用スナップショットを作ってコミットしたときです（npm run snapshot:publish -- --source db）。</p></form>` : '<p class="note">承認済みで未公開のカードはありません。</p>';
  return layout(ctx, '書誌カード', `<p><a href="/">← 一覧</a></p>
<h1>書誌カード</h1>
<p class="note">要約の承認を待たずに、研究の書誌（原題・雑誌・巻号・出版日・著者・識別子・テーマ）を公開版に出すためのカードです（ADR-0015）。原典のリンクを開いて照合し、合っているものを選んで承認します。</p>
<form method="post" action="/action" class="inline">${hidden(ctx, { op: 'cards_sync', back })}<button class="sec">書誌からカードを作り直す</button> <span class="note">新しく取り込んだ研究のカードを作り、書誌が変わったカードを新しい版にします。</span></form>
<h2>確認待ち（${waiting.length}）</h2>${approveForm}
<h2>承認済み・未公開（${approved.length}）</h2>${publishForm}`);
}
