import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Window } from "happy-dom";
// DOM unit tests only. No real browser, layout engine, screenshot, or external network.
const data = await readFile(
  new URL("../data/clinical-evidence.json", import.meta.url),
  "utf8",
);
const app = await readFile(
  new URL("../prototype/app.js", import.meta.url),
  "utf8",
);
function mount() {
  const w = new Window({
    url: "https://unit-test.invalid/",
    settings: {
      disableCSSFileLoading: true,
      disableJavaScriptFileLoading: true,
    },
  });
  w.document.body.innerHTML =
    '<form id="filters"><input id="q"><select id="topic"><option value="">All</option><option value="cga">CGA</option><option value="frailty">Frailty</option><option value="polypharmacy">Drugs</option></select><select id="year"><option value="0">All</option><option value="2026">2026</option></select><button type="reset">reset</button></form><p id="count"></p><div id="results"></div><dialog id="detail"><button class="close">close</button><div id="detail-body"></div></dialog><script type="application/json" id="evidence-data"></script>';
  w.document.getElementById("evidence-data")!.textContent = data;
  return w;
}
test("Prototype actually renders 20, combines filters, reports zero, and resets", async () => {
  const w = mount();
  try {
    w.eval(app);
    const d = w.document;
    assert.equal(d.querySelectorAll("article.research").length, 20);
    const topic = d.getElementById("topic") as any;
    topic.value = "cga";
    topic.dispatchEvent(new w.Event("change", { bubbles: true }));
    assert.equal(d.querySelectorAll("article.research").length, 5);
    const q = d.getElementById("q") as any;
    q.value = "一致しないXYZ";
    q.dispatchEvent(new w.Event("input", { bubbles: true }));
    assert.match(d.getElementById("count")!.textContent!, /^0件/);
    assert.ok(d.querySelector(".empty"));
    (d.getElementById("filters") as any).reset();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(d.querySelectorAll("article.research").length, 20);
  } finally {
    await w.happyDOM.close();
  }
});
test("Detail preserves one-sided interval and direct source links, then closes with focus", async () => {
  const w = mount();
  try {
    w.eval(app);
    const d = w.document,
      b = d.querySelector('[data-evidence="ev-32453368"]') as any;
    b.click();
    const dialog = d.getElementById("detail") as any;
    assert.equal(dialog.open, true);
    assert.match(
      d.getElementById("detail-body")!.textContent!,
      /97.5% 片側CI 0.92–∞/,
    );
    assert.ok(
      d.querySelector('a[href="https://pubmed.ncbi.nlm.nih.gov/32453368/"]'),
    );
    (dialog.querySelector(".close") as any).click();
    assert.equal(dialog.open, false);
    assert.equal(d.activeElement, b);
  } finally {
    await w.happyDOM.close();
  }
});
test("Provider-controlled title markup is displayed as text, never executed HTML", async () => {
  const w = mount();
  try {
    const x = JSON.parse(data);
    x[0].title_ja = '<img src=x onerror="alert(1)">';
    w.document.getElementById("evidence-data")!.textContent = JSON.stringify(x);
    w.eval(app);
    assert.equal(w.document.querySelectorAll("#results img").length, 0);
    assert.ok(
      w.document.getElementById("results")!.textContent!.includes("<img src=x"),
    );
  } finally {
    await w.happyDOM.close();
  }
});
