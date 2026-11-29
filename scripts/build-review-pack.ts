import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import type { ClinicalEvidence } from "../pipeline/import/work-types.ts";
import { validateReview, validateArticleManifest, safeArticlePath, type QualityReview, type ArticleManifestEntry } from "../pipeline/review/work-review.ts";
import { reviewDelta, makeReviewCheckpoint, type ReviewCheckpoint } from '../pipeline/review/review-checkpoint.ts';
import { formatMetric } from "../pipeline/review/review-format.ts";
const q = JSON.parse(
  await readFile("data/work-import/quality-review.json", "utf8"),
) as QualityReview;
const data = JSON.parse(
  await readFile("data/work-import/clinical-evidence.json", "utf8"),
) as ClinicalEvidence[];
const articles = new Map<string, string>();
for (const a of q.articles) {
  if (!safeArticlePath(a.path)) throw new Error('Unsafe article path');
  articles.set(a.path, await readFile(resolve("data/work-import", a.path), "utf8"));
}
const manifest = JSON.parse(await readFile('data/work-import/article-manifest.json', 'utf8')) as ArticleManifestEntry[];
const errors = [...validateReview(q, data, articles), ...validateArticleManifest(q, manifest)];
if (errors.length) throw Error(errors.join("\n"));
const out = resolve(process.argv[2] ?? "review-output/current");
await mkdir(out, { recursive: true });
const { readdir } = await import("node:fs/promises");
if ((await readdir(out)).length) throw new Error("Review output must be empty; preserve previous packets for comparison.");
const sourceRef =
  process.env["REVIEW_SOURCE_REF"] ??
  "Work branch: review current tree before integration";
const baseline = JSON.parse(await readFile(process.argv[3] ?? 'data/work-import/integrated-review-baseline.json', 'utf8')) as ReviewCheckpoint;
const delta = reviewDelta(q, data, articles, baseline);
const changedStudies = new Set(delta.studies.filter((x) => x.changed).map((x) => x.id));
const changedArticles = new Set(delta.articles.filter((x) => x.changed).map((x) => x.id));
const esc = (x: unknown) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const csv = (rows: unknown[][]) =>
  "\uFEFF" +
  rows
    .map((row) =>
      row
        .map((v) => {
          let s = String(v ?? "");
          if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
          return '"' + s.replaceAll('"', '""') + '"';
        })
        .join(","),
    )
    .join("\r\n") +
  "\r\n";
const studyRows: unknown[][] = [
  [
    "evidence_id",
    "PMID",
    "title",
    "scope",
    "checked_sections",
    "population_allocation",
    "estimand_analysis",
    "limits_applicability",
    "license",
    "license_source",
    "focused_review",
    "human_status",
    "source_url",
  ],
];
const numericRows: unknown[][] = [
  [
    "evidence_id",
    "PMID",
    "metric_index",
    "outcome",
    "reported_estimate",
    "unit",
    "CI_or_interval",
    "population",
    "comparison",
    "timepoint",
    "verification",
    "source_url",
    "locator",
    "note",
  ],
];
const articleRows: unknown[][] = [
  [
    "article_id",
    "version",
    "paragraph_index",
    "kind",
    "paragraph",
    "evidence_ids",
    "source_locators",
    "status",
  ],
];
let md =
  "# 老年医学マガジン｜監修前レビュー資料\n\n20研究・32数値・6記事。件数を追加せず再照合した。**全件がAI補助の自己検証で、人間による医学監修・公開承認ではない。**\n\nソース: " +
  sourceRef +
  "\n\n## 最初に判断する点\n\n- OPTiMISEのSBP差CI下限は抄録1.1と本文表3の1.0で不一致。記事は双方を明記し公開前の確認を残す。\n- BWITは60割付/58解析、Methodsのfrail限定と表1の前フレイルの混在。群ORの広いCIとordinal主効果を確認する。\n- GERICOは153登録後の142解析。毒性中止3人を含む除外の時点とITT適合性を確認する。\n- GerED-21は暦週割付・群逸脱・後ろ向き登録・分散推定。死亡の解析差を単純化しない。\n- SENATOR訂正内容はAIが確認。OPERAMとともに人間の裁定は未完。\n- EHR研究の登録番号9桁は一次資料でも未解決。別試験の番号を代入しない。\n\n## 共通の監修手順\n\n1. 該当する研究カードの出典・確認範囲と赤字相当の不一致を先に読む。\n2. 論文の解釈・高齢者への適用・記事の主張が妥当か判断する。未確認の全文/補足を確認済みとしない。\n3. 記事は47段落の根拠対応を確認する。文脈上の対応と、直接の研究結果を区別する。\n4. 修正後の本文・根拠に対して、正本システム上で本人が監修・承認する。この資料は承認操作を提供しない。\n\n正式なRoB/GRADEは未実施。機械の一致検査を医学的正しさの証明にしない。NC/ND・不明な条件の原文翻訳/転載/外部AI送信を一括許可しない。\n\n## 研究別\n\n";
md += `前回から変更：研究 ${changedStudies.size}件・記事 ${changedArticles.size}本（基準 ${baseline.source_ref}）。同一hashは監修済みを意味しません。\n\n`;
const cards: string[] = [];
for (const r of [...q.evidence].sort(
  (a, b) => Number(b.priority === "focused") - Number(a.priority === "focused"),
)) {
  const e = data.find((x) => x.evidence_id === r.evidence_id)!;
  const scope =
    r.source_scope === "abstract_rechecked"
      ? "抄録再照合"
      : "本文の該当箇所を追加照合";
  studyRows.push([
    r.evidence_id,
    r.pmid,
    e.title_ja,
    scope,
    r.checked_sections.join(" / "),
    r.method_checks.population_and_allocation,
    r.method_checks.estimand_and_analysis,
    r.method_checks.limits_and_applicability,
    r.rights.license_label,
    r.rights.license_source_url,
    r.priority,
    "人間監修待ち",
    r.source_urls[0],
  ]);
  const nums = e.metrics
    .map((m, i) => {
      const review = r.metric_reviews.find((x) => x.metric_index === i)!;
      const s = formatMetric(m);
      numericRows.push([
        r.evidence_id,
        r.pmid,
        i,
        m.label,
        m.estimate,
        m.unit,
        s,
        m.population,
        m.comparison,
        m.timepoint,
        review.status,
        m.source_ref,
        m.source_locator,
        m.note,
      ]);
      return `<li><strong>${esc(m.label)}</strong>：${esc(s)}<br><span class="small">${esc(m.population)}／${esc(m.timepoint)}<br>${esc(m.comparison)}<br>位置：${esc(m.source_locator)}<br>${esc(m.note)}</span>${review.status === "source_discrepancy" ? '<p class="issue">抄録と本文の記載不一致：裁定待ち</p>' : ""}</li>`;
    })
    .join("");
  const findings = r.findings
    .map(
      (f) =>
        `<li><strong>${esc(f.id)}</strong> ${esc(f.observation)}<br>${esc(f.action)}</li>`,
    )
    .join("");
  cards.push(
    `<article class="study" data-changed="${changedStudies.has(r.evidence_id)}" data-priority="${r.priority}" data-search="${esc([e.title_ja, e.title_original, r.pmid, ...e.topics].join(" "))}"><div class="badges"><span>${esc(scope)}</span><span>${esc(r.rights.license_label)}</span>${r.priority === "focused" ? "<b>先に確認する研究</b>" : ""}</div><h2>${esc(e.title_ja)}</h2><p class="small">PMID ${r.pmid} · ${e.publication_year} · ${esc(e.journal)}</p><p>${esc(r.method_checks.population_and_allocation)}</p><p>${esc(r.method_checks.estimand_and_analysis)}</p><ul class="metrics">${nums}</ul><details><summary>方法・限界・権利と確認点</summary><p>${esc(r.method_checks.limits_and_applicability)}</p><p>確認した箇所：${esc(r.checked_sections.join("、"))}</p><ul>${findings}</ul><p>ライセンス根拠：<a href="${esc(r.rights.license_source_url)}" target="_blank" rel="noopener noreferrer">当該論文の権利情報</a></p><p>${esc(r.rights.condition)}</p><p class="small">全文収集・外部AI API送信・原文翻訳・図表転載は、この資料で有効化していない。独自の事実要約も公開前の編集・権利確認待ち。</p></details><p><a href="${esc(r.source_urls[0])}" target="_blank" rel="noopener noreferrer">原著の書誌・抄録へ</a>${e.identifiers.pmcid ? ` · <a href="https://pmc.ncbi.nlm.nih.gov/articles/${esc(e.identifiers.pmcid)}/" target="_blank" rel="noopener noreferrer">本文の所在</a>` : ""}</p></article>`,
  );
  md += `### ${e.title_ja}（PMID ${r.pmid}）\n\n${scope}。確認範囲：${r.checked_sections.join(" / ")}。人間監修待ち。\n\n- 対象・割付：${r.method_checks.population_and_allocation}\n- 解析：${r.method_checks.estimand_and_analysis}\n- 限界・適用：${r.method_checks.limits_and_applicability}\n`;
  for (const m of e.metrics)
    md += `- ${m.label}：${formatMetric(m)}。${m.population}、${m.timepoint}。位置：${m.source_locator}。${m.note}\n`;
  for (const f of r.findings)
    md += `- **${f.id}**：${f.observation} ${f.action}\n`;
  md += `- 権利：${r.rights.license_label}。根拠：${r.rights.license_source_url}。${r.rights.condition}\n- 原著：${r.source_urls.join(" / ")}\n\n`;
}
md +=
  "## 6記事・段落ごとの確認\n\n引用番号に明示された根拠と、文脈を説明する編集上の解釈を区別した。自動マッピングの存在を主張の正しさと同一視しない。\n\n";
const articleCards = q.articles
  .map((a) => {
    md += `### ${a.asset_id}（第${a.version}版）\n\n`;
    const paras = a.paragraphs
      .map((p) => {
        articleRows.push([
          a.asset_id,
          a.version,
          p.paragraph_index,
          p.kind,
          p.text,
          p.evidence_ids.join(" / "),
          JSON.stringify(p.source_locators),
          "needs_human_review",
        ]);
        md += `- 段落${p.paragraph_index + 1} [${p.kind}]：${p.text}\n  根拠ID：${p.evidence_ids.join("、")}。${p.basis}\n`;
        return `<details><summary>段落${p.paragraph_index + 1}：${esc(p.kind === "source_linked_claim" ? "引用付き主張" : p.kind === "disclosure" ? "確認範囲の開示" : "文脈・編集上の解釈（確認対象）")}</summary><p>${esc(p.text)}</p><p class="small">根拠候補：${esc(p.evidence_ids.join("、"))}。${esc(p.basis)}</p>${p.source_locators.map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.evidence_id)}</a> `).join("")}</details>`;
      })
      .join("");
    return `<article class="article-card" data-changed="${changedArticles.has(a.asset_id)}"><h3>${esc(a.asset_id)}</h3><p class="small">第${a.version}版 · ${esc(a.audience)} · 未監修</p>${paras}</article>`;
  })
  .join("");
const html = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>監修前レビュー｜老年医学マガジン</title>
<style>*{box-sizing:border-box}
body{margin:0;color:#172e31;background:#f6f7f5;font-family:system-ui,-apple-system,"Noto Sans JP",sans-serif;line-height:1.75}
main{max-width:1180px;margin:auto;padding:32px 24px 64px}
h1{font-size:clamp(25px,4vw,38px);line-height:1.4}
h2{font-size:21px;line-height:1.55}header{border-bottom:3px solid #244f52;padding-bottom:24px}
.lead{max-width:850px}
.notice{border-left:4px solid #9c5a16;background:#fff7e8;padding:14px 18px}
.controls{display:flex;flex-wrap:wrap;gap:16px;align-items:center;padding:24px 0}
.controls input[type=search]{font-size:16px;padding:10px;width:min(440px,100%)}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px}
.study,.article-card{background:white;border:1px solid #ccd6d3;padding:22px;overflow-wrap:anywhere}
.badges{display:flex;flex-wrap:wrap;gap:6px;font-size:12px}
.badges span{background:#edf2f1;padding:3px 8px}
.badges b{background:#fff0cf;padding:3px 8px;color:#784600}
.small{font-size:14px;color:#455e61}
.metrics{padding-left:20px}
.metrics li{margin:16px 0}
.issue{color:#8c3500;font-weight:650}details{border-top:1px solid #d6deda;padding:12px 0}summary{cursor:pointer;color:#214f54;font-weight:600}a{color:#006071;text-decoration-thickness:1px;text-underline-offset:3px}a:focus-visible,input:focus-visible,summary:focus-visible{outline:3px solid #db8c26;outline-offset:3px}
.article-card{margin:18px 0}[hidden]{display:none!important}
@media(max-width:700px){main{padding:22px 16px}
.grid{grid-template-columns:1fr}
.study,.article-card{padding:18px}}</style>
</head>
<body>
<main>
<header>
<p>老年医学マガジン · 編集候補</p>
<h1>監修前レビュー<br>20研究・6記事の根拠を確かめる</h1>
<p class="lead">全32数値と47段落を対応づけた確認資料です。既存成果のAI補助による<strong>自己検証</strong>で、独立した医学監修・人間の公開承認ではありません。</p>
<p class="small">確認日 ${esc(q.checked_on)} · ソース ${esc(sourceRef)}</p>
</header>
<p class="small">前回から変更：研究 ${changedStudies.size}件・記事 ${changedArticles.size}本。基準 ${esc(baseline.source_ref)}。変更なしも監修前です。</p>
<nav>
<p>
<a href="#studies">20研究を確認</a> · <a href="#article-review">6記事の段落へ</a>
</p>
</nav>
<section class="notice">
<strong>先に確認する点</strong>
<p>OPTiMISEの抄録/本文CI不一致、BWITの対象定義と解析58人、GERICOの登録後除外、GerED-21の週割付、2件の訂正裁定、EHR研究の登録番号を先に確認します。全件が監修・権利確認待ちです。</p>
<p>この資料から承認・公開はできません。修正後の本文・根拠を、正本の認証された人間の操作で承認してください。</p>
</section>
<div class="controls">
<label>研究を探す <input id="query" type="search" placeholder="PMID・日本語・英語" aria-label="研究を検索">
</label>
<label>
<input id="focus" type="checkbox"> 先に確認する研究だけ</label>
<label>
<input id="changed" type="checkbox"> 前回から変更のある研究・記事だけ</label>
<span id="count" role="status" aria-live="polite">20研究</span>
</div>
<section class="grid" id="studies" aria-label="研究別の確認">${cards.join("")}</section>
<section id="article-review">
<h2>6記事の段落と根拠</h2>
<p>本文は第2版の編集候補。生活場面・編集上の解釈・研究で検証された内容を区別して確認してください。</p>${articleCards}</section>
<section>
<h2>引き継ぐメモ</h2>
<p>原著での確認点や修正案を、研究ID・記事IDとともに書き留めます。保存は手動です。メモは承認記録になりません。</p>
<label for="review-notes">確認点・修正案</label>
<textarea id="review-notes" rows="6" style="display:block;width:100%;font:inherit">
</textarea>
<button id="export-notes" type="button" style="min-height:44px;font:inherit;margin-top:12px">メモをJSONで保存</button>
</section>
<footer class="small">
<p>正式なRoB/GRADEは未実施。抄録のみの再照合を、全文・補足・登録原票までの確認と表示しません。ライセンスは当該論文のものだけを使い、引用している別の論文の条件を引き継ぎません。</p>
</footer>
</main>
<script>const query=document.getElementById('query'),focus=document.getElementById('focus'),changed=document.getElementById('changed'),articleRows=[...document.querySelectorAll('.article-card')],rows=[...document.querySelectorAll('.study')];function apply(){const terms=query.value.normalize('NFKC').toLowerCase().trim().split(/\\s+/).filter(Boolean);let n=0;for(const r of rows){const s=r.dataset.search.normalize('NFKC').toLowerCase();r.hidden=!(terms.every(t=>s.includes(t))&&(!focus.checked||r.dataset.priority==='focused')&&(!changed.checked||r.dataset.changed==='true'));if(!r.hidden)n++}for(const r of articleRows)r.hidden=changed.checked&&r.dataset.changed!=='true';document.getElementById('count').textContent=n+'研究'}query.addEventListener('input',apply);focus.addEventListener('change',apply);changed.addEventListener('change',apply);document.getElementById('export-notes').addEventListener('click',()=>{const data={kind:'review_notes_only',not_human_medical_approval:true,checkpoint:${JSON.stringify(makeReviewCheckpoint(q, data, articles, sourceRef)).replaceAll('<', '\u003c')},note:document.getElementById('review-notes').value};const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='Review_Notes.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)});</script>
</body>
</html>`;
for (const [name, text] of [
  ["Review_Delta.json", JSON.stringify(delta, null, 2) + "\n"],
  ["Review_Checkpoint.json", JSON.stringify(makeReviewCheckpoint(q, data, articles, sourceRef), null, 2) + "\n"],
  ["Medical_Review_Pack.md", md],
  ["Medical_Review_Pack.html", html],
  ["Review_Study_Matrix.csv", csv(studyRows)],
  ["Review_Numeric_Matrix.csv", csv(numericRows)],
  ["Review_Article_Map.csv", csv(articleRows)],
] as const)
  await writeFile(join(out, name), text);
console.log(
  JSON.stringify({
    studies: q.evidence.length,
    metrics: numericRows.length - 1,
    articles: q.articles.length,
    paragraphs: articleRows.length - 1,
    output: out,
    human_approved: 0,
  }),
);
