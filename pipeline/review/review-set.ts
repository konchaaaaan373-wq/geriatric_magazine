/**
 * 監修のまとまり（受け渡し1回分の研究・記事）を一つの入口から確かめる画面（/set?pmid=…&asset=…）。
 *
 * 新しい記録は作らない。DB の現在の状態から、版・承認・公開・未確認事項・照合の件数・AI の入力の種類・確認範囲を並べ、
 * 既存の画面（研究の照合 /evidence、記事 /asset、版の差分 /asset/<id>/diff）へ直接移るためのリンクを出す。
 * PMID と記事の ID で指定する（研究の GME は DB ごとに違うため、受け渡しの手順書からは PMID で開く）。
 * 判断点や原典の確認範囲の文書（受け渡しの非公開の資料）は DB に取り込まない。この画面はそれを置き換えない。
 */
import type { Db } from '../db.ts';
import { assetDetail, evidenceDetail, type AssetDetail, type EvidenceDetail } from './model.ts';
import { esc, layout, type PageContext } from './render.ts';
import { EDITORIAL_LABEL } from '../../src/lib/labels.ts';
import type { EditorialStatus } from '../types.ts';

export interface SetAsset {
  detail: AssetDetail;
  /** 最後に承認された版（承認は版の内容に結びつく。現在の版と違えば承認し直しが必要） */
  approvedVersionNo: number | null;
  liveVersionNo: number | null;
  inputSourceKinds: string[] | null;
}
export interface SetStudy { pmid: string; detail: EvidenceDetail | null; summary: SetAsset | null }
export interface ReviewSet { studies: SetStudy[]; assets: (SetAsset | { missing: string })[] }

const KIND_JA: Record<string, string> = { metadata: '書誌', abstract: '抄録', fulltext: '本文' };
const SCOPE_JA: Record<string, string> = {
  full_text_checked: '本文の指定箇所（全文全体・全補足の確認ではない）',
  abstract_checked: '原著抄録',
};

async function setAsset(db: Db, assetId: string): Promise<SetAsset | null> {
  const detail = await assetDetail(db, assetId);
  if (!detail) return null;
  const r = (await db.query<{ approved: number | null; live: number | null; kinds: string[] | null }>(
    `SELECT (SELECT max(v.version_no) FROM asset_versions v JOIN review_events e ON e.version_id = v.version_id AND e.action = 'approve' AND e.content_hash = v.content_hash
              WHERE v.asset_id = $1) AS approved,
            (SELECT v.version_no FROM live_assets l JOIN asset_versions v ON v.version_id = l.version_id WHERE l.asset_id = $1) AS live,
            (SELECT ar.input_source_kinds FROM asset_versions v JOIN ai_runs ar ON ar.ai_run_id = v.ai_run_id WHERE v.version_id = $2) AS kinds`,
    [assetId, detail.header.version_id])).rows[0]!;
  return { detail, approvedVersionNo: r.approved === null ? null : Number(r.approved), liveVersionNo: r.live === null ? null : Number(r.live), inputSourceKinds: r.kinds };
}

export async function reviewSet(db: Db, q: { pmids: string[]; assets: string[] }): Promise<ReviewSet> {
  const studies: SetStudy[] = [];
  for (const pmid of q.pmids) {
    const id = (await db.query<{ evidence_id: string }>(`SELECT evidence_id FROM identifiers WHERE id_type='pmid' AND value_normalized=$1`, [pmid])).rows[0]?.evidence_id;
    if (!id) { studies.push({ pmid, detail: null, summary: null }); continue; }
    const sum = (await db.query<{ asset_id: string }>(`SELECT asset_id FROM editorial_assets WHERE primary_evidence_id=$1 AND asset_kind='evidence_summary' ORDER BY asset_id LIMIT 1`, [id])).rows[0];
    studies.push({ pmid, detail: await evidenceDetail(db, id), summary: sum ? await setAsset(db, sum.asset_id) : null });
  }
  const assets: ReviewSet['assets'] = [];
  for (const a of q.assets) assets.push((await setAsset(db, a)) ?? { missing: a });
  return { studies, assets };
}

/** URL の指定を読む。PMID は数字、記事の ID は既存のルートと同じ文字だけ。上限は 20 件 */
export function parseSetQuery(url: URL): { pmids: string[]; assets: string[] } {
  const uniq = (xs: string[]) => [...new Set(xs)].slice(0, 20);
  return {
    pmids: uniq(url.searchParams.getAll('pmid').filter((x) => /^\d{1,9}$/.test(x))),
    assets: uniq(url.searchParams.getAll('asset').filter((x) => /^[A-Za-z0-9_.-]{1,120}$/.test(x))),
  };
}

const badge = (cls: string, text: string) => `<span class="badge ${cls}">${esc(text)}</span>`;
const kinds = (k: string[] | null) => (k ? k.map((x) => KIND_JA[x] ?? x).join('・') : '記録なし');

/** 版・承認・公開の状態の一行と、次に何をすればよいか */
function stateLine(a: SetAsset): string {
  const h = a.detail.header;
  const open = a.detail.issues.filter((i) => i.status === 'open');
  const blocking = open.filter((i) => i.severity === 'blocking').length;
  const counts = { verified: 0, unverified: 0, unmatched: 0 };
  for (const p of a.detail.paragraphs) for (const n of p.numbers) counts[n.status]++;
  const approval = a.approvedVersionNo === null
    ? badge('b-warn', '承認なし')
    : a.approvedVersionNo === h.version_no ? badge('b-ok', `第${h.version_no}版を承認済み`) : badge('b-warn', `承認は第${a.approvedVersionNo}版まで（第${h.version_no}版は未承認）`);
  const diffFrom = a.approvedVersionNo !== null && a.approvedVersionNo < h.version_no ? a.approvedVersionNo : h.version_no > 1 ? h.version_no - 1 : null;
  return `<p>${badge('b-n', EDITORIAL_LABEL[h.editorial_status as EditorialStatus] ?? h.editorial_status)} 第${h.version_no}版（${h.created_by_kind === 'ai' ? 'AI下書き' : '人が編集'}）・${approval}・${a.liveVersionNo === null ? '公開していない' : `公開中は第${a.liveVersionNo}版`}</p>
<p class="counts">本文の数値：${badge('b-ok', `照合済み ${counts.verified}`)} ${badge('b-warn', `未照合 ${counts.unverified}`)} ${badge('b-bad', `根拠なし ${counts.unmatched}`)}・未解決の事項 ${open.length}（重大 ${blocking}）・${h.created_by_kind === 'human' ? '人が編集した版（AI の入力の記録はない）' : `AI の入力：${esc(kinds(a.inputSourceKinds))}`}</p>
<p><a href="/asset/${esc(h.asset_id)}">本文と根拠の照合・承認へ</a>${diffFrom !== null ? `　<a href="/asset/${esc(h.asset_id)}/diff?from=${diffFrom}&amp;to=${h.version_no}">第${diffFrom}版 → 第${h.version_no}版の差分（変更のない段落は折りたたみ）</a>` : '　<span class="note">版は1つだけ（差分なし）</span>'}</p>`;
}

export function renderReviewSet(ctx: PageContext, s: ReviewSet): string {
  const studies = s.studies.map((st) => {
    if (!st.detail) return `<section class="issue blocking"><h3>PMID ${esc(st.pmid)}</h3><p>この DB にありません（受け渡しを取り込む前か、PMID の誤り）。</p></section>`;
    const d = st.detail;
    const back = `/evidence/${esc(d.header.evidence_id)}`;
    const verified = d.outcomes.filter((o) => o.verified_by).length;
    const open = d.issues.filter((i) => i.status === 'open');
    const scope = st.summary?.detail.extra['verification_scope'];
    const outcomes = d.outcomes.map((o) => `<li><a href="${back}#o${o.outcome_id}">${esc(o.name)}</a> ${o.verified_by ? badge('b-ok', '照合済み（取込で上書きしない）') : badge('b-warn', '未照合')}<span class="note">・${esc(o.locator?.section ?? '位置の記録なし')}${o.extracted_by_kind === 'human' ? '・人が入力' : ''}</span></li>`).join('');
    return `<section aria-labelledby="st-${esc(st.pmid)}"><h3 id="st-${esc(st.pmid)}">${esc(d.header.title_ja ?? d.header.title_original)}</h3>
<p class="note">PMID ${esc(st.pmid)}・<a href="${back}">${esc(d.header.evidence_id)} の照合画面へ</a>・AI 下書きの確認範囲：${esc(typeof scope === 'string' ? SCOPE_JA[scope] ?? scope : '記録なし')}</p>
<p class="counts">結果の数値：照合済み ${verified}/${d.outcomes.length}・構造化項目：照合済み ${d.fields.filter((f) => f.verified_by).length}/${d.fields.length}・研究の未解決の事項 ${open.length}（重大 ${open.filter((i) => i.severity === 'blocking').length}）</p>
<details><summary>結果の数値（${d.outcomes.length}）と原著の位置</summary><ul>${outcomes || '<li>結果の記録はありません。</li>'}</ul></details>
${st.summary ? `<h4>編集部の要約</h4>${stateLine(st.summary)}` : '<p class="note">要約の下書きはありません。</p>'}</section>`;
  }).join('');
  const assets = s.assets.map((a) => ('missing' in a
    ? `<section class="issue blocking"><h3>${esc(a.missing)}</h3><p>この DB にありません（受け渡しを取り込む前か、ID の誤り）。</p></section>`
    : `<section aria-labelledby="as-${esc(a.detail.header.asset_id)}"><h3 id="as-${esc(a.detail.header.asset_id)}">${esc(a.detail.header.title)}</h3>
<p class="note">${a.detail.header.audience === 'public' ? '一般向け' : '医療者向け'}・${esc(a.detail.header.asset_id)}</p>${stateLine(a)}</section>`)).join('');
  return layout(ctx, '監修のまとまり', `<p><a href="/">← 一覧</a></p>
<h1>監修のまとまり</h1>
<p class="note">指定した研究・記事の、DB の現在の状態です。新しい記録は作りません。承認は版の内容に結びつくため、承認より新しい版は差分を確かめて承認し直します。変更がないことは照合済みを意味しません（未照合の数値は原著で確かめます）。判断点と原典の確認範囲は受け渡しの非公開の資料を見てください。</p>
<h2>研究（${s.studies.length}）</h2>${studies || '<p class="note">研究の指定はありません（?pmid=…）。</p>'}
<h2>記事（${s.assets.length}）</h2>${assets || '<p class="note">記事の指定はありません（?asset=…）。</p>'}`);
}
