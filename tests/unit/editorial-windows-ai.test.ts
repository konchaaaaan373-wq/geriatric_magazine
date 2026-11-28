import { describe, expect, it } from 'vitest';
import { canTransition, versionHash } from '../../pipeline/editorial.ts';
import { computeWindows } from '../../pipeline/ingest.ts';
import { AiBudgetError, AiDisabledError, AiPermissionError, GuardedAi, NullProvider, type AiProvider } from '../../pipeline/ai/boundary.ts';

describe('editorial state machine', () => {
  it('cannot skip review or approval', () => {
    expect(canTransition('draft', 'published')).toBe(false);
    expect(canTransition('draft', 'approved')).toBe(false);
    expect(canTransition('in_review', 'published')).toBe(false);
    expect(canTransition('needs_recheck', 'published')).toBe(false);
    expect(canTransition('approved', 'published')).toBe(true);
    expect(canTransition('published', 'needs_recheck')).toBe(true);
    expect(canTransition('archived', 'draft')).toBe(false);
  });
  it('version hash changes with content and ignores key order', () => {
    const base = { title: 'a', dek: null, body: [], extra: { x: 1, y: 2 }, evidence: [{ evidenceId: 'GME-000001', role: 'primary' as const }] };
    expect(versionHash(base)).toBe(versionHash({ ...base, extra: { y: 2, x: 1 } }));
    expect(versionHash(base)).not.toBe(versionHash({ ...base, title: 'b' }));
  });
});

describe('gap backfill windows', () => {
  const now = new Date('2026-11-28T00:00:00Z');
  it('overlaps the last success by 3 days and covers up to now', () => {
    const w = computeWindows(new Date('2026-11-27T00:00:00Z'), now);
    expect(w).toHaveLength(1);
    expect(w[0]!.start.toISOString()).toBe('2026-11-24T00:00:00.000Z');
    expect(w[0]!.end.toISOString()).toBe(now.toISOString());
  });
  it('splits a long outage into contiguous 7-day windows', () => {
    const w = computeWindows(new Date('2026-10-31T00:00:00Z'), now);
    expect(w.length).toBeGreaterThan(3);
    for (let i = 1; i < w.length; i++) expect(w[i]!.start.getTime()).toBe(w[i - 1]!.end.getTime());
    expect(w.at(-1)!.end.toISOString()).toBe(now.toISOString());
  });
  it('first run looks back a fixed period', () => {
    expect(computeWindows(null, now)[0]!.start.toISOString()).toBe('2026-11-21T00:00:00.000Z');
  });
});

describe('AI boundary', () => {
  const req = { purpose: 'translate_title' as const, dataKinds: ['metadata' as const], sourceIds: ['DB-PUBMED'], input: 'x' };
  const allowAll = { aiAllowed: async () => true };
  const fake = (cost: number): AiProvider => ({ name: 'fake', complete: async () => ({ text: 'ok', provider: 'fake', model: 'm', costEstimateUsd: cost }) });
  it('null provider refuses', async () => {
    await expect(new GuardedAi(new NullProvider(), allowAll, 10).complete(req)).rejects.toBeInstanceOf(AiDisabledError);
  });
  it('refuses data the source does not permit for AI', async () => {
    const ai = new GuardedAi(fake(0), { aiAllowed: async (_s, k) => k !== 'abstract' }, 10);
    await expect(ai.complete({ ...req, dataKinds: ['abstract'] })).rejects.toBeInstanceOf(AiPermissionError);
  });
  it('stops at the budget', async () => {
    const ai = new GuardedAi(fake(0.6), allowAll, 1);
    await ai.complete(req);
    await ai.complete(req);
    await expect(ai.complete(req)).rejects.toBeInstanceOf(AiBudgetError);
    expect(ai.spentUsd).toBeCloseTo(1.2);
  });
});
