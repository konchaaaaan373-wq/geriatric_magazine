"use strict";
const data = JSON.parse(document.getElementById("evidence-data").textContent),
  form = document.getElementById("filters"),
  results = document.getElementById("results"),
  dialog = document.getElementById("detail"),
  body = document.getElementById("detail-body");
const labels = {
    cga: "CGA",
    frailty: "フレイル・生活機能",
    polypharmacy: "薬剤・多疾患",
  },
  escapeHtml = (s) =>
    String(s ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
const norm = (s) =>
  String(s)
    .normalize("NFKC")
    .toLocaleLowerCase("ja")
    .replace(/\s+/g, " ")
    .trim();
function metric(m) {
  let x = m.measure + " " + m.estimate + (m.unit ? " " + m.unit : "");
  if (m.ci95) x += " (95%CI " + m.ci95.join("–") + ")";
  if (m.reported_interval) {
    const i = m.reported_interval;
    x +=
      " (" +
      i.confidence_level +
      "% " +
      (i.side === "two_sided" ? "両側" : "片側") +
      "CI " +
      (i.lower_unbounded ? "−∞" : i.lower) +
      "–" +
      (i.upper_unbounded ? "∞" : i.upper) +
      ")";
  }
  return x;
}
function scope(e) {
  return e.verification.scope === "full_text_checked"
    ? "本文の指定範囲を確認"
    : "抄録のみ確認";
}
let lastTrigger = null;
function render() {
  const q = norm(document.getElementById("q").value).split(" ").filter(Boolean),
    topic = document.getElementById("topic").value,
    year = +document.getElementById("year").value;
  const found = data
    .filter(
      (e) =>
        (!topic || e.topics.includes(topic)) &&
        e.publication_year >= year &&
        q.every((t) =>
          norm(
            [
              e.title_original,
              e.title_ja,
              e.interpretation,
              e.study_design,
              ...e.topics,
              e.identifiers.pmid,
              e.identifiers.doi,
            ].join(" "),
          ).includes(t),
        ),
    )
    .sort(
      (a, b) =>
        b.publication_year - a.publication_year ||
        a.evidence_id.localeCompare(b.evidence_id),
    );
  document.getElementById("count").textContent =
    found.length + "件 / 編集候補20件";
  results.innerHTML = found.length
    ? found
        .map((e) => {
          const m = e.metrics[0];
          return `<article class="research"><div class="year">${e.publication_year}<span class="topic">${escapeHtml(labels[e.topics[0]])}</span></div><div><h3><button type="button" class="open" data-evidence="${escapeHtml(e.evidence_id)}">${escapeHtml(e.title_ja)}</button></h3><p class="meta"><span class="badge">${escapeHtml(scope(e))}</span>${escapeHtml(e.study_design)} · ${e.population.sample_size.toLocaleString("ja")}人</p><p class="summary">${escapeHtml(e.interpretation)}</p><p class="meta">${escapeHtml(e.journal)}</p></div><div class="result">${escapeHtml(m.label)}<span class="metric">${escapeHtml(metric(m))}</span><span>${escapeHtml(m.timepoint)}</span>${e.integrity_check.status === "notice_requires_human_review" ? '<p class="alert">訂正通知あり・確認待ち</p>' : ""}<div class="source"><a href="https://pubmed.ncbi.nlm.nih.gov/${e.identifiers.pmid}/" target="_blank" rel="noopener noreferrer">PubMed ↗</a><a href="https://doi.org/${escapeHtml(e.identifiers.doi)}" target="_blank" rel="noopener noreferrer">原著 DOI ↗</a></div></div></article>`;
        })
        .join("")
    : '<div class="empty">一致する研究はありません。別の言葉を試すか、条件を解除してください。</div>';
}
function openEvidence(id, trigger) {
  const e = data.find((e) => e.evidence_id === id);
  if (!e) return;
  lastTrigger = trigger;
  body.innerHTML = `<p class="eyebrow">${escapeHtml(labels[e.topics[0]])} / ${e.publication_year}</p><h2 id="detail-title">${escapeHtml(e.title_ja)}</h2><p class="notice"><strong>人間の監修待ち</strong> · ${escapeHtml(scope(e))}</p><p>${escapeHtml(e.research_question)}</p><h3>対象と方法</h3><p>${escapeHtml(e.study_design)}。${escapeHtml(e.population.age)}。${escapeHtml(e.population.frailty)}。${escapeHtml(e.population.comorbidities)}。</p><dl><dt>介入</dt><dd>${escapeHtml(e.pico.intervention)}</dd><dt>比較</dt><dd>${escapeHtml(e.pico.comparator)}</dd></dl><h3>主要な数値</h3>${e.metrics.map((m) => `<div class="effect"><p>${escapeHtml(m.label)}</p><strong>${escapeHtml(metric(m))}</strong><p>${escapeHtml(m.population)} / ${escapeHtml(m.timepoint)}</p><p>比較：${escapeHtml(m.comparison)}</p><p>${escapeHtml(m.note)}</p><a href="${escapeHtml(m.source_ref)}" target="_blank" rel="noopener noreferrer">数値の出典 ↗</a> · ${escapeHtml(m.source_locator)}</div>`).join("")}<h3>どう読むか</h3><p>${escapeHtml(e.interpretation)}</p><ul>${e.bias_and_limitations.map((x) => "<li>" + escapeHtml(x) + "</li>").join("")}</ul><p>${escapeHtml(e.applicability_to_older_adults)}</p><p>${escapeHtml(e.practice_boundary)}</p><details open><summary>原文・確認範囲・訂正</summary><p>${escapeHtml(e.title_original)}</p><p>${escapeHtml(e.verification.source_locator)}</p><p>${escapeHtml(e.integrity_check.note)}</p>${e.integrity_check.notice_urls.map((u) => `<p><a href="${escapeHtml(u)}" target="_blank" rel="noopener noreferrer">訂正通知 ↗</a></p>`).join("")}<p><a href="https://pubmed.ncbi.nlm.nih.gov/${e.identifiers.pmid}/" target="_blank" rel="noopener noreferrer">PMID ${e.identifiers.pmid} ↗</a></p><p><a href="https://doi.org/${escapeHtml(e.identifiers.doi)}" target="_blank" rel="noopener noreferrer">DOI ${escapeHtml(e.identifiers.doi)} ↗</a></p><p>正式なRoB / GRADE評価は未実施。AIを人間の監修者として扱っていません。公開権利の審査は未完。</p></details>`;
  dialog.showModal();
  dialog.scrollTop = 0;
  dialog.querySelector(".close").focus();
}
form.addEventListener("submit", (e) => e.preventDefault());
form.addEventListener("input", render);
form.addEventListener("change", render);
form.addEventListener("reset", () => setTimeout(render, 0));
results.addEventListener("click", (e) => {
  const b = e.target.closest("[data-evidence]");
  if (b) openEvidence(b.dataset.evidence, b);
});
dialog.querySelector(".close").addEventListener("click", () => dialog.close());
dialog.addEventListener("close", () => lastTrigger?.focus());
render();
