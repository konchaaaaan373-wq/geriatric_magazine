/**
 * 公開用スナップショット data/published/public/snapshot.json を作り直す。
 *
 *   npm run snapshot:publish                    リポジトリ内の入力から（本番DBができるまでの既定）
 *   npm run snapshot:publish -- --source db     DATABASE_URL の正本DBから（日次更新で使う）
 *   npm run snapshot:publish -- --check         書き込まず、コミット済みのファイルが最新かを確かめる（CI）
 *
 * 承認済みだけを選び（selectForChannel）、公開ゲートの検査（verifyPublicSnapshot）に通らなければ書かない。
 * 内容（content_hash）が変わらなければファイルに触れない。日次更新で毎日差分が出ないようにするため。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fixtureSnapshots } from '../pipeline/fixture-snapshot.ts';
import { createPool } from '../pipeline/db.ts';
import { loadModel, selectForChannel } from '../pipeline/snapshot.ts';
import { PUBLISHED_PUBLIC_SNAPSHOT_PATH, verifyPublicSnapshot } from '../pipeline/published-snapshot.ts';
import type { Snapshot } from '../pipeline/snapshot-types.ts';

const { values } = parseArgs({ options: { source: { type: 'string', default: 'fixture' }, check: { type: 'boolean', default: false } } });
const source = values.source === 'db' ? 'database' : values.source === 'fixture' ? 'fixture' : null;
if (!source) {
  console.error('--source must be "fixture" or "db"');
  process.exit(2);
}
const path = resolve(import.meta.dirname, '..', PUBLISHED_PUBLIC_SNAPSHOT_PATH);

async function generate(): Promise<Snapshot> {
  if (source === 'fixture') return (await fixtureSnapshots(['public']))[0]!;
  const url = process.env['DATABASE_URL'];
  if (!url) throw new Error('--source db needs DATABASE_URL');
  const db = createPool(url);
  try {
    return selectForChannel(await loadModel(db), 'public');
  } finally {
    await db.end();
  }
}

const next = { ...(await generate()) };
next.meta = { ...next.meta, source };
const problems = verifyPublicSnapshot(next);
if (problems.length) {
  console.error(`public snapshot gate FAILED (${problems.length}):`);
  for (const p of problems.slice(0, 50)) console.error(`  [${p.rule}] ${p.detail}`);
  process.exit(1);
}

const prev = existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Snapshot) : null;
const changed = prev?.meta.content_hash !== next.meta.content_hash || prev?.meta.source !== source;
const summary = { path: PUBLISHED_PUBLIC_SNAPSHOT_PATH, source, changed, content_hash: next.meta.content_hash, counts: next.meta.counts };

if (values.check) {
  console.log(JSON.stringify(summary));
  if (changed) {
    console.error(`${PUBLISHED_PUBLIC_SNAPSHOT_PATH} is out of date. Run "npm run snapshot:publish" and commit the result.`);
    process.exit(1);
  }
} else {
  if (changed) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify(next, null, 1)}\n`);
  }
  console.log(JSON.stringify(summary));
}
