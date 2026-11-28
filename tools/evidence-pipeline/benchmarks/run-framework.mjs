import { spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import {
  mkdir,
  writeFile,
  rm,
  readdir,
  stat,
  readFile,
} from "node:fs/promises";
import { join, resolve } from "node:path";
const root = resolve("runtime/framework"),
  app = resolve("benchmarks/framework"),
  results = [];
for (const count of [1000, 10000])
  for (const method of ["plain-node", "astro"]) {
    await mkdir(root, { recursive: true });
    const out = join(root, method + "-output");
    await rm(method === "astro" ? join(app, "dist") : out, {
      force: true,
      recursive: true,
    });
    const start = performance.now();
    let status = 0,
      log = "";
    if (method === "plain-node") {
      await mkdir(out, { recursive: true });
      const body =
        "高齢者の生活機能を扱う記事の文字量を模した性能測定用の文章です。".repeat(
          20,
        );
      for (let i = 0; i < count; i++)
        await writeFile(
          join(out, i + ".html"),
          `<!doctype html><html lang="ja"><head><meta charset="utf-8"/><title>合成データによる性能実験 ${i}</title></head><body><main><h1>性能実験用の合成記事 ${i}</h1><p>架空の測定用データです。医学的内容ではありません。</p><p>${body}</p><a href="/">一覧へ</a></main></body></html>`,
        );
    } else {
      const r = spawnSync(
        "node",
        ["node_modules/astro/bin/astro.mjs", "build"],
        {
          cwd: app,
          env: {
            ...process.env,
            EXPERIMENT_PAGES: String(count),
            ASTRO_TELEMETRY_DISABLED: "1",
          },
          encoding: "utf8",
          maxBuffer: 32 * 1024 * 1024,
        },
      );
      status = r.status;
      log = (r.stdout || "") + (r.stderr || "");
      await writeFile(join(root, `astro-${count}.log`), log);
    }
    let files = 0,
      bytes = 0;
    async function walk(p) {
      for (const e of await readdir(p, { withFileTypes: true })) {
        let f = join(p, e.name);
        if (e.isDirectory()) await walk(f);
        else {
          files++;
          bytes += (await stat(f)).size;
        }
      }
    }
    if (status === 0) await walk(method === "astro" ? join(app, "dist") : out);
    results.push({
      method,
      pages: count,
      wall_ms: Math.round(performance.now() - start),
      exit_status: status,
      files,
      bytes,
      log_tail: status === 0 ? null : log.slice(-2500),
    });
    console.log(JSON.stringify(results.at(-1)));
    await writeFile(
      join(root, "framework-results.json"),
      JSON.stringify(
        {
          ran_at: new Date().toISOString(),
          node: process.version,
          astro: "7.4.13",
          methodology:
            "One cold output build per method and size, no network, images, search plugins, or site features. Measures generator overhead only; no statistical confidence claim.",
          results,
        },
        null,
        2,
      ),
    );
  }
