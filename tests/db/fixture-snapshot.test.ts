import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../pipeline/db.ts';
import { fixtureSnapshots, loadFixtureInputs } from '../../pipeline/fixture-snapshot.ts';
import { loadModel, selectForChannel } from '../../pipeline/snapshot.ts';
import type { Snapshot } from '../../pipeline/snapshot-types.ts';
import { freshDb } from './helpers.ts';

let db: Db;
let embedded: Snapshot[];
beforeAll(async () => {
  db = await freshDb({ seed: false });
  await loadFixtureInputs(db);
  embedded = await fixtureSnapshots(['preview', 'public']);
}, 120_000);
afterAll(async () => { await db.end(); });

describe('fixture snapshot without a database server', () => {
  // 実行時刻（now()）だけは実行ごとに変わるので比較から外す。それ以外は完全一致を求める
  const TIME_KEYS = new Set(['generated_at', 'content_hash', 'updated_at', 'detected_at', 'started_at', 'finished_at', 'created_at', 'hold_since', 'last_ingestion']);
  const normalize = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(normalize)
      : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, TIME_KEYS.has(k) ? 'T' : normalize(x)]))
      : v;
  it('the embedded build equals the PostgreSQL 16 build for the same inputs (all fields except run times)', async () => {
    const model = await loadModel(db);
    for (const snap of embedded) {
      const real = selectForChannel(model, snap.meta.channel);
      expect(normalize(snap)).toEqual(normalize(real));
    }
  });
  it('public contains nothing unreviewed; preview carries the drafts', () => {
    const [preview, pub] = embedded as [Snapshot, Snapshot];
    expect(pub.meta.channel).toBe('public');
    expect(pub.evidence).toHaveLength(0);
    expect(pub.articles).toHaveLength(0);
    expect(pub.internal ?? null).toBeNull();
    expect(preview.meta.counts.evidence).toBe(39 + 5); // 書誌39件＋模式の研究5件（実研究の下書きは入れない。ADR-0016）
    expect(preview.evidence.every((e) => e.summary === null || e.summary.human_approved === false)).toBe(true);
  });
});
