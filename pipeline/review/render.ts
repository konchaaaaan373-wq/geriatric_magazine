/**
 * 監修作業台の HTML。JavaScript を使わず、フォームの送信だけで操作する（キーボードだけで使える・CSP で script を禁止）。
 * 原著の本文は保存・表示しない（権利の確認前）。該当箇所は位置とリンクで示し、監修者が原著を開いて照合する。
 */
import { DATA_STATUS_LABEL, EDITORIAL_LABEL, FIELD_LABEL, formatEstimate, type IntervalLike } from '../../src/lib/labels.ts';
import type { DataStatus, EditorialStatus } from '../types.ts';
import { CHECKLIST } from './actions.ts';
import type { ConceptQueueRow } from '../concept/review.ts';
// 基本概念の表は概念側で描く（render-concept.ts も本ファイルの部品を使う。呼び出し時にだけ参照するので循環は問題にならない）
import { renderConceptQueueTable } from './render-concept.ts';
import type { AssetDetail, EvidenceDetail, FieldRow, IssueRow, OutcomeRow, ParagraphView, QueueAsset, QueueEvidence, VersionDiff } from './model.ts';
import { diffSummary, type CharOp } from './diff.ts';
import type { IntegrityItem } from '../integrity.ts';
import type { TokenMatch } from './numbers.ts';

export interface PageContext { reviewerId: string; reviewerName: string; roles?: string[]; csrf: string; flash?: { kind: 'ok' | 'error'; text: string } | null }

const ROLE_JA: Record<string, string> = { verifier: '原文照合', medical_reviewer: '医学監修', rights_reviewer: '利用条件', publisher: '公開', adjudicator: '裁定' };
/** 画面に操作を出すか（最終的な強制は DB。役割の一覧がない文脈では出す） */
export const can = (ctx: PageContext, role: string) => !ctx.roles || ctx.roles.includes(role);
/** いずれかの役割があれば出す。空の配列は「何かの役割を持っていること」（起票など） */
export const canAny = (ctx: PageContext, roles: readonly string[]) => !ctx.roles || (roles.length ? roles.some((r) => ctx.roles!.includes(r)) : ctx.roles.length > 0);
export const lacks = (role: string | readonly string[]) => {
  const rs = typeof role === 'string' ? [role] : role;
  return `<p class="note">この操作には${rs.length ? rs.map((r) => `「${ROLE_JA[r] ?? r}」`).join('か') : 'いずれか'}の役割が必要です。</p>`;
};
/** 未確認事項の解決は照合か医学監修の役割（DB：review_issues.resolved_by。ADR-0014） */
const RESOLVE_ROLES = ['verifier', 'medical_reviewer'] as const;

export const esc = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const STYLE = `
:root{--fg:#1d1d1f;--muted:#5b5b62;--line:#d7d7dc;--bg:#fafafa;--card:#fff;--ok:#1d6b3a;--okbg:#e6f4ea;--warn:#8a4b00;--warnbg:#fff1dc;--bad:#a1121c;--badbg:#fde8ea;--accent:#1f4e8c}
*{box-sizing:border-box}body{overflow-wrap:anywhere;margin:0;font:15px/1.65 system-ui,-apple-system,"Hiragino Sans","Noto Sans JP",sans-serif;color:var(--fg);background:var(--bg)}
a{color:var(--accent)}header.top{background:#16243a;color:#fff;padding:.6rem 1rem;display:flex;gap:1rem;flex-wrap:wrap;align-items:baseline}
header.top a{color:#fff}header.top .who{margin-left:auto;font-size:.9em;opacity:.9}
main{max-width:1440px;margin:0 auto;padding:1rem}h1{font-size:1.35rem;margin:.4rem 0}h2{font-size:1.1rem;margin:1.6rem 0 .6rem;border-bottom:1px solid var(--line);padding-bottom:.2rem}h3{font-size:1rem;margin:.2rem 0}
.flash{padding:.6rem .8rem;border-radius:6px;margin:.6rem 0}.flash.ok{background:var(--okbg)}.flash.error{background:var(--badbg);color:var(--bad)}
.note{color:var(--muted);font-size:.92em}.badge{display:inline-block;padding:0 .45em;border-radius:4px;font-size:.85em;border:1px solid currentColor;white-space:nowrap}
.b-ok{color:var(--ok);background:var(--okbg)}.b-warn{color:var(--warn);background:var(--warnbg)}.b-bad{color:var(--bad);background:var(--badbg)}.b-n{color:var(--muted)}
table{border-collapse:collapse;width:100%;background:var(--card)}th,td{border:1px solid var(--line);padding:.35rem .5rem;text-align:left;vertical-align:top}th{background:#f0f0f3;font-weight:600}
.row3{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.25fr) minmax(0,1fr);gap:0;background:var(--card);border:1px solid var(--line);border-radius:8px;margin:.8rem 0;overflow:hidden}
.row3>div{padding:.7rem .8rem;border-left:1px solid var(--line)}.row3>div:first-child{border-left:0}.row3 .lbl{font-size:.8em;color:var(--muted);font-weight:600;letter-spacing:.02em;margin-bottom:.2rem}
@media (max-width:900px){.row3{grid-template-columns:1fr}.row3>div{border-left:0;border-top:1px solid var(--line)}.row3>div:first-child{border-top:0}}
.est{font-size:1.15em;font-weight:600;font-variant-numeric:tabular-nums}
form.inline{display:inline}form{margin:.35rem 0}label{display:block;font-size:.9em;margin:.25rem 0}
input[type=text],input[type=url],input[type=number],textarea,select{font:inherit;padding:.3rem .4rem;border:1px solid #9a9aa3;border-radius:4px;width:100%;max-width:100%}
textarea{min-height:6rem}button{font:inherit;padding:.3rem .8rem;border-radius:5px;border:1px solid #2f3b52;background:#2f3b52;color:#fff;cursor:pointer}
button.sec{background:#fff;color:#2f3b52}button.danger{background:var(--bad);border-color:var(--bad)}
:focus-visible{outline:3px solid #f5b400;outline-offset:2px}details{margin:.35rem 0}summary{cursor:pointer;color:var(--accent)}
.grid2{display:grid;grid-template-columns:repeat(auto-fill,minmax(9rem,1fr));gap:.4rem}
mark{padding:0 .1em;border-radius:3px}mark.n-verified{background:var(--okbg);outline:1px solid var(--ok)}mark.n-unverified{background:var(--warnbg);outline:1px solid var(--warn)}mark.n-unmatched{background:var(--badbg);outline:1px solid var(--bad)}
.para{white-space:pre-wrap}.issue{border-left:4px solid var(--line);padding:.4rem .7rem;margin:.5rem 0;background:var(--card)}.issue.blocking{border-color:var(--bad)}.issue.advisory{border-color:var(--warn)}.issue.closed{background:#f4f4f6}
del{background:var(--badbg);color:var(--bad);text-decoration:line-through}ins{background:var(--okbg);color:var(--ok);text-decoration:none;border-bottom:2px solid var(--ok)}
.diff{list-style:none;padding:0}.diff li{padding:.35rem .6rem;border-left:4px solid var(--line);margin:.25rem 0;background:var(--card)}.diff li.add{border-color:var(--ok)}.diff li.del{border-color:var(--bad)}.diff li.change{border-color:var(--warn)}.diff li.gap{color:var(--muted);background:none}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}.legend>span{margin-right:1rem}.counts{font-variant-numeric:tabular-nums}
`;

export function layout(ctx: PageContext, title: string, body: string): string {
  const flash = ctx.flash ? `<p class="flash ${ctx.flash.kind}" role="${ctx.flash.kind === 'error' ? 'alert' : 'status'}">${esc(ctx.flash.text)}</p>` : '';
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>${esc(title)}｜監修作業台</title><style>${STYLE}</style></head>
<body><header class="top"><strong><a href="/" accesskey="h">監修作業台</a></strong><span>老年医学マガジン（手元専用・公開しない）</span><a href="/publish">公開版のデータを更新</a><a href="/metrics">監修の所要時間</a>
<span class="who">監修者：${esc(ctx.reviewerName)}（${esc(ctx.reviewerId)}）${ctx.roles ? `・役割：${esc(ctx.roles.map((x) => ROLE_JA[x] ?? x).join('・') || 'なし')}` : ''}</span></header><main>${flash}${body}</main></body></html>`;
}

// opened：画面を描いた時刻。照合の所要時間の実測に使う（O02）
export const hidden = (ctx: PageContext, fields: Record<string, string | number>) =>
  `<input type="hidden" name="csrf" value="${esc(ctx.csrf)}"><input type="hidden" name="opened" value="${Date.now()}">` + Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('');

function statusBadge(verifiedBy: string | null, dataStatus: string): string {
  if (verifiedBy) return `<span class="badge b-ok">照合済み</span>`;
  if (dataStatus === 'not_verified') return `<span class="badge b-warn">未照合</span>`;
  return `<span class="badge b-n">${esc(DATA_STATUS_LABEL[dataStatus as DataStatus] ?? dataStatus)}</span>`;
}

export function editorialBadge(s: string): string {
  const tone = s === 'approved' || s === 'published' ? 'b-ok' : s === 'changes_requested' || s === 'needs_recheck' ? 'b-bad' : s === 'in_review' ? 'b-warn' : 'b-n';
  return `<span class="badge ${tone}">${esc(EDITORIAL_LABEL[s as EditorialStatus] ?? s)}</span>`;
}

function estimate(o: OutcomeRow): string {
  return formatEstimate({ ...o, ci_sided: o.ci_sided as IntervalLike['ci_sided'] }) ?? '値なし';
}

/** 本文の数値に、照合状態の印を付ける */
export function markNumbers(text: string, numbers: TokenMatch[]): string {
  let out = '';
  let pos = 0;
  for (const n of [...numbers].sort((a, b) => a.token.start - b.token.start)) {
    out += esc(text.slice(pos, n.token.start));
    const title = n.status === 'unmatched' ? '根拠の研究に同じ値が見当たらない' : n.matches.map((m) => `${m.label}${m.verified ? '（照合済み）' : '（未照合）'}`).join(' / ');
    const word = n.status === 'verified' ? '照合済み' : n.status === 'unverified' ? '未照合' : '根拠なし';
    out += `<mark class="n-${n.status}" title="${esc(title)}">${esc(n.token.raw)}<span class="sr-only">（${word}）</span></mark>`;
    pos = n.token.start + n.token.raw.length;
  }
  return out + esc(text.slice(pos));
}

const LEGEND = `<p class="legend note"><span><mark class="n-verified">0.93</mark> 照合済みの値と一致</span><span><mark class="n-unverified">0.76</mark> 一致するが未照合</span><span><mark class="n-unmatched">564</mark> 根拠に見当たらない</span></p>`;

// ------------------------------------------------------------------
/** すべて照合済みで重大な未確認事項（研究・要約）がなく、要約が未承認の研究は「承認できる」 */
export const readyToApprove = (e: QueueEvidence) => e.outcomes_verified === e.outcomes && e.fields_verified === e.fields && e.fields > 0 && !e.blocking && !e.summary_blocking
  && !!e.summary_status && ['draft', 'in_review', 'changes_requested', 'needs_recheck'].includes(e.summary_status);
/** 一覧の順番：承認できる研究を先頭に（研究の画面の「次の研究へ」も同じ順番） */
export const queueOrder = (xs: QueueEvidence[]) => [...xs].sort((a, b) => Number(readyToApprove(b)) - Number(readyToApprove(a)));

export function renderQueue(ctx: PageContext, q: { evidence: QueueEvidence[]; assets: QueueAsset[]; concepts?: ConceptQueueRow[]; cardsWaiting?: number }): string {
  const evidence = queueOrder(q.evidence);
  const ev = evidence.map((e) => `<tr><td><a href="/evidence/${esc(e.evidence_id)}">${esc(e.evidence_id)}</a>${readyToApprove(e) ? ' <span class="badge b-ok">承認できる</span>' : ''}<br><span class="note">PMID ${esc(e.pmid ?? '—')}</span></td>
    <td>${esc(e.title)}</td><td class="counts">${e.outcomes_verified}/${e.outcomes}</td><td class="counts">${e.fields_verified}/${e.fields}</td>
    <td>${e.blocking ? `<span class="badge b-bad">重大 ${e.blocking}</span> ` : ''}${e.advisory ? `<span class="badge b-warn">注意 ${e.advisory}</span>` : ''}${!e.blocking && !e.advisory ? '—' : ''}</td>
    <td>${e.summary_status ? editorialBadge(e.summary_status) : '—'}</td></tr>`).join('');
  const as = q.assets.map((a) => `<tr><td><a href="/asset/${esc(a.asset_id)}">${esc(a.title)}</a><br><span class="note">${esc(a.asset_id)}</span></td>
    <td>${a.asset_kind === 'article' ? '記事' : '要約'}・${a.audience === 'public' ? '一般向け' : '医療者向け'}</td><td>${editorialBadge(a.editorial_status)}</td>
    <td>第${a.version_no}版（${a.created_by_kind === 'ai' ? 'AI下書き' : '人が編集'}）</td><td class="counts">${a.evidence}</td>
    <td>${a.blocking ? `<span class="badge b-bad">重大 ${a.blocking}</span> ` : ''}${a.advisory ? `<span class="badge b-warn">注意 ${a.advisory}</span>` : ''}${!a.blocking && !a.advisory ? '—' : ''}</td></tr>`).join('');
  return layout(ctx, '一覧', `<h1>監修の一覧</h1>
<p><a href="/cards">書誌カードを確認する（確認待ち・未公開 ${q.cardsWaiting ?? 0}）</a>：要約を待たずに、書誌を照合して研究を公開版に出す（ADR-0015）</p>
<p><a href="/integrity">訂正・撤回・懸念表明の通知を裁定する</a></p>
<p class="note">キーボード：h 一覧へ・n 次の研究へ・v チェックしたものをまとめて照合・s 監修に提出（Mac は Control+Option+キー、Windows・Linux の Chrome は Alt+キー）。承認と公開にはキーを割り当てていません。</p>
<p class="note">手順：①研究ごとに数値と項目を原著で照合・修正する → ②記事を開き、本文の数値が照合済みの値と一致するか確かめて直す → ③未確認事項を解決する → ④チェックリストを確認して承認する。公開は承認の後の別の操作（基本概念は各ページの「公開」、研究紹介・記事は端末の <code>npm run review -- publish</code>）。</p>
<h2>基本概念（定義・診断基準）（${(q.concepts ?? []).length}）</h2>${renderConceptQueueTable(q.concepts ?? [])}
<h2>記事・要約（${q.assets.length}）</h2><table><thead><tr><th scope="col">題名</th><th scope="col">種類</th><th scope="col">状態</th><th scope="col">版</th><th scope="col">根拠</th><th scope="col">未確認事項</th></tr></thead><tbody>${as}</tbody></table>
<h2>研究（${q.evidence.length}）</h2><table><thead><tr><th scope="col">ID</th><th scope="col">題名</th><th scope="col">結果 照合/全数</th><th scope="col">項目 照合/全数</th><th scope="col">未確認事項</th><th scope="col">要約</th></tr></thead><tbody>${ev}</tbody></table>`);
}

// ------------------------------------------------------------------
export function issueBlock(ctx: PageContext, i: IssueRow, back: string): string {
  const closed = i.status !== 'open';
  const origin = i.origin === 'work_quality_review' ? 'Work の自己検証' : i.origin === 'auto_check' ? '自動照合' : `監修者 ${i.raised_by ?? ''}`;
  const links = i.source_urls.map((u) => `<a href="${esc(u)}" rel="noreferrer noopener" target="_blank">${esc(u)}</a>`).join('<br>');
  const form = closed || i.origin === 'auto_check' ? '' : !canAny(ctx, RESOLVE_ROLES) ? lacks(RESOLVE_ROLES) : `<details><summary>解決する</summary><form method="post" action="/action">${hidden(ctx, { op: 'resolve_issue', issue_id: i.issue_id, back })}
    <label>解決の内容（何を確認し、どう直したか）<textarea name="resolution" required></textarea></label>
    <label><input type="radio" name="status" value="resolved" checked> 解決した</label><label><input type="radio" name="status" value="wont_fix"> 対応しない（理由を書く）</label>
    <button>記録する</button></form></details>`;
  return `<div class="issue ${i.severity}${closed ? ' closed' : ''}"><h3>${i.severity === 'blocking' ? '<span class="badge b-bad">重大</span>' : '<span class="badge b-warn">注意</span>'} ${esc(i.summary)}
    ${closed ? `<span class="badge b-ok">${i.status === 'resolved' ? '解決' : '対応しない'}</span>` : ''}</h3>
    ${i.detail ? `<p>${esc(i.detail)}</p>` : ''}${i.locator ? `<p class="note">位置：${esc(i.locator)}</p>` : ''}${links ? `<p class="note">${links}</p>` : ''}
    <p class="note">起票：${esc(origin)}・${esc(i.category)}${i.asset_id ? `・${i.asset_id.startsWith('concept-') ? `基本概念 <a href="/concept/${esc(i.asset_id)}">` : `記事 <a href="/asset/${esc(i.asset_id)}">`}${esc(i.asset_id)}</a>` : ''}${closed ? `・${esc(i.resolved_by ?? '自動')}：${esc(i.resolution)}` : ''}</p>${form}</div>`;
}

export function raiseForm(ctx: PageContext, target: { evidence_id?: string; asset_id?: string }, back: string): string {
  if (!canAny(ctx, [])) return lacks([]); // 起票は役割のある人なら誰でも（DB：review_issues.raised_by）
  return `<details><summary>未確認事項を起票する</summary><form method="post" action="/action">${hidden(ctx, { op: 'raise_issue', back, ...(target.evidence_id ? { evidence_id: target.evidence_id } : {}), ...(target.asset_id ? { asset_id: target.asset_id } : {}) })}
    <label>要旨<input type="text" name="summary" required></label><label>詳細<textarea name="detail"></textarea></label>
    <label>原著の URL<input type="url" name="source_url" placeholder="https://"></label><label>位置（例：Results, Table 2）<input type="text" name="locator"></label>
    <label>重さ <select name="severity"><option value="blocking">重大（解決するまで承認できない）</option><option value="advisory">注意</option></select></label>
    <button>起票する</button></form></details>`;
}

function outcomeForms(ctx: PageContext, o: OutcomeRow, back: string): string {
  if (!can(ctx, 'verifier')) return lacks('verifier');
  const h = { outcome_id: o.outcome_id, expected: o.row_hash, back };
  const pick = !o.verified_by && o.value != null ? pickBox(`outcome:${o.outcome_id}:${o.row_hash}`) : '';
  const src = o.locator?.source_url ?? '';
  const sec = o.locator?.section ?? '';
  const num = (name: string, v: number | null, label: string, step = 'any') => `<label>${label}<input type="number" step="${step}" name="${name}" value="${v ?? ''}"></label>`;
  const verify = o.verified_by ? '' : o.value != null ? `${pick}<form method="post" action="/action">${hidden(ctx, { op: 'verify_outcome', ...h })}
      ${o.locator && Object.keys(o.locator).length > 0
        ? `<input type="hidden" name="source_url" value="${esc(src)}"><input type="hidden" name="locator" value="${esc(sec)}">`
        : `<label>照合した原著の URL<input type="url" name="source_url" value="${esc(src)}"></label><label>照合した位置（必須。例：Results, Table 3）<input type="text" name="locator" required></label>`}
      <button>原著と一致：照合済みにする</button></form>` : '';
  return `${verify}
  <details><summary>原著に合わせて修正する</summary><form method="post" action="/action">${hidden(ctx, { op: 'correct_outcome', ...h })}
    <div class="grid2">${num('value', o.value, '値')}${num('ci_low', o.ci_low, '区間下限')}${num('ci_high', o.ci_high, '区間上限')}${num('ci_level', o.ci_level, '信頼水準（0.95 など）')}</div>
    <div class="grid2"><label>区間の種類<select name="ci_sided">${['two_sided', 'lower_one_sided', 'upper_one_sided'].map((s) => `<option value="${s}"${o.ci_sided === s ? ' selected' : ''}>${s === 'two_sided' ? '両側' : s === 'lower_one_sided' ? '片側（下限）' : '片側（上限）'}</option>`).join('')}</select></label>
    <label><input type="checkbox" name="ci_lower_unbounded" value="1"${o.ci_lower_unbounded ? ' checked' : ''}> 下限は −∞</label><label><input type="checkbox" name="ci_upper_unbounded" value="1"${o.ci_upper_unbounded ? ' checked' : ''}> 上限は ∞</label>
    <label>単位<input type="text" name="unit" value="${esc(o.unit ?? '')}"></label></div>
    <label>対象・分母<input type="text" name="population" value="${esc(o.population ?? '')}"></label>
    <label>比較<input type="text" name="comparison" value="${esc(o.comparison ?? '')}"></label><label>時点<input type="text" name="timepoint" value="${esc(o.timepoint ?? '')}"></label>
    <label>照合した原著の URL（必須）<input type="url" name="source_url" required value="${esc(src)}"></label>
    <label>照合した位置（必須。例：Results, Table 3）<input type="text" name="locator" required value=""></label>
    <label>メモ<input type="text" name="note"></label><button>修正して照合済みにする</button></form></details>
  ${o.verified_by ? `<details><summary>照合を取り消す</summary><form method="post" action="/action">${hidden(ctx, { op: 'unverify_outcome', ...h })}<label>理由<input type="text" name="note" required></label><button class="danger">取り消す</button></form></details>` : `<details><summary>原著に報告がない</summary><form method="post" action="/action">${hidden(ctx, { op: 'not_reported_outcome', ...h })}
    <label>確認した範囲（必須）<input type="text" name="note" required></label><label>原著の URL<input type="url" name="source_url" value="${esc(src)}"></label><button class="sec">報告なしとして記録する</button></form></details>`}`;
}

function addOutcomeForm(ctx: PageContext, evidenceId: string, back: string): string {
  if (!can(ctx, 'verifier')) return '';
  return `<details><summary>原著にある結果を追加する</summary><form method="post" action="/action">${hidden(ctx, { op: 'add_outcome', evidence_id: evidenceId, back })}
    <label>結果の名前（必須）<input type="text" name="name" required></label>
    <div class="grid2"><label>指標<select name="measure"><option value="">（なし）</option>${['RR', 'OR', 'HR', 'RD', 'MD', 'SMD', 'IRR', 'NNT', 'proportion', 'other'].map((m) => `<option>${m}</option>`).join('')}</select></label>
    <label>値（必須）<input type="number" step="any" name="value" required></label><label>区間下限<input type="number" step="any" name="ci_low"></label>
    <label>区間上限<input type="number" step="any" name="ci_high"></label><label>信頼水準<input type="number" step="any" name="ci_level" value="0.95"></label><label>単位<input type="text" name="unit"></label></div>
    <label>対象・分母<input type="text" name="population"></label><label>比較<input type="text" name="comparison"></label><label>時点<input type="text" name="timepoint"></label>
    <label>照合した原著の URL（必須）<input type="url" name="source_url" required></label><label>照合した位置（必須）<input type="text" name="locator" required></label>
    <button>追加して照合済みにする</button></form></details>`;
}

function fieldValueText(v: unknown): string {
  return typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v, null, 1);
}

/** まとめて照合するフォーム（id="bulk-verify"）に、行の外から加わるチェックボックス（HTML の form 属性） */
const pickBox = (value: string) => `<label class="note"><input type="checkbox" form="bulk-verify" name="item" value="${esc(value)}"> まとめて照合に含める</label>`;

function fieldRow(ctx: PageContext, f: FieldRow, back: string): string {
  const h = { evidence_id: f.evidence_id, field_key: f.field_key, expected: f.row_hash, back };
  return `<tr><th scope="row">${esc(FIELD_LABEL[f.field_key] ?? f.field_key)}<br><span class="note">${f.statement_kind === 'interpretation' ? '解釈' : '事実'}</span></th>
    <td class="para">${esc(fieldValueText(f.value))}</td><td>${statusBadge(f.verified_by, f.data_status)}${f.verified_by ? `<br><span class="note">${esc(f.verified_by)}</span>` : ''}</td>
    <td>${!can(ctx, 'verifier') ? lacks('verifier') : `${f.verified_by || f.value == null ? '' : pickBox(`field:${f.field_key}:${f.row_hash}`)}${f.verified_by ? '' : `<form method="post" action="/action">${hidden(ctx, { op: 'verify_field', ...h })}${f.statement_kind === 'fact' && !(f.locator && Object.keys(f.locator).length > 0) ? `<label>照合した位置（必須。例：Methods）<input type="text" name="locator" required></label><label>原著の URL<input type="url" name="source_url"></label>` : ''}<button class="sec">一致：照合済み</button></form>`}
    <details><summary>修正する</summary><form method="post" action="/action">${hidden(ctx, { op: 'correct_field', ...h, json: typeof f.value === 'string' ? 0 : 1 })}
      <label>値${typeof f.value === 'string' ? '' : '（JSON）'}<textarea name="value" required>${esc(fieldValueText(f.value))}</textarea></label>
      <label>原著の URL（必須）<input type="url" name="source_url" required value="${esc(f.locator?.source_url ?? '')}"></label>
      <label>位置（必須）<input type="text" name="locator" required></label><button>修正して照合済みにする</button></form></details>`}</td></tr>`;
}

export function renderEvidence(ctx: PageContext, d: EvidenceDetail, nav: { next?: string | null } = {}): string {
  const back = `/evidence/${d.header.evidence_id}`;
  const ids = d.header.identifiers.map((i) => (i.url ? `<a href="${esc(i.url)}" rel="noreferrer noopener" target="_blank">${esc(i.type.toUpperCase())} ${esc(i.value)}</a>` : `${esc(i.type)} ${esc(i.value)}`)).join('・');
  const mentions = (o: OutcomeRow) => d.citing.flatMap((c) => c.paragraphs.filter((p) => p.numbers.some((n) => n.matches.some((m) => m.outcomeId === o.outcome_id))).map((p) => ({ c, p })));
  const rows = d.outcomes.map((o) => {
    const m = mentions(o);
    return `<section class="row3" aria-labelledby="o${o.outcome_id}">
      <div><div class="lbl">原著の該当箇所</div><p>${esc(o.locator?.section ?? '位置の記録なし')}</p>
        ${o.locator?.source_url ? `<p><a href="${esc(o.locator.source_url)}" rel="noreferrer noopener" target="_blank">原著を開く</a></p>` : ''}
        ${o.locator?.note ? `<p class="note">抽出時のメモ：${esc(o.locator.note)}</p>` : ''}</div>
      <div><div class="lbl">抽出値 ${statusBadge(o.verified_by, o.data_status)}</div><h3 id="o${o.outcome_id}">${esc(o.name)}</h3>
        <p class="est">${esc(estimate(o))}</p>
        <p class="note">${o.comparison ? `比較：${esc(o.comparison)}<br>` : ''}${o.population ? `対象・分母：${esc(o.population)}<br>` : ''}${o.timepoint ? `時点：${esc(o.timepoint)}<br>` : ''}抽出：${esc(o.extracted_by_kind ?? '—')}${o.verified_by ? `・照合：${esc(o.verified_by)}` : ''}</p>
        ${outcomeForms(ctx, o, back)}</div>
      <div><div class="lbl">本文での記述（${m.length}）</div>${m.length ? m.map(({ c, p }) => `<p class="para">${markNumbers(p.text, p.numbers)}</p><p class="note"><a href="/asset/${esc(c.asset.asset_id)}">${esc(c.asset.title)}</a>（${esc(p.section || '本文')}）</p>`).join('') : '<p class="note">この値を使っている本文はありません。</p>'}</div>
    </section>`;
  }).join('');
  const open = d.issues.filter((i) => i.status === 'open');
  const closed = d.issues.filter((i) => i.status !== 'open');
  const hist = d.history.map((h) => `<tr><td>${esc(h.created_at.slice(0, 16).replace('T', ' '))}</td><td>${esc(h.reviewer_id)}</td><td>${esc(h.action)}</td><td>${esc(h.outcome_id ?? h.field_key)}</td><td>${esc(h.locator ?? '')}</td><td>${esc(h.note ?? '')}</td></tr>`).join('');
  return layout(ctx, d.header.evidence_id, `<p><a href="/">← 一覧</a>${nav.next ? `　<a accesskey="n" href="/evidence/${esc(nav.next)}">次の研究へ（${esc(nav.next)}）→</a>` : ''}</p>
<h1>${esc(d.header.title_ja ?? d.header.title_original)}</h1><p class="note">${esc(d.header.title_original)}<br>${esc(d.header.journal ?? '')} ${esc(d.header.pub_year ?? '')}・${esc(d.header.evidence_id)}・${ids}</p>
<h2>未確認事項（未解決 ${open.length}）</h2>${open.map((i) => issueBlock(ctx, i, back)).join('') || '<p class="note">未解決の事項はありません。</p>'}${raiseForm(ctx, { evidence_id: d.header.evidence_id }, back)}
<h2>結果の数値（照合済み ${d.outcomes.filter((o) => o.verified_by).length}/${d.outcomes.length}）</h2>${LEGEND}${rows || '<p>結果の記録はありません。</p>'}
${addOutcomeForm(ctx, d.header.evidence_id, back)}
<h2>構造化項目（照合済み ${d.fields.filter((f) => f.verified_by).length}/${d.fields.length}）</h2>
<table><thead><tr><th scope="col">項目</th><th scope="col">値</th><th scope="col">状態</th><th scope="col">操作</th></tr></thead><tbody>${d.fields.map((f) => fieldRow(ctx, f, back)).join('')}</tbody></table>
${can(ctx, 'verifier') && (d.fields.some((f) => !f.verified_by && f.value != null) || d.outcomes.some((o) => !o.verified_by && o.value != null)) ? `<form id="bulk-verify" method="post" action="/action">${hidden(ctx, { op: 'verify_many', evidence_id: d.header.evidence_id, back })}
  <h3>まとめて照合する</h3><p class="note">原著で一致を確かめた項目・数値に「まとめて照合に含める」を付けてから押します。画面を開いた後に変わったものは記録しません。位置の記録がない事実・数値には、下の位置を使います。</p>
  <label>照合した位置（任意。例：Abstract / Results）<input type="text" name="locator"></label><label>原著の URL（任意）<input type="url" name="source_url"></label>
  <button accesskey="v">選んだ項目・数値を照合済みにする</button></form>` : ''}
${closed.length ? `<h2>解決済みの事項（${closed.length}）</h2>${closed.map((i) => issueBlock(ctx, i, back)).join('')}` : ''}
<h2>照合・修正の記録</h2>${hist ? `<table><thead><tr><th scope="col">日時(UTC)</th><th scope="col">監修者</th><th scope="col">操作</th><th scope="col">対象</th><th scope="col">位置</th><th scope="col">メモ</th></tr></thead><tbody>${hist}</tbody></table>` : '<p class="note">まだ記録はありません。</p>'}`);
}

// ------------------------------------------------------------------
/** 記事の構造の編集フォーム（1回の送信で人の新しい版を1つ作る。承認は失効する） */
const editForm = (ctx: PageContext, d: AssetDetail, fields: Record<string, string | number>, inner: string, button: string, cls = 'sec') =>
  `<form method="post" action="/action" class="inline">${hidden(ctx, { op: 'article_edit', asset_id: d.header.asset_id, version_no: d.header.version_no, back: `/asset/${d.header.asset_id}`, ...fields })}${inner}<button class="${cls}">${button}</button></form>`;

function paraOps(ctx: PageContext, d: AssetDetail, p: ParagraphView): string {
  const at = { s: p.sectionIndex, b: p.blockIndex };
  return `<div class="para-ops">${editForm(ctx, d, { kind: 'move_paragraph', ...at, p: p.paragraphIndex, dir: 'up' }, '', '↑ 上へ')}${editForm(ctx, d, { kind: 'move_paragraph', ...at, p: p.paragraphIndex, dir: 'down' }, '', '↓ 下へ')}
    <details><summary>この後に段落を追加</summary>${editForm(ctx, d, { kind: 'insert_paragraph', ...at, after: p.paragraphIndex }, '<label>新しい段落<textarea name="text" required></textarea></label><label>理由<input type="text" name="note"></label>', '追加して新しい版にする', '')}</details>
    <details><summary>この段落を削除</summary>${editForm(ctx, d, { kind: 'delete_paragraph', ...at, p: p.paragraphIndex }, '<label>理由（必須）<input type="text" name="note" required></label>', '削除して新しい版にする', 'danger')}</details></div>`;
}

/** 題・リード・節の構成（見出しの変更、節の追加・削除・並べ替え） */
function structurePanel(ctx: PageContext, d: AssetDetail): string {
  const sections = [...new Map(d.paragraphs.map((p) => [p.sectionIndex, p.section])).entries()].sort((a, b) => a[0] - b[0]);
  return `<details class="structure"><summary>記事の構成を編集する（題・リード・節の見出し・節の追加・削除・並べ替え）</summary>
    ${editForm(ctx, d, { kind: 'edit_title' }, `<label>題<input type="text" name="title" required value="${esc(d.header.title)}"></label><label>リード<textarea name="dek">${esc(d.header.dek ?? '')}</textarea></label>`, '題・リードを保存', '')}
    <ol>${sections.map(([si, heading]) => `<li><strong>${esc(heading || '（見出しなし）')}</strong>
      ${editForm(ctx, d, { kind: 'move_section', s: si, dir: 'up' }, '', '↑')}${editForm(ctx, d, { kind: 'move_section', s: si, dir: 'down' }, '', '↓')}
      <details><summary>見出しを変える</summary>${editForm(ctx, d, { kind: 'edit_heading', s: si }, `<label>見出し<input type="text" name="heading" value="${esc(heading)}"></label>`, '保存', '')}</details>
      <details><summary>この後に節を追加</summary>${editForm(ctx, d, { kind: 'insert_section', after: si }, '<label>見出し<input type="text" name="heading" required></label><label>最初の段落<textarea name="text" required></textarea></label>', '追加', '')}</details>
      <details><summary>この節を削除</summary>${editForm(ctx, d, { kind: 'delete_section', s: si }, '<label>理由（必須）<input type="text" name="note" required></label>', '節を削除', 'danger')}</details></li>`).join('')}</ol>
    <p class="note">どの操作も人の新しい版になり、承認は失効して下書きに戻ります。根拠の研究の割当は引き継ぎ、本文の数値の自動照合をやり直します。</p></details>`;
}

function paragraphRow(ctx: PageContext, d: AssetDetail, p: ParagraphView): string {
  const back = `/asset/${d.header.asset_id}`;
  const counts = { verified: 0, unverified: 0, unmatched: 0 };
  for (const n of p.numbers) counts[n.status]++;
  const ev = d.evidence.filter((e) => p.evidenceIds.includes(e.header.evidence_id));
  return `<section class="row3" aria-label="${esc(p.section || '本文')} 第${p.paragraphIndex + 1}段落">
    <div><div class="lbl">本文（${esc(p.section || '本文')} 第${p.paragraphIndex + 1}段落）</div><p class="para">${markNumbers(p.text, p.numbers)}</p>
      <details><summary>この段落を直す</summary><form method="post" action="/action">${hidden(ctx, { op: 'revise_paragraph', asset_id: d.header.asset_id, version_no: d.header.version_no, s: p.sectionIndex, b: p.blockIndex, p: p.paragraphIndex, back })}
        <label>段落<textarea name="text" required>${esc(p.text)}</textarea></label><label>修正の理由<input type="text" name="note"></label>
        <button>新しい版として保存する</button><p class="note">保存すると新しい版になり、承認は失効して下書きに戻ります。</p></form></details>${paraOps(ctx, d, p)}</div>
    <div><div class="lbl">数値の照合</div>${p.numbers.length ? `<p>${counts.verified ? `<span class="badge b-ok">照合済み ${counts.verified}</span> ` : ''}${counts.unverified ? `<span class="badge b-warn">未照合 ${counts.unverified}</span> ` : ''}${counts.unmatched ? `<span class="badge b-bad">根拠なし ${counts.unmatched}</span>` : ''}</p>
      <ul>${p.numbers.map((n) => `<li><strong>${esc(n.token.raw)}</strong>：${n.status === 'unmatched' ? '根拠の研究に同じ値がない' : n.matches.slice(0, 3).map((m) => `${esc(m.label)}${m.verified ? '（照合済み）' : `（<a href="/evidence/${esc(m.evidenceId)}${m.outcomeId ? `#o${m.outcomeId}` : ''}">未照合</a>）`}`).join(' / ')}</li>`).join('')}</ul>` : '<p class="note">数値はありません。表現と適用範囲を確認してください。</p>'}
      <p class="note">${p.explicitRefs ? '出典番号で研究を指定している段落' : '出典番号のない段落（記事の全根拠と照合）'}</p></div>
    <div><div class="lbl">根拠の研究</div>${ev.map((e) => `<h3><a href="/evidence/${esc(e.header.evidence_id)}">${esc(e.header.title_ja ?? e.header.title_original)}</a></h3>
      <ul>${e.outcomes.map((o) => `<li>${statusBadge(o.verified_by, o.data_status)} ${esc(o.name)}：${esc(estimate(o))}</li>`).join('')}</ul>`).join('')}</div>
  </section>`;
}

export function renderAsset(ctx: PageContext, d: AssetDetail): string {
  const back = `/asset/${d.header.asset_id}`;
  const h = d.header;
  const open = d.issues.filter((i) => i.status === 'open');
  const blocking = open.filter((i) => i.severity === 'blocking').length;
  const counts = { verified: 0, unverified: 0, unmatched: 0 };
  for (const p of d.paragraphs) for (const n of p.numbers) counts[n.status]++;
  const canSubmit = ['draft', 'changes_requested', 'needs_recheck'].includes(h.editorial_status);
  const actions = `<h2>提出・承認</h2>
  ${canSubmit ? `<form method="post" action="/action">${hidden(ctx, { op: 'submit', asset_id: h.asset_id, back })}<button accesskey="s">監修に提出する</button></form>` : ''}
  ${(h.editorial_status === 'in_review' || canSubmit) && !can(ctx, 'medical_reviewer') ? lacks('medical_reviewer') : ''}
  ${(h.editorial_status === 'in_review' || canSubmit) && can(ctx, 'medical_reviewer') ? `<form method="post" action="/action">${hidden(ctx, { op: 'approve', asset_id: h.asset_id, version_no: h.version_no, back })}${canSubmit ? '<p class="note">監修に提出していない版です。承認すると、提出（自動照合の更新）を行ってから承認します。重大な未確認事項が見つかれば承認されません。</p>' : ''}
    <fieldset><legend>承認のチェックリスト（第${h.version_no}版）</legend>${CHECKLIST.map(([k, label]) => `<label><input type="checkbox" name="${k}" value="1"> ${esc(label)}</label>`).join('')}</fieldset>
    <label>メモ<input type="text" name="note"></label>
    ${can(ctx, 'publisher') ? '<label><input type="checkbox" name="publish_now" value="1"> 承認と同時に公開する（サイトへの反映は公開用スナップショットの作成とコミットの後）</label>' : ''}
    <button${blocking ? ' aria-describedby="block-note"' : ''}>この版を承認する</button>${blocking ? `<p id="block-note" class="note">重大な未確認事項が ${blocking} 件あるため、解決するまで承認できません（DB でも拒否します）。</p>` : ''}</form>
    <details><summary>差し戻す</summary><form method="post" action="/action">${hidden(ctx, { op: 'request_changes', asset_id: h.asset_id, back })}<label>理由（必須）<textarea name="note" required></textarea></label><button class="danger">差し戻す</button></form></details>` : ''}
  ${!canSubmit && h.editorial_status !== 'in_review' ? `<p class="note">現在の状態（${esc(EDITORIAL_LABEL[h.editorial_status as EditorialStatus] ?? h.editorial_status)}）では提出・承認の操作はありません。公開はこの画面では行いません。</p>` : ''}`;
  const reviews = d.reviews.map((r) => `<tr><td>${esc(r.created_at.slice(0, 16).replace('T', ' '))}</td><td>第${r.version_no}版${r.current ? '' : '（旧版）'}</td><td>${esc(r.reviewer_id)}</td><td>${esc(r.action)}</td><td>${esc(r.note ?? '')}</td></tr>`).join('');
  return layout(ctx, h.title, `<p><a href="/">← 一覧</a></p>
<h1>${esc(h.title)}</h1><p>${editorialBadge(h.editorial_status)} 第${h.version_no}版（${h.created_by_kind === 'ai' ? 'AI下書き' : '人が編集'}）・${h.asset_kind === 'article' ? '記事' : '要約'}・${h.audience === 'public' ? '一般向け' : '医療者向け'}・<span class="note">${esc(h.asset_id)}</span></p>
${h.hold_reason ? `<p class="flash error">保留中：${esc(h.hold_reason)}</p>` : ''}
<p class="counts">本文の数値：<span class="badge b-ok">照合済み ${counts.verified}</span> <span class="badge b-warn">未照合 ${counts.unverified}</span> <span class="badge b-bad">根拠なし ${counts.unmatched}</span>・未解決の事項 ${open.length}（重大 ${blocking}）</p>
<form method="post" action="/action">${hidden(ctx, { op: 'sync_auto', asset_id: h.asset_id, back })}<button class="sec">自動照合を更新する</button></form>
<h2>未確認事項（未解決 ${open.length}）</h2>${open.map((i) => issueBlock(ctx, i, back)).join('') || '<p class="note">未解決の事項はありません。</p>'}${raiseForm(ctx, { asset_id: h.asset_id }, back)}
<h2>本文と根拠の照合</h2>${LEGEND}${structurePanel(ctx, d)}${d.paragraphs.map((p) => paragraphRow(ctx, d, p)).join('')}
${actions}
<h2>監修の記録</h2>${reviews ? `<table><thead><tr><th scope="col">日時(UTC)</th><th scope="col">版</th><th scope="col">監修者</th><th scope="col">操作</th><th scope="col">メモ</th></tr></thead><tbody>${reviews}</tbody></table>` : '<p class="note">まだ記録はありません。</p>'}
<h2>版</h2>${d.versions.length > 1 ? `<p><a href="/asset/${esc(h.asset_id)}/diff">承認済みの版（なければ前の版）との差分を見る</a></p>` : ''}
<ul>${d.versions.map((v) => `<li>第${v.version_no}版・${v.created_by_kind === 'ai' ? 'AI' : '人'}・${esc(v.created_at.slice(0, 10))}・<span class="note">${esc(v.content_hash.slice(0, 12))}</span></li>`).join('')}</ul>`);
}

/** エスケープ済みの文字列の https URL をリンクにする */
const linkify = (escaped: string) => escaped.replace(/https:\/\/[^\s<>"'）)]+/g, (u) => `<a href="${u}" rel="noreferrer noopener" target="_blank">${u}</a>`);

const chars = (cs: CharOp[]) => cs.map((c) => (c.op === 'same' ? esc(c.text) : c.op === 'add' ? `<ins><span class="sr-only">（追加：</span>${esc(c.text)}<span class="sr-only">）</span></ins>` : `<del><span class="sr-only">（削除：</span>${esc(c.text)}<span class="sr-only">）</span></del>`)).join('');

export function renderDiff(ctx: PageContext, d: VersionDiff): string {
  const sum = diffSummary(d.ops);
  const items: string[] = [];
  let gap = 0;
  const flush = () => { if (gap) items.push(`<li class="gap">（変更のない${d.kind === 'concept' ? '項目' : '段落'} ${gap}）</li>`); gap = 0; };
  d.ops.forEach((o, i) => {
    if (o.op === 'same') {
      const near = d.ops[i - 1]?.op !== 'same' || d.ops[i + 1]?.op !== 'same';
      if (!near) { gap++; return; }
      flush();
      items.push(`<li class="same para">${esc(o.unit.text)}</li>`);
      return;
    }
    flush();
    if (o.op === 'add') items.push(`<li class="add para"><span class="badge b-ok">追加</span> ${esc(o.unit.text)}</li>`);
    else if (o.op === 'del') items.push(`<li class="del para"><span class="badge b-bad">削除</span> <del>${esc(o.unit.text)}</del></li>`);
    else items.push(`<li class="change para"><span class="badge b-warn">変更</span> ${chars(o.chars)}</li>`);
  });
  flush();
  const opt = (name: string, sel: number) => `<select name="${name}">${d.versions.map((v) => `<option value="${v.version_no}"${v.version_no === sel ? ' selected' : ''}>第${v.version_no}版（${v.created_by_kind === 'ai' ? 'AI' : '人'}${v.approved ? '・承認あり' : ''}）</option>`).join('')}</select>`;
  const backHref = d.kind === 'concept' ? `/concept/${esc(d.asset_id)}` : `/asset/${esc(d.asset_id)}`;
  return layout(ctx, `差分：${d.title}`, `<p><a href="${backHref}">← ${d.kind === 'concept' ? '基本概念' : '記事'}へ戻る</a></p>
<h1>版の差分：${esc(d.title)}</h1>
<form method="get" action="/asset/${esc(d.asset_id)}/diff"><label>比較元 ${opt('from', d.from)}</label><label>比較先 ${opt('to', d.to)}</label><button class="sec">比べる</button></form>
<p class="counts">第${d.from}版 → 第${d.to}版：<span class="badge b-warn">変更 ${sum.changed}</span> <span class="badge b-ok">追加 ${sum.added}</span> <span class="badge b-bad">削除 ${sum.removed}</span></p>
<p class="note">既定の比較元は、比較先より前で最後に承認された版（なければ直前の版）。承認は版の内容に結びつくため、差分のある版は承認し直しが必要です。</p>
<ol class="diff">${items.join('') || '<li class="gap">差分はありません。</li>'}</ol>`);
}

// ------------------------------------------------------------------
// 訂正・撤回・懸念表明の通知の裁定（ADR-0011。CLI と同じ操作を画面で）
// ------------------------------------------------------------------
const NOTICE_KIND: Record<string, string> = { correction: '訂正', retraction: '撤回', expression_of_concern: '懸念表明', guideline_replaced: '指針の改訂・置換', source_version_change: '書誌の変更' };
const NOTICE_STATUS: Record<string, string> = { candidate: '候補（未裁定）', confirmed: '確認済み（未解決）', dismissed: '却下（該当しない）', resolved: '解決（反映済み）' };

function integrityItem(ctx: PageContext, i: IntegrityItem): string {
  const h = { integrity_id: i.integrity_id, back: '/integrity' };
  const open = i.status === 'candidate' || i.status === 'confirmed';
  const forms = !can(ctx, 'adjudicator') ? lacks('adjudicator') : open ? `
    ${i.status === 'candidate' ? `<form method="post" action="/action">${hidden(ctx, { op: 'integrity_confirm', ...h })}<button class="sec">通知は本物で、この研究に当たる（確認）</button></form>` : ''}
    <details><summary>この研究には当たらない（却下）</summary><form method="post" action="/action">${hidden(ctx, { op: 'integrity_dismiss', ...h })}
      <label>理由（必須。何を確認したか）<textarea name="reason" required></textarea></label><button>却下として記録する</button></form></details>
    <details><summary>内容を確認し、照合・要約へ反映した（解決）</summary><form method="post" action="/action">${hidden(ctx, { op: 'integrity_resolve', ...h })}
      <label>理由（必須。訂正の内容と、何を直したか）<textarea name="reason" required></textarea></label>
      <label><input type="checkbox" name="keep" value="1"> 通知より前の照合は、通知の内容で変わらないことを原文で確かめた（照合を残す）</label>
      <button>解決として記録する</button><p class="note">解決しても自動では再公開しません。影響する記事・要約は、内容を確かめて提出・承認・公開し直してください。</p></form></details>`
    : `<details><summary>裁定をやり直す</summary><form method="post" action="/action">${hidden(ctx, { op: 'integrity_reopen', ...h })}
      <label>理由（必須）<input type="text" name="reason" required></label><button class="danger">候補に戻す</button><p class="note">訂正・撤回・懸念表明なら、影響する資産は再び保留になります。</p></form></details>`;
  return `<section class="issue ${i.blocking && open ? 'blocking' : 'advisory'}${open ? '' : ' closed'}" aria-labelledby="n${i.integrity_id}">
    <h3 id="n${i.integrity_id}">#${i.integrity_id} ${esc(NOTICE_KIND[i.kind] ?? i.kind)} <span class="badge ${open ? (i.blocking ? 'b-bad' : 'b-warn') : 'b-ok'}">${esc(NOTICE_STATUS[i.status] ?? i.status)}</span>${i.blocking ? ' <span class="note">公開を止める種類</span>' : ''}</h3>
    <p><a href="/evidence/${esc(i.evidence_id)}">${esc(i.evidence_id)}</a> ${esc(i.title_original)}</p>
    <p class="note">検出：${esc(i.detected_via)}・${esc(i.detected_at.slice(0, 10))}${i.detail ? `・${linkify(esc(i.detail))}` : ''}${i.notice_key ? `・通知 ${esc(i.notice_key)}` : ''}</p>
    ${i.confirmed_by ? `<p class="note">確認：${esc(i.confirmed_by)}</p>` : ''}${i.adjudicated_by ? `<p class="note">裁定：${esc(i.adjudicated_by)}・${esc(i.adjudicated_at?.slice(0, 10) ?? '')}・${esc(i.adjudication_note ?? '')}</p>` : ''}
    ${i.assets.length ? `<p class="note">影響する資産：${i.assets.map((a) => `<a href="/asset/${esc(a.asset_id)}">${esc(a.asset_id)}</a>（${esc(EDITORIAL_LABEL[a.editorial_status as EditorialStatus] ?? a.editorial_status)}）`).join('、')}</p>` : ''}
    ${forms}</section>`;
}

export function renderIntegrity(ctx: PageContext, items: IntegrityItem[], all: boolean): string {
  const open = items.filter((i) => i.status === 'candidate' || i.status === 'confirmed');
  return layout(ctx, '通知の裁定', `<p><a href="/">← 一覧</a></p>
<h1>訂正・撤回・懸念表明の通知</h1>
<p class="note">通知が来た研究に依存する記事・要約・基準ページは、裁定まで保留されます。裁定しても自動では再公開しません（ADR-0011）。${all ? '<a href="/integrity">未裁定だけを表示</a>' : '<a href="/integrity?all=1">裁定済みも表示</a>'}</p>
<p class="counts">未裁定 ${open.length}（公開を止める種類 ${open.filter((i) => i.blocking).length}）</p>
${items.map((i) => integrityItem(ctx, i)).join('') || '<p class="note">該当する通知はありません。</p>'}`);
}

export function renderError(ctx: PageContext, status: number, message: string): string {
  return layout(ctx, `エラー ${status}`, `<h1>エラー ${status}</h1><p>${esc(message)}</p><p><a href="/">一覧へ戻る</a></p>`);
}
