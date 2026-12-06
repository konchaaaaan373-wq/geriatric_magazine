import type { ReferenceBundle, ReferenceCriterion, ReferenceParagraph } from './types.ts';
import { criterionText, referenceIssues } from './validate.ts';

const esc = (v: unknown) => String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const sex = { male:'男性', female:'女性', all:'共通', as_reported:'原典の区分' };
const role = { definition:'定義', case_finding:'症例発見', diagnostic_component:'診断構成要素', severity:'重症度', assessment:'評価尺度', outcome:'アウトカム' };
const check = { primary_checked:'AIが原典の指定箇所を確認', official_summary_checked:'公式解説のみ・原典表は未確認', not_accessible:'原典の数値未確認' };
export function renderReferenceIndex(b: ReferenceBundle, globalCss: string): string {
  return `<!doctype html>
<html lang="ja" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>基本概念・編集候補 | 老年医学マガジン</title>
<style>${globalCss}
main{max-width:65rem;margin:0 auto;padding:2rem 1rem}
header{border-bottom:1px solid var(--rule-strong);font:700 1.5rem var(--font-serif);padding-bottom:1rem}
h1{font:700 clamp(1.7rem,4vw,2.5rem)/1.5 var(--font-serif);margin:2rem 0 1rem}
h2{font-size:1.375rem}
ul{list-style:none;padding:0}
li{padding:1.25rem 0;border-top:1px solid var(--rule)}
a{display:inline-block;min-height:44px;align-content:center}
p{max-width:40rem;font-size:1.0625rem;line-height:1.9}.notice{font-size:.875rem;background:var(--status-draft-bg);color:var(--status-draft-ink);padding:.75rem}.meta{font-size:.875rem;color:var(--ink-2)}</style>
</head>
<body>
<main>
<header>老年医学マガジン</header>
<p class="notice">
<strong>編集候補・未監修</strong>　公開サイトではありません。AI整理と人の医学監修を区別します。</p>
<h1>基本概念リファレンス</h1>
<p>定義を確かめる。版を選んで、評価方法と診断基準を比較する。必要な原典へすぐに戻れる入口です。</p>
<ul>${b.pages.map((p) => `<li>
<h2>
<a href="${esc(p.id)}.html">${esc(p.title)}</a>
</h2>
<p>${esc(p.dek)}</p>
<p class="meta">原典確認日 ${esc(b.checked_on)}／医学監修・権利の裁定待ち</p>
</li>`).join('')}</ul>
<p class="meta">この資料に承認・公開の操作はありません。恒久URLと共通Assetへの取り込みは統合担当の確認後に決めます。</p>
</main>
</body>
</html>`;
}
export function renderReferenceReview(b: ReferenceBundle, globalCss: string, pageId?: string): string {
  const cited = (p: ReferenceParagraph) => `<p>${esc(p.text)} <span class="citations">${p.citations.map((c) => {
    const index = b.sources.findIndex((s) => s.id === c.source_id);
    return `<a href="#source-${esc(c.source_id)}" aria-label="原典 ${index + 1}：${esc(b.sources[index]?.title ?? c.source_id)}" title="${esc(c.locator)}">[${index + 1}]</a>`;
  }).join(' ')}</span>
</p>`;
  const row = (c: ReferenceCriterion) => `<tr>
<th scope="row">${esc(c.component)}<span class="sub">${esc(role[c.role])}</span>
</th>
<td>${esc(sex[c.sex])}<span class="sub">${esc(c.age)}<br>${esc(c.population)}</span>
</td>
<td>
<strong class="value">${esc(criterionText(c))}</strong>
<span class="sub">${esc(c.method)}<br>${esc(c.normalization)}</span>
</td>
<td>
<span class="state">${esc(check[c.ai_check])}</span>
<p>${esc(c.note)}</p>
<a href="#source-${esc(c.source_id)}">原典・利用条件</a>
<span class="sub">${esc(c.locator)}</span>
</td>
</tr>`;
  const pages = b.pages.filter((p) => pageId === undefined || p.id === pageId).map((p) => {
    const editions = [...new Set(p.criteria.map((c) => c.edition))];
    return `<article id="page-${esc(p.id)}">
<header class="ref-head">
<p class="eyebrow">基本概念・医療者向け</p>
<h1>${esc(p.title)}</h1>
<p class="dek">${esc(p.dek)}</p>
<p class="metadata">AI編集候補・未監修／原典確認日 ${esc(b.checked_on)}</p>
</header>
<nav class="jump" aria-label="${esc(p.title)}の内容">
<a href="#${esc(p.id)}-definition">定義</a>
<a href="#${esc(p.id)}-criteria">基準を比較</a>
<a href="#${esc(p.id)}-history">変遷</a>
<a href="#sources">原典</a>
</nav>
<section id="${esc(p.id)}-definition" tabindex="-1" class="definition">
<h2>定義</h2>${cited(p.definition)}</section>
<div class="concept-map" role="img" aria-label="定義、症例発見、診断、重症度を分け、すべてを原典に結び付けて読む">
<strong>定義</strong>
<strong>症例発見</strong>
<strong>診断</strong>
<strong>重症度・転帰</strong>
<span>同じ意味の言葉として扱わず、目的と版を確認する</span>
</div>${p.sections.map((s) => `<section id="${esc(s.id)}" class="prose">
<h2>${esc(s.heading)}</h2>${s.paragraphs.map(cited).join('')}</section>`).join('')}<section id="${esc(p.id)}-criteria" tabindex="-1">
<h2>基準を比較する</h2>
<p class="prose">性別・年齢・測定法・補正法・不等号を一組で確認します。公式解説から整理した値は、原典の数値表との照合が済んだ値と区別しています。ここから診断や公開の可否を自動判定する機能はありません。</p>${editions.map((e) => `<h3>${esc(e)}</h3>
<div class="table-wrap" tabindex="0" role="region" aria-label="${esc(e)}の基準表・横スクロール可能">
<table>
<caption>${esc(e)}：版をまたいで閾値を流用しない</caption>
<thead>
<tr>
<th scope="col">何を測るか</th>
<th scope="col">対象</th>
<th scope="col">閾値・方法</th>
<th scope="col">確認範囲・原典</th>
</tr>
</thead>
<tbody>${p.criteria.filter((c) => c.edition === e).map(row).join('')}</tbody>
</table>
</div>`).join('')}</section>
<section id="${esc(p.id)}-history" tabindex="-1" class="prose">
<h2>概念と基準の変遷</h2>
<ol class="timeline">${p.timeline.map((t) => `<li>
<strong>${esc(t.year)}</strong>
<span>${esc(t.text)} ${t.citations.map((c) => `<a href="#source-${esc(c.source_id)}">原典</a>`).join('・')}</span>
</li>`).join('')}</ol>
</section>
<details class="review">
<summary>人の監修で先に確認すること</summary>
<ul>${p.review_questions.map((q) => `<li>${esc(q)}</li>`).join('')}</ul>
</details>
<section class="prose">
<h2>関連する知識・既存研究</h2>
<ul>${p.related.map((l) => `<li>
<a href="${esc(l.url)}" rel="noopener noreferrer">${esc(l.label)}</a>
</li>`).join('')}</ul>
</section>
</article>`;
  }).join('');
  const issues = referenceIssues(b);
  return `<!doctype html>
<html lang="ja" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; base-uri 'none'; form-action 'none'">
<meta name="description" content="老年医学マガジンの基本概念・原典照合用の非公開編集候補">
<title>${esc(b.pages.find((p) => p.id === pageId)?.title ?? "基本概念リファレンス")}・編集用 | 老年医学マガジン</title>
<style>${globalCss}
[hidden]{display:none!important}
.ref-shell{max-width:74rem;margin:auto;padding:1rem clamp(1rem,3vw,3rem)}
.editorial-banner{font-size:.875rem;background:var(--status-draft-bg);color:var(--status-draft-ink);padding:.6rem 1rem;border-bottom:1px solid var(--rule)}
.masthead{font:700 1.5rem var(--font-serif);border-bottom:1px solid var(--rule-strong);padding:1rem 0}
.catalog{display:flex;gap:1rem;flex-wrap:wrap;margin:1rem 0}.catalog a,.jump a{display:inline-flex;min-height:44px;align-items:center}
article{padding:2rem 0 3rem;border-bottom:2px solid var(--rule-strong);scroll-margin-top:1rem}
.ref-head{max-width:50rem}
.eyebrow{color:var(--pro);font-weight:700;font-size:.875rem}
h1{font:700 clamp(1.7rem,4vw,2.5rem)/1.5 var(--font-serif);text-wrap:balance;letter-spacing:.025em;margin:.4rem 0 1rem}
h2{font-size:1.375rem;margin:2.5rem 0 .8rem}
h3{font-size:1.125rem;margin:1.6rem 0 .5rem}
.dek{font-size:1.125rem}.metadata,.sub,.state{font-size:.875rem}
.sub{display:block;color:var(--ink-2);margin-top:.25rem}
.jump{display:flex;gap:1.5rem;flex-wrap:wrap;border-block:1px solid var(--rule);margin:1.5rem 0;line-height:1.4}.prose,.definition{max-width:40rem;font-size:1.0625rem;line-height:1.9}
.definition{border-left:3px solid var(--pro);padding-left:1rem}.definition h2{margin-top:0}
.citations{white-space:nowrap;font-size:.875rem}
.concept-map{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));max-width:56rem;gap:.5rem;margin:2rem 0;padding:1rem 0;border-block:1px solid var(--pro)}.concept-map strong{font-size:.95rem;color:var(--pro)}.concept-map span{grid-column:1/-1;font-size:.875rem}
.table-wrap{overflow-x:auto;overscroll-behavior-x:contain;margin-bottom:1rem}
table{width:100%;border-collapse:collapse;min-width:42rem;font-size:.9375rem}
caption{text-align:left;font-size:.875rem;padding:.4rem 0;color:var(--ink-2)}
td,th{text-align:left;vertical-align:top;border-bottom:1px solid var(--rule);padding:.7rem .8rem;line-height:1.6}thead th{border-top:2px solid var(--rule-strong);background:var(--paper-sunk);font-size:.875rem}tbody th{width:18%}td:nth-child(2){width:20%}td:nth-child(3){width:25%}
.value{white-space:nowrap;font-variant-numeric:tabular-nums}
.state{background:var(--status-draft-bg);color:var(--status-draft-ink);padding:.1rem .3rem}.table-wrap p{margin:.35rem 0}
.timeline{padding-left:0;list-style:none}.timeline li{display:grid;grid-template-columns:5rem 1fr;gap:1rem;padding:.75rem 0;border-bottom:1px solid var(--rule)}
details{margin:2rem 0;padding:1rem;border-block:1px solid var(--rule)}
summary{cursor:pointer;font-weight:700;min-height:44px;align-content:center}
.sources{max-width:55rem}.sources li{padding:1rem 0;scroll-margin-top:1rem}.sources p{margin:.3rem 0}
.source-meta{font-size:.875rem;color:var(--ink-2)}.review ul{max-width:45rem}
.footer{font-size:.875rem;padding:2rem 0}.skip:focus{position:static}
.skip{position:absolute;left:-9999px}@media(max-width:40rem){.concept-map{grid-template-columns:1fr 1fr}
.jump{gap:0 1rem}.timeline li{grid-template-columns:4rem 1fr}
.ref-shell{padding-inline:1rem}
article{padding-top:1rem}
.metadata{line-height:1.8}}@media print{.editorial-banner{position:static}
.table-wrap{overflow:visible}
table{min-width:0}
article{break-after:page}details>*{display:block}}
</style>
</head>
<body>
<a class="skip" href="#main">本文へ移動</a>
<div class="editorial-banner">
<strong>編集用・未監修</strong>　公開サイトではありません。AIによる原典整理は人の医学監修・公開許可ではありません。</div>
<div class="ref-shell">
<header class="masthead">老年医学マガジン</header>
<nav class="catalog" aria-label="基本概念">${b.pages.map((p) => `<a href="${pageId ? esc(p.id)+'.html' : '#page-'+esc(p.id)}">${esc(p.title)}</a>`).join('')}<a href="#sources">原典一覧</a>
</nav>
<main id="main" tabindex="-1">${pages}<section id="sources" tabindex="-1" class="sources">
<h2>原典・確認範囲・利用条件</h2>
<p>閲覧できることと、図表・質問票・翻訳を再利用できることを分けています。尺度の画像・全文は収録していません。</p>
<ol>${b.sources.map((s) => `<li id="source-${esc(s.id)}" tabindex="-1">
<a href="${esc(s.url)}" rel="noopener noreferrer">${esc(s.title)}</a>
<p class="source-meta">${esc(s.edition)}／${esc(s.scope)}／${esc(s.checked_on)}確認${s.doi ? '／DOI '+esc(s.doi):''}${s.pmid ? '／PMID '+esc(s.pmid):''}</p>
<p class="text-links">${esc(s.rights.note)} <a href="${esc(s.rights.basis_url)}">利用条件の根拠</a>
</p>
</li>`).join('')}</ol>
</section>
<details>
<summary>機械的に抽出した未確認事項（${issues.length}件・医学的裁定ではない）</summary>
<ul>${issues.map((i) => `<li>
<code>${esc(i.entry_id)}</code>：${esc(i.message)}</li>`).join('')}</ul>
</details>
</main>
<footer class="footer">この資料に承認操作はありません。更新・公開には共通の監修・DBゲートを使用します。<br>表の横スクロールはキーボードでも操作できます。模式版と実原典を扱う版の出力先は分けてください。</footer>
</div>
</body>
</html>`;
}
