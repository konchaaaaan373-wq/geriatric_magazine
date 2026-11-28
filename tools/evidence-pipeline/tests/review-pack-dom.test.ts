import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { Window } from "happy-dom";
test("Review packet filters real studies and preserves its non-approval boundary", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gm-review-"));
  try {
    execFileSync(process.execPath, ["scripts/build-review-pack.ts", dir], {
      stdio: "pipe",
    });
    const html = await readFile(join(dir, "Medical_Review_Pack.html"), "utf8");
    const w = new Window({ settings: { enableJavaScriptEvaluation: true } });
    w.document.write(html);
    await w.happyDOM.whenAsyncComplete();
    const count = () =>
      w.document.querySelectorAll(".study:not([hidden])").length;
    assert.equal(count(), 20);
    assert.equal(w.document.querySelectorAll(".article-card").length, 6);
    const q = w.document.getElementById("query") as any;
    q.value = "bodyweight interval";
    q.dispatchEvent(new w.Event("input"));
    assert.equal(count(), 1);
    q.value = "ＯＰＴｉＭＩＳＥ";
    q.dispatchEvent(new w.Event("input"));
    assert.equal(count(), 2);
    q.value = "nonexistentxyz";
    q.dispatchEvent(new w.Event("input"));
    assert.equal(count(), 0);
    q.value = "";
    q.dispatchEvent(new w.Event("input"));
    const focus = w.document.getElementById("focus") as any;
    focus.checked = true;
    focus.dispatchEvent(new w.Event("change"));
    assert.ok(count() > 0 && count() < 20);
    assert.match(
      w.document.body.textContent,
      /この資料から承認・公開はできません/,
    );
    assert.equal(w.document.querySelectorAll("form").length, 0);
    await w.happyDOM.close();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
