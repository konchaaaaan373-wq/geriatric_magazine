/**
 * DB 接続なしで試作用スナップショットを作る（Netlify などのビルド環境用）。pipeline/fixture-snapshot.ts を参照。
 * 人の承認は入力に含まれないため、public は常に承認済みなし、preview は下書きを状態付きで含む。
 * 使い方：tsx scripts/build-fixture-snapshot.ts <preview|public> [...]
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fixtureSnapshots } from '../pipeline/fixture-snapshot.ts';
import { SNAPSHOT_DIR } from '../pipeline/snapshot.ts';
import type { Channel } from '../pipeline/config.ts';

const channels = process.argv.slice(2).filter((c): c is Channel => c === 'preview' || c === 'public');
if (channels.length === 0) {
  console.error('usage: tsx scripts/build-fixture-snapshot.ts <preview|public> [...]');
  process.exit(2);
}
const t0 = performance.now();
for (const snap of await fixtureSnapshots(channels)) {
  const dir = join(SNAPSHOT_DIR, snap.meta.channel);
  await mkdir(dir, { recursive: true });
  const path = join(dir, 'snapshot.json');
  await writeFile(path, JSON.stringify(snap, null, 1));
  console.log(JSON.stringify({ channel: snap.meta.channel, source: 'fixture (repository inputs only)', content_hash: snap.meta.content_hash, counts: snap.meta.counts, path }));
}
console.error(`fixture snapshot built in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
