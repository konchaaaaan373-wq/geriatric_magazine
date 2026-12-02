/**
 * リポジトリ内の入力（db/migrations・data/seed・模式データ data/specimen/work-import）だけから、試作用スナップショットを作る。
 * 実研究の下書きは入れない（ADR-0016）。
 * 組み込み PostgreSQL（PGlite）に、通常と同じ移行・種データ・取込を流し、通常と同じ selectForChannel で選ぶ。
 * 実DB（PostgreSQL 16）で同じ手順を流した結果と content_hash が一致することを DB 試験で確認している。
 */
import { EmbeddedDb } from './embedded-db.ts';
import type { Db } from './db.ts';
import type { Channel } from './config.ts';
import { migrate } from './migrate.ts';
import { seedAll } from './seed.ts';
import { importWorkClinical } from './import/work-clinical.ts';
import { importWorkReview } from './import/work-review.ts';
import { loadModel, selectForChannel } from './snapshot.ts';
import type { Snapshot } from './snapshot-types.ts';

/** 試作の入力を DB に入れる（実DBでも組み込みDBでも同じ手順） */
export async function loadFixtureInputs(db: Db): Promise<void> {
  await migrate(db);
  await seedAll(db);
  await importWorkClinical(db);
  await importWorkReview(db);
  const n = Number((await db.query(`SELECT (SELECT count(*) FROM reviewers) + (SELECT count(*) FROM review_events) + (SELECT count(*) FROM publication_events) AS n`)).rows[0].n);
  if (n !== 0) throw new Error('fixture inputs must not contain reviewers, approvals or publications');
}

export async function fixtureSnapshots(channels: Channel[]): Promise<Snapshot[]> {
  const edb = await EmbeddedDb.create();
  try {
    const db = edb.asDb();
    await loadFixtureInputs(db);
    const model = await loadModel(db);
    return channels.map((ch) => selectForChannel(model, ch));
  } finally {
    await edb.end();
  }
}
