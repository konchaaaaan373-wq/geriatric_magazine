import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PUBLISHED_PUBLIC_SNAPSHOT_PATH, verifyPublicSnapshot } from '../../pipeline/published-snapshot.ts';
import { sha256 } from '../../pipeline/hash.ts';
import type { Snapshot } from '../../pipeline/snapshot-types.ts';

const committed = JSON.parse(readFileSync(new URL(`../../${PUBLISHED_PUBLIC_SNAPSHOT_PATH}`, import.meta.url), 'utf8')) as Snapshot;

function rehash(s: Snapshot): Snapshot {
  const body = { evidence: s.evidence, topics: s.topics, articles: s.articles, internal: s.internal };
  return { ...s, meta: { ...s.meta, content_hash: sha256(body) } };
}

describe('committed public snapshot', () => {
  it('passes the public gate', () => {
    expect(verifyPublicSnapshot(committed)).toEqual([]);
    expect(committed.meta.channel).toBe('public');
    expect(committed.internal).toBeNull();
  });
});

describe('verifyPublicSnapshot', () => {
  const evidence = {
    evidence_id: 'GME-000001',
    retracted: false,
    notice_open: false,
    fields: { n: { human_verified: true } },
    outcomes: [{ human_verified: true }],
    summary: { human_approved: true },
  } as unknown as Snapshot['evidence'][number];

  it('accepts approved, verified evidence', () => {
    expect(verifyPublicSnapshot(rehash({ ...committed, evidence: [evidence] }))).toEqual([]);
  });

  it('rejects unapproved, unverified, retracted, noticed or preview content', () => {
    const bad = {
      ...evidence,
      retracted: true,
      notice_open: true,
      fields: { n: { human_verified: false } },
      outcomes: [{ human_verified: false }],
      summary: { human_approved: false },
    } as unknown as Snapshot['evidence'][number];
    const rules = verifyPublicSnapshot(rehash({ ...committed, evidence: [bad], meta: { ...committed.meta, channel: 'preview' } })).map((p) => p.rule);
    expect(rules).toEqual(
      expect.arrayContaining(['channel', 'snapshot-unapproved-evidence', 'snapshot-retracted-evidence', 'snapshot-open-notice', 'snapshot-unverified-field', 'snapshot-unverified-outcome']),
    );
  });

  it('rejects a file edited by hand', () => {
    const edited = { ...committed, evidence: [evidence] };
    expect(verifyPublicSnapshot(edited).map((p) => p.rule)).toContain('content-hash');
  });

  it('rejects an internal view', () => {
    const rules = verifyPublicSnapshot(rehash({ ...committed, internal: {} as Snapshot['internal'] })).map((p) => p.rule);
    expect(rules).toContain('internal-in-snapshot');
  });
});
