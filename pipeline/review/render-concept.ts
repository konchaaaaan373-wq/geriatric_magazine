/**
 * 監修作業台：基本概念（定義・診断基準）の画面（ADR-0012）。JavaScript を使わずフォームだけで操作する。
 * 左に原典（版・確認範囲・位置・利用判断）、中央に項目（AI・人の版の内容、前の版との差分）、右に照合の状態と操作を並べる。
 */
import type { ReferenceCriterion } from '../reference/types.ts';
import { CONCEPT_CHECKLIST, catalogInfo, type ConceptDetail, type ConceptItemView, type ConceptQueueRow, type ConceptSourceRow } from '../concept/review.ts';
import { RIGHTS_LABEL, ROLE_LABEL, SCOPE_LABEL, SEX_LABEL, SOURCE_KIND_LABEL, criterionText, itemText } from '../concept/content.ts';
import { can, canAny, editorialBadge, esc, hidden, issueBlock, lacks, layout, raiseForm, type PageContext } from './render.ts';

const COVERAGE_ROLES = ['verifier', 'medical_reviewer'] as const;

/**
 * 一覧の「基本概念」の表（ADR-0013）。目録のクラスタごとに、優先度の順に並べる（監修は優先度1から）。
 * 目録にないページは最後にまとめ、目録への登録漏れに気づけるようにする。
 */
export function renderConceptQueueTable(rows: ConceptQueueRow[]): string {
  if (rows.length === 0) return '<p class="note">取り込まれた基本概念はありません（npm run import:reference -- &lt;非公開ファイル&gt;）。</p>';
  const groups: { name: string; rows: ConceptQueueRow[] }[] = [];
  for (const r of rows) {
    const name = r.catalog?.cluster_name ?? '目録にないページ（catalog.ts に登録する）';
    const g = groups.at(-1);
    if (g && g.name === name) g.rows.push(r); else groups.push({ name, rows: [r] });
  }
  const row = (c: ConceptQueueRow) => `<tr><td><a href="/concept/${esc(c.asset_id)}">${esc(c.title)}</a><br><span class="note">${c.catalog ? `${esc(c.catalog.page_type)}・優先度${c.catalog.priority}・公開URL ${esc(c.catalog.path)}` : esc(c.asset_id)}</span></td>
    <td>${editorialBadge(c.editorial_status)}</td><td>第${c.version_no}版（${c.created_by_kind === 'ai' ? 'AI下書き' : '人が編集'}）${c.live_version_no != null && c.live_version_no !== c.version_no ? `<br><span class="badge b-ok">公開中 第${c.live_version_no}版</span>` : ''}</td>
    <td class="counts">${c.verified}/${c.items}</td><td class="counts">${c.rights_pending ? `<span class="badge b-warn">${c.rights_pending}</span>` : '0'}</td>
    <td>${c.blocking_issues ? `<span class="badge b-bad">重大 ${c.blocking_issues}</span>` : '—'}</td>
    <td>${c.catalog?.criteria_set ? (c.criteria_coverage === 'complete' ? '<span class="badge b-ok">全構成要素を掲載</span>' : '<span class="badge b-warn">未確認</span>') : '—'}</td></tr>`;
  return `<table><thead><tr><th scope="col">題名</th><th scope="col">状態</th><th scope="col">版</th><th scope="col">項目 照合/全数</th><th scope="col">利用判断待ちの原典</th><th scope="col">未確認事項</th><th scope="col">基準の網羅</th></tr></thead>
${groups.map((g) => `<tbody><tr><th scope="rowgroup" colspan="7">${esc(g.name)}（${g.rows.length}）</th></tr>${g.rows.map(row).join('')}</tbody>`).join('')}</table>`;
}

/** 基準ページの網羅（criteria_coverage）の表示と記録 */
function coverageSection(ctx: PageContext, d: ConceptDetail): string {
  if (d.concept.criteria.length === 0) return '';
  const back = `/concept/${d.header.asset_id}`;
  const complete = d.concept.criteria_coverage === 'complete';
  return `<h2 id="coverage">基準の網羅</h2>
  <p>${complete ? '<span class="badge b-ok">この版の構成要素をすべて掲載している（人が確認）</span>' : '<span class="badge b-warn">すべての構成要素を掲載しているかは未確認</span>'}</p>
  <p class="note">比較ページでは、両方の版がこの確認を済ませたときだけ「追加」「削除」を表示します。未確認のあいだは「この版のページには未掲載」と表示し、削除とは言いません。</p>
  ${canAny(ctx, COVERAGE_ROLES) ? `<details><summary>${complete ? '確認を取り消す（未確認に戻す）' : '原典と見比べて、すべて掲載していることを記録する'}</summary><form method="post" action="/action">${hidden(ctx, { op: 'concept_coverage', asset_id: d.header.asset_id, version_no: d.header.version_no, coverage: complete ? 'partial' : 'complete', back })}
    <label>根拠（原典のどの表・本文と見比べたか。必須）<textarea name="note" required></textarea></label><button>${complete ? '未確認に戻す' : 'すべて掲載していると記録する'}</button>
    <p class="note">記録すると人の新しい版になり、承認は失効します。内容が変わらない項目の照合は引き継がれます。</p></form></details>` : lacks(COVERAGE_ROLES)}`;
}

/** 端末で行う残りの手順（公開版のサイトはスナップショットから作るため、DB の公開だけでは配信に出ない） */
const SNAPSHOT_STEPS = `<p class="note"><a href="/publish">公開版のデータを更新</a>で、承認済みの内容をまとめて公開処理し、公開用 PR の作成まで進めます。ページごとの公開操作や端末操作を繰り返す必要はありません。</p><details><summary>端末で反映する場合</summary><p class="note">公開の記録済みなら <code>npm run publish:pr</code>。個別には <code>npm run snapshot:publish -- --source db</code> と <code>npm run build</code> で検査し、スナップショットだけの PR を作成します。</p></details>`;

/** 公開（ADR-0012・0013）。承認済みの現行版だけを公開できる。役割・承認・照合・利用判断は DB が再確認する */
function publishSection(ctx: PageContext, d: ConceptDetail): string {
  const h = d.header;
  const back = `/concept/${h.asset_id}`;
  const cat = catalogInfo(h.slug);
  const live = h.live_version_no;
  const state = live == null
    ? '<span class="badge b-warn">公開していません</span>'
    : live === h.version_no ? `<span class="badge b-ok">公開中 第${live}版（現行の版）</span>`
      : `<span class="badge b-ok">公開中 第${live}版</span> 現行の第${h.version_no}版は、承認して公開するまで公開版に出ません。`;
  const publishForm = h.editorial_status !== 'approved' ? ''
    : !can(ctx, 'publisher') ? lacks('publisher')
      : !cat ? '<p class="note"><span class="badge b-warn">目録にないページ</span> 公開URLが決まらないため、目録（pipeline/reference/catalog.ts）に登録してから公開してください。</p>'
        : `<form method="post" action="/action">${hidden(ctx, { op: 'concept_publish', asset_id: h.asset_id, version_no: h.version_no, back })}
    <label><input type="checkbox" name="confirm" value="1" required> 第${h.version_no}版を公開版（${esc(cat.path)}）に出すことを確認した</label>
    <button>第${h.version_no}版を公開する</button>
    <p class="note">公開担当の役割・有効な承認・項目の照合・原典の利用判断は DB が再確認します。複数のページは「公開版のデータを更新」でまとめて処理できます。</p></form>${SNAPSHOT_STEPS}`;
  // 止める方向は役割のある人なら誰でも（DB：trg_publication_event_role）
  const stopForm = live == null ? '' : !canAny(ctx, []) ? lacks([]) : `<details><summary>緊急に公開を止める</summary><form method="post" action="/action">${hidden(ctx, { op: 'concept_unpublish', asset_id: h.asset_id, back })}
    <label>理由（必須。原典の訂正・撤回、誤りの発見など）<textarea name="reason" required></textarea></label><button class="danger">公開を止める</button>
    <p class="note">止めた後に公開し直すには、新たに承認が必要です。公開版のサイトから外すには、上と同じく端末でスナップショットを作り直してビルドします。</p></form></details>`;
  return `<h2 id="publish">公開</h2><p>${state}</p>${h.editorial_status === 'published' && live === h.version_no ? `<p class="note">公開の記録は済んでいます。サイトへの反映状況は「公開版のデータを更新」で確認できます。</p>${SNAPSHOT_STEPS}` : ''}${publishForm}${stopForm}`;
}

/** ページ全体の照合フォーム。項目ごとのチェックと位置は form 属性でこのフォームに属する（入れ子のフォームを作らない） */
function batchForm(ctx: PageContext, d: ConceptDetail): string {
  const left = d.items.filter((i) => !i.verified).length;
  if (!left || !can(ctx, 'verifier')) return '';
  return `<form id="batch-verify" method="post" action="/action">${hidden(ctx, { op: 'concept_check_batch', asset_id: d.header.asset_id, version_no: d.header.version_no, back: `/concept/${d.header.asset_id}` })}
    <p class="note">未照合 ${left} 件。項目ごとに原典で確かめ、一致したものにチェックを入れて、まとめて記録できます（全選択はありません）。1件ずつなら各項目の「この項目だけ照合済みにする」。記録の後は次の未照合の項目へ移ります。</p>
    <button accesskey="v">チェックした項目を照合済みにする</button></form>`;
}

const ACTION_LABEL: Record<string, string> = { verify: '照合済み', mismatch: '原典と不一致', not_accessible: '原典を確認できない', unverify: '照合を取り消し' };
const KIND_LABEL: Record<string, string> = { definition: '定義', paragraph: '段落', timeline: '年表', criterion: '基準' };

function checkBadge(i: ConceptItemView): string {
  if (i.verified) return `<span class="badge b-ok">照合済み</span>`;
  if (!i.check) return `<span class="badge b-warn">未照合</span>`;
  if (i.check.action === 'verify' && !i.check.current) return `<span class="badge b-bad">照合後に内容・原典が変更</span>`;
  return `<span class="badge ${i.check.action === 'unverify' ? 'b-warn' : 'b-bad'}">${esc(ACTION_LABEL[i.check.action] ?? i.check.action)}</span>`;
}

function rightsBadge(s: ConceptSourceRow): string {
  const tone = s.rights_decision === 'approved_for_summary' ? 'b-ok' : s.rights_decision === 'rejected' ? 'b-bad' : 'b-warn';
  return `<span class="badge ${tone}">${esc(RIGHTS_LABEL[s.rights_decision])}</span>`;
}

function locatorsOf(i: ConceptItemView): { source: string; locator: string }[] {
  const x = i.item as unknown as Record<string, unknown>;
  if (i.kind === 'criterion') return [{ source: String(x['source_id']), locator: String(x['locator']) }];
  return (x['citations'] as { source_id: string; locator: string }[]).map((c) => ({ source: c.source_id, locator: c.locator }));
}

function criterionForm(ctx: PageContext, d: ConceptDetail, c: ReferenceCriterion, back: string): string {
  const t = (name: keyof ReferenceCriterion, label: string) => `<label>${label}<input type="text" name="${name}" value="${esc(c[name] ?? '')}"></label>`;
  const sel = <T extends string>(name: string, label: string, cur: string | null, opts: [T | '', string][]) =>
    `<label>${label}<select name="${name}">${opts.map(([v, l]) => `<option value="${esc(v)}"${(cur ?? '') === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
  return `<details><summary>この基準を原典に合わせて直す</summary><form method="post" action="/action">${hidden(ctx, { op: 'concept_revise_criterion', asset_id: d.header.asset_id, version_no: d.header.version_no, item_id: c.id, back })}
    <div class="grid2">${t('edition', '版')}${sel('role', '役割', c.role, Object.entries(ROLE_LABEL) as [string, string][])}${t('component', '構成要素')}
    ${sel('sex', '性別', c.sex, Object.entries(SEX_LABEL) as [string, string][])}${t('age', '年齢')}${t('population', '対象集団')}${t('method', '測定法')}${t('normalization', '補正')}
    ${sel('comparator', '不等号', c.comparator, [['', '未確認（空欄）'], ['<', '<'], ['<=', '≤'], ['>', '>'], ['>=', '≥'], ['=', '=']])}
    <label>値（空欄＝未確認）<input type="number" step="any" name="value" value="${c.value ?? ''}"></label><label>単位（空欄＝未確認）<input type="text" name="unit" value="${esc(c.unit ?? '')}"></label>
    ${t('locator', '原典の位置')}</div>${t('note', '注記')}<label>修正の理由<input type="text" name="reason"></label>
    <button>新しい版として保存する</button><p class="note">保存すると人の新しい版になり、承認は失効します。内容が変わらない他の項目の照合は引き継がれます。境界を推測で埋めないでください。</p></form></details>`;
}

function textForm(ctx: PageContext, d: ConceptDetail, i: ConceptItemView, back: string): string {
  const x = i.item as unknown as { text: string; citations: { locator: string }[] };
  return `<details><summary>この${KIND_LABEL[i.kind]}を直す</summary><form method="post" action="/action">${hidden(ctx, { op: 'concept_revise_text', asset_id: d.header.asset_id, version_no: d.header.version_no, item_id: i.id, back })}
    <label>文<textarea name="text" required>${esc(x.text)}</textarea></label>
    ${x.citations.length === 1 ? `<label>原典の位置<input type="text" name="locator" value="${esc(x.citations[0]!.locator)}"></label>` : ''}
    <label>修正の理由<input type="text" name="note"></label><button>新しい版として保存する</button>
    <p class="note">保存すると人の新しい版になり、承認は失効します。</p></form></details>`;
}

function itemRow(ctx: PageContext, d: ConceptDetail, i: ConceptItemView, sources: Map<string, ConceptSourceRow>): string {
  const back = `/concept/${d.header.asset_id}`;
  const h = { asset_id: d.header.asset_id, version_no: d.header.version_no, item_id: i.id, back };
  const locs = locatorsOf(i);
  const prev = d.previous.get(i.id);
  const main = i.kind === 'criterion'
    ? (() => {
      const c = i.item as ReferenceCriterion;
      return `<p class="est">${esc(c.component)}：${esc(criterionText(c))}</p>
        <p class="note">${esc(c.edition)}・${esc(ROLE_LABEL[c.role])}・${esc(SEX_LABEL[c.sex])}・${esc(c.age)}<br>対象：${esc(c.population)}<br>測定：${esc(c.method)}／補正：${esc(c.normalization)}<br>注記：${esc(c.note)}<br>AI の確認：${esc(c.ai_check)}</p>`;
    })()
    : `<p class="para">${esc(itemText(i))}</p>`;
  const changed = d.header.version_no > 1 && d.versions[0]?.diff.added.includes(i.id) ? '<span class="badge b-warn">この版で追加</span>' : prev ? '<span class="badge b-warn">この版で変更</span>' : '';
  // 照合はページ全体の1つのフォーム（#batch-verify）に属する。チェックした項目をまとめて送るか、この項目だけを送る（優先②）
  const verifyForm = `<div class="verify-one">
      <label><input type="checkbox" name="item" value="${esc(i.id)}" form="batch-verify"> 原典の位置で確かめ、一致した</label>
      <label>照合した原典の位置（必須）<input type="text" name="loc:${esc(i.id)}" form="batch-verify" value="${esc([...new Set(locs.map((l) => l.locator))].join(' / '))}"></label>
      <button class="sec" form="batch-verify" name="only" value="${esc(i.id)}">この項目だけ照合済みにする</button></div>`;
  const otherForms = `<details><summary>原典と一致しない・確認できない</summary><form method="post" action="/action">${hidden(ctx, { op: 'concept_check', ...h })}
      <label><input type="radio" name="action" value="mismatch" checked> 原典と一致しない（重大な未確認事項を起票）</label>
      <label><input type="radio" name="action" value="not_accessible"> 原典を確認できない（重大な未確認事項を起票）</label>
      <label>理由（必須）<textarea name="note" required></textarea></label><button class="danger">記録する</button></form></details>`;
  const unverify = i.verified ? `<details><summary>照合を取り消す</summary><form method="post" action="/action">${hidden(ctx, { op: 'concept_check', action: 'unverify', ...h })}<label>理由（必須）<input type="text" name="note" required></label><button class="danger">取り消す</button></form></details>` : '';
  return `<section class="row3" id="item-${esc(i.id)}" aria-labelledby="h-${esc(i.id)}">
    <div><div class="lbl">原典の該当箇所</div>${locs.map((l) => {
      const s = sources.get(l.source);
      return `<p><strong>${esc(l.locator)}</strong><br>${s ? `<a href="${esc(s.url)}" rel="noreferrer noopener" target="_blank">${esc(s.title)}</a><br><span class="note">${esc(SOURCE_KIND_LABEL[s.kind as keyof typeof SOURCE_KIND_LABEL] ?? s.kind)}・${esc(s.edition)}・AI の確認範囲：${esc(SCOPE_LABEL[s.scope as keyof typeof SCOPE_LABEL] ?? s.scope)}・確認日 ${esc(s.checked_on)}</span><br>${rightsBadge(s)}` : `<span class="badge b-bad">未登録の原典 ${esc(l.source)}</span>`}</p>`;
    }).join('')}</div>
    <div><div class="lbl">${esc(KIND_LABEL[i.kind])}（${esc(i.heading)}）${changed}</div><h3 id="h-${esc(i.id)}" class="note">${esc(i.id)}</h3>${main}
      ${prev ? `<details open><summary>前の版の内容</summary><p class="para note">${esc(itemText(prev))}</p></details>` : ''}
      ${!can(ctx, 'verifier') ? '' : i.kind === 'criterion' ? criterionForm(ctx, d, i.item as ReferenceCriterion, back) : textForm(ctx, d, i, back)}</div>
    <div><div class="lbl">照合 ${checkBadge(i)}</div>
      ${i.check ? `<p class="note">${esc(ACTION_LABEL[i.check.action] ?? i.check.action)}：${esc(i.check.reviewer_id)}・${esc(i.check.created_at.slice(0, 16).replace('T', ' '))}${i.check.locator ? `<br>位置：${esc(i.check.locator)}` : ''}${i.check.note ? `<br>${esc(i.check.note)}` : ''}</p>` : ''}
      ${can(ctx, 'verifier') ? `${i.verified ? '' : verifyForm}${otherForms}${unverify}` : lacks('verifier')}</div>
  </section>`;
}

function sourceRow(ctx: PageContext, d: ConceptDetail, s: ConceptSourceRow): string {
  const back = `/concept/${d.header.asset_id}`;
  const ids = [s.pmid ? `<a href="https://pubmed.ncbi.nlm.nih.gov/${esc(s.pmid)}/" rel="noreferrer noopener" target="_blank">PMID ${esc(s.pmid)}</a>` : '', s.doi ? `<a href="https://doi.org/${esc(s.doi)}" rel="noreferrer noopener" target="_blank">DOI ${esc(s.doi)}</a>` : '', s.evidence_id ? `<a href="/evidence/${esc(s.evidence_id)}">${esc(s.evidence_id)}</a>` : ''].filter(Boolean).join('・');
  return `<tr id="src-${esc(s.source_key)}"><th scope="row">${esc(s.title)}<br><span class="note">${esc(s.source_key)}・${esc(SOURCE_KIND_LABEL[s.kind as keyof typeof SOURCE_KIND_LABEL] ?? s.kind)}・${esc(s.edition)}</span><br>${ids}</th>
    <td>${esc(SCOPE_LABEL[s.scope as keyof typeof SCOPE_LABEL] ?? s.scope)}<br><span class="note">確認日 ${esc(s.checked_on)}</span></td>
    <td>提案：${esc(s.rights_proposal)}<br><span class="note">${esc(s.rights_note)}</span><br><a href="${esc(s.rights_basis_url)}" rel="noreferrer noopener" target="_blank">根拠</a></td>
    <td>${rightsBadge(s)}${s.rights_decided_by ? `<br><span class="note">${esc(s.rights_decided_by)}・${esc(String(s.rights_decided_at).slice(0, 10))}<br>${esc(s.rights_decision_note ?? '')}</span>` : ''}
      ${!can(ctx, 'rights_reviewer') ? lacks('rights_reviewer') : ''}<details${can(ctx, 'rights_reviewer') ? '' : ' hidden'}><summary>利用判断を記録する</summary><form method="post" action="/action">${hidden(ctx, { op: 'concept_rights', source_key: s.source_key, expected_decision: s.rights_decision, back })}
        <label><input type="radio" name="decision" value="approved_for_summary"${s.rights_decision === 'approved_for_summary' ? ' checked' : ''}> 独自の要約と原典へのリンクとして使ってよい</label>
        <label><input type="radio" name="decision" value="rejected"${s.rights_decision === 'rejected' ? ' checked' : ''}> 使わない</label>
        <label><input type="radio" name="decision" value="pending"${s.rights_decision === 'pending' ? ' checked' : ''}> 判断を取り消す（判断待ちに戻す）</label>
        <label>根拠（確認した利用条件・URL。必須）<textarea name="note" required></textarea></label><button>記録する</button>
        <p class="note">承認済みの判断を取り消すと、この原典を引用する基本概念は保留になり、再承認が必要です。</p></form></details></td></tr>`;
}

export function renderConcept(ctx: PageContext, d: ConceptDetail): string {
  const back = `/concept/${d.header.asset_id}`;
  const h = d.header;
  const sources = new Map(d.sources.map((s) => [s.source_key, s]));
  const open = d.issues.filter((i) => i.status === 'open');
  const closed = d.issues.filter((i) => i.status !== 'open');
  const blockingIssues = open.filter((i) => i.severity === 'blocking').length;
  const verified = d.items.filter((i) => i.verified).length;
  const rightsPending = d.blockers.filter((b) => b.kind.startsWith('rights_')).length;
  const canSubmit = ['draft', 'changes_requested', 'needs_recheck'].includes(h.editorial_status);
  const ready = d.blockers.length === 0 && blockingIssues === 0;
  const groups = [...new Set(d.items.map((i) => `${i.kind === 'paragraph' ? i.heading : KIND_LABEL[i.kind]}`))];
  const actions = `<h2 id="approve">提出・承認</h2>
  <p>${ready ? '<span class="badge b-ok">承認の前提を満たしています</span>' : `<span class="badge b-bad">承認の前提が未達</span> 未照合の項目 ${d.items.length - verified}・利用判断のない原典 ${rightsPending}・重大な未確認事項 ${blockingIssues}`}</p>
  ${canSubmit ? `<form method="post" action="/action">${hidden(ctx, { op: 'concept_submit', asset_id: h.asset_id, back })}<button accesskey="s">監修に提出する</button></form>` : ''}
  ${h.editorial_status === 'in_review' && !can(ctx, 'medical_reviewer') ? lacks('medical_reviewer') : ''}
  ${h.editorial_status === 'in_review' && can(ctx, 'medical_reviewer') ? `<form method="post" action="/action">${hidden(ctx, { op: 'concept_approve', asset_id: h.asset_id, version_no: h.version_no, back })}
    <fieldset><legend>承認のチェックリスト（第${h.version_no}版）</legend>${CONCEPT_CHECKLIST.map(([k, label]) => `<label><input type="checkbox" name="${k}" value="1"> ${esc(label)}</label>`).join('')}</fieldset>
    <label>メモ<input type="text" name="note"></label><button>この版を承認する</button>
    <p class="note">項目の照合・原典の利用判断・重大な未確認事項は DB でも確認します。承認後は「公開版のデータを更新」で他の承認済みの内容とまとめて公開処理できます。</p></form>
    <details><summary>差し戻す</summary><form method="post" action="/action">${hidden(ctx, { op: 'concept_request_changes', asset_id: h.asset_id, back })}<label>理由（必須）<textarea name="note" required></textarea></label><button class="danger">差し戻す</button></form></details>` : ''}`;
  const reviews = d.reviews.map((r) => `<tr><td>${esc(r.created_at.slice(0, 16).replace('T', ' '))}</td><td>第${r.version_no}版${r.current ? '' : '（旧版）'}</td><td>${esc(r.reviewer_id)}</td><td>${esc(r.action)}</td><td>${esc(r.note ?? '')}</td></tr>`).join('');
  const versions = d.versions.map((v) => `<tr><td>第${v.version_no}版${v.version_no === h.version_no ? '（現行）' : ''}</td><td>${v.created_by_kind === 'ai' ? 'AI' : '人'}</td><td>${esc(v.created_at.slice(0, 16).replace('T', ' '))}</td>
    <td>${v.diff.added.length || v.diff.changed.length || v.diff.removed.length ? `${v.diff.changed.length ? `変更 ${v.diff.changed.map((x) => `<a href="#item-${esc(x)}">${esc(x)}</a>`).join('、')}` : ''}${v.diff.added.length ? ` 追加 ${v.diff.added.length}` : ''}${v.diff.removed.length ? ` 削除 ${esc(v.diff.removed.join('、'))}` : ''}` : '—'}</td><td class="note">${esc(v.content_hash.slice(0, 12))}${v.version_no > 1 ? ` <a href="/asset/${esc(h.asset_id)}/diff?from=${v.version_no - 1}&amp;to=${v.version_no}">文面の差分</a>` : ''}</td></tr>`).join('');
  const cat = catalogInfo(h.slug);
  return layout(ctx, h.title, `<p><a href="/">← 一覧</a></p>
<h1>${esc(h.title)}</h1><p>${editorialBadge(h.editorial_status)} 第${h.version_no}版（${h.created_by_kind === 'ai' ? 'AI下書き' : '人が編集'}）・基本概念（${esc(d.concept.taxonomy)}）・<span class="note">${esc(h.asset_id)}</span></p>
<p class="note">${cat ? `目録：${esc(cat.cluster_name)}・${esc(cat.page_type)}${cat.criteria_set ? `（${esc(cat.criteria_set)}）` : ''}・優先度${cat.priority}・公開時のURL ${esc(cat.path)}` : '<span class="badge b-warn">目録（pipeline/reference/catalog.ts）にないページ</span> 公開URLを決めるため目録に登録してください。'}</p>
${h.dek ? `<p class="note">${esc(h.dek)}</p>` : ''}
${h.hold_reason ? `<p class="flash error">保留中：${esc(h.hold_reason)}</p>` : ''}
<p class="counts">項目の照合：<span class="badge b-ok">照合済み ${verified}</span> <span class="badge b-warn">未照合 ${d.items.length - verified}</span>・原典 ${d.sources.length}（利用判断待ち ${rightsPending}）・未解決の事項 ${open.length}（重大 ${blockingIssues}）</p>
<nav aria-label="この画面の内容"><p>${groups.map((g, n) => `<a href="#g-${n + 1}">${esc(g)}</a>`).join('・')}${d.concept.criteria.length ? '・<a href="#coverage">基準の網羅</a>' : ''}・<a href="#sources">原典と利用判断</a>・<a href="#approve">提出・承認</a>・<a href="#publish">公開</a>・<a href="#versions">版と差分</a></p></nav>
<h2>未確認事項（未解決 ${open.length}）</h2>${open.filter((i) => i.severity === 'blocking').map((i) => issueBlock(ctx, i, back)).join('') || '<p class="note">重大な未確認事項はありません。</p>'}
${open.some((i) => i.severity !== 'blocking') ? `<details><summary>注意 ${open.filter((i) => i.severity !== 'blocking').length} 件（受け渡し側の確認状況・監修で確認する問い）</summary>${open.filter((i) => i.severity !== 'blocking').map((i) => issueBlock(ctx, i, back)).join('')}</details>` : ''}${raiseForm(ctx, { asset_id: h.asset_id }, back)}
<h2>項目と原典の照合</h2><p class="note">各項目を原典の示した位置で確かめ、一致すれば照合済みにします。原典の版・確認範囲が変わると照合は自動で失効します。AI の確認は人の照合ではありません。</p>
${batchForm(ctx, d)}
${groups.map((g, n) => `<h3 id="g-${n + 1}">${esc(g)}</h3>${d.items.filter((i) => (i.kind === 'paragraph' ? i.heading : KIND_LABEL[i.kind]) === g).map((i) => itemRow(ctx, d, i, sources)).join('')}`).join('')}
${d.items.some((i) => !i.verified) && can(ctx, 'verifier') ? `<p><button form="batch-verify">チェックした項目を照合済みにする</button></p>` : ''}
${coverageSection(ctx, d)}
<h2 id="sources">原典と利用判断（${d.sources.length}）</h2>
<table><thead><tr><th scope="col">原典</th><th scope="col">AI の確認範囲</th><th scope="col">利用条件（受け渡し側の提案）</th><th scope="col">人の判断</th></tr></thead><tbody>${d.sources.map((s) => sourceRow(ctx, d, s)).join('')}</tbody></table>
${actions}
${publishSection(ctx, d)}
<h2 id="versions">版と差分</h2><table><thead><tr><th scope="col">版</th><th scope="col">作成</th><th scope="col">日時(UTC)</th><th scope="col">前の版からの変更</th><th scope="col">ハッシュ</th></tr></thead><tbody>${versions}</tbody></table>
<h2>監修の記録</h2>${reviews ? `<table><thead><tr><th scope="col">日時(UTC)</th><th scope="col">版</th><th scope="col">監修者</th><th scope="col">操作</th><th scope="col">メモ</th></tr></thead><tbody>${reviews}</tbody></table>` : '<p class="note">まだ記録はありません。</p>'}
${closed.length ? `<h2>解決済みの事項（${closed.length}）</h2>${closed.map((i) => issueBlock(ctx, i, back)).join('')}` : ''}`);
}
