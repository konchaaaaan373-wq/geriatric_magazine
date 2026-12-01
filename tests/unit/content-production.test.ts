import { describe, expect, it } from 'vitest';
import { emptyRecord } from '../../pipeline/collect/util.ts';
import { planContent, type ContentPlanInput, type PlanningRecord } from '../../pipeline/content-production/planner.ts';
import { isWithin } from '../../scripts/plan-content-batch.ts';
import { writeContentPlan } from '../../scripts/plan-content-batch.ts';
import { mkdtemp, writeFile, readFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

function row(n: number, doi: string | null = `10.9999/specimen-${n}`): PlanningRecord {
  const metadata = emptyRecord('pubmed', String(n), '2026-12-01T00:00:00Z', `https://example.org/${n}`);
  metadata.title_original = `Synthetic editorial specimen ${n}`;
  metadata.identifiers = { pmid: String(n), doi, pmcid: null };
  return { metadata, topic_ids: ['delirium'] };
}
function input(): ContentPlanInput { return { schema_version: 'content-plan/1', checked_on: '2026-12-01', existing: [row(1)], candidates: [{ ...row(2), reason: 'Synthetic selection reason' }], reference_page_ids: ['delirium'] }; }

describe('offline production planning; synthetic metadata only', () => {
  it('selects a new report and reports an uncovered topic without claiming unique studies', () => {
    const p = planContent(input());
    expect(p.counts).toMatchObject({ existing_identified_reports: 1, new_candidates: 1 });
    expect(p.coverage.find((x) => x.topic_id === 'delirium')?.reference_pages_in_input).toEqual(['delirium']);
    expect(p.coverage.find((x) => x.topic_id === 'falls')?.existing_identified_reports).toBe(0);
    expect(p).toMatchObject({ human_approvals_created: 0, network_requests: 0, db_writes: 0 });
  });
  it('normalizes DOI prefixes/case and PMID prefixes/zeroes using shared helpers', () => {
    const f = input(); f.candidates[0]!.metadata.identifiers = { pmid: 'PMID: 0001', doi: 'https://doi.org/10.9999/SPECIMEN-1', pmcid: null };
    expect(planContent(f).candidates[0]!.status).toBe('already_present');
  });
  it('deduplicates source rows and candidates without silently growing the inventory', () => {
    const f = input(); f.existing.push(structuredClone(f.existing[0]!)); f.candidates.push(structuredClone(f.candidates[0]!));
    expect(planContent(f).counts).toMatchObject({ existing_input_rows: 2, existing_identified_reports: 1, new_candidates: 1 });
    expect(planContent(f).candidates[1]!.status).toBe('duplicate_in_batch');
  });
  it('quarantines bridges and contradictions rather than merging different reports', () => {
    const f = input(); f.existing.push(row(3)); f.candidates[0]!.metadata.identifiers = { pmid: '1', doi: '10.9999/specimen-3', pmcid: null };
    const p = planContent(f); expect(p.plan_valid).toBe(false); expect(p.candidates[0]!.status).toBe('identifier_review');
  });
  it('blocks reused provider IDs with inconsistent identifiers', () => {
    const f = input(); f.candidates[0]!.metadata.record_id = f.existing[0]!.metadata.record_id;
    expect(planContent(f).issues.some((i) => i.code === 'provider-id-reused')).toBe(true);
  });
  it('does not treat withdrawals or integrity events as ordinary new content', () => {
    const f = input(); f.candidates[0]!.metadata.title_original = 'WITHDRAWN: Synthetic specimen';
    expect(planContent(f).candidates[0]!.status).toBe('integrity_review');
  });
  it('flags diagnostic test randomisation without relabelling the study automatically', () => {
    const f = input(); f.candidates[0]!.metadata.title_original = 'Synthetic diagnostic accuracy study'; f.candidates[0]!.metadata.publication_types = ['Randomized Controlled Trial'];
    expect(planContent(f).candidates[0]!.method_review_required).toBe(true);
  });
  it('rejects invalid identifiers, unreasoned selection, and unknown catalogue page IDs', () => {
    const f = input(); f.candidates[0]!.metadata.identifiers.pmid = '0'; expect(() => planContent(f)).toThrow(/Invalid pmid/);
    const g = input(); g.candidates[0]!.reason = ''; expect(() => planContent(g)).toThrow(/reason/);
    const h = input(); h.reference_page_ids = ['unregistered-page']; expect(planContent(h).plan_valid).toBe(false);
  });
  it('does not mutate source records or turn catalogue-only pages into completed drafts', () => {
    const f = input(), before = structuredClone(f); planContent(f); expect(f).toEqual(before);
    const p = planContent(f); expect(p.coverage.find((x) => x.topic_id === 'cga')?.reference_pages_in_input).toEqual([]);
  });
  it('distinguishes a Reference already drafted elsewhere from a new page', () => {
    const f = input(); f.existing_reference_page_ids = ['cga']; f.reference_page_ids = ['cga', 'delirium'];
    const p = planContent(f);
    expect(p.reference_candidates).toEqual([{ page_id: 'cga', status: 'already_drafted' }, { page_id: 'delirium', status: 'new_page' }]);
    expect(p.counts.new_reference_pages).toBe(1);
  });
  it('checks boundaries by path components, including sibling prefixes', () => {
    expect(isWithin('/repo', '/repo/private/input.json')).toBe(true);
    expect(isWithin('/repo', '/repo')).toBe(true);
    expect(isWithin('/repo', '/repo-copy/input.json')).toBe(false);
    expect(isWithin('/repo', '/private/input.json')).toBe(false);
  });
  it('writes outside the checkout and refuses to overwrite an earlier planning result', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gm-content-plan-'));
    try {
      const source = join(dir, 'input.json'); await writeFile(source, JSON.stringify(input()));
      const result = await writeContentPlan(source, join(dir, 'output'));
      const before = await readFile(result.path, 'utf8');
      expect(JSON.parse(before).human_approvals_created).toBe(0);
      await expect(writeContentPlan(source, join(dir, 'output'))).rejects.toMatchObject({ code: 'EEXIST' });
      expect(await readFile(result.path, 'utf8')).toBe(before);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
  it('rejects an input resolving through a symlink into the public checkout', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gm-content-plan-'));
    try {
      await symlink(fileURLToPath(new URL('../../package.json', import.meta.url)), join(dir, 'input.json'));
      await expect(writeContentPlan(join(dir, 'input.json'), join(dir, 'out'))).rejects.toThrow(/outside the public repository/);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
  it('rejects an output whose ancestor resolves into the checkout before creating descendants', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gm-content-plan-'));
    try {
      const source = join(dir, 'input.json'); await writeFile(source, JSON.stringify(input()));
      await symlink(fileURLToPath(new URL('../../', import.meta.url)), join(dir, 'linked-repo'));
      await expect(writeContentPlan(source, join(dir, 'linked-repo', 'uncreated-output'))).rejects.toThrow(/inside public repository/);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});
