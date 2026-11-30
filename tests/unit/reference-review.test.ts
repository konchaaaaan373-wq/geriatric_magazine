import { describe,it,expect } from 'vitest';
import { assertReferenceBundle,referenceCheckpoint,referenceDelta,criterionText,referenceIssues } from '../../pipeline/reference/validate.ts';
import { renderReferenceReview } from '../../pipeline/reference/render.ts';
import { commonDraftPlan,matchReferenceSource } from '../../pipeline/reference/workbench.ts';
import type { EvidenceView } from '../../pipeline/snapshot-types.ts';
import { referenceFixture } from './reference-fixture.ts';

describe('private reference review',()=>{
  it('refuses public channels and manufactured human approval',()=>{
    const b=referenceFixture(); assertReferenceBundle(b);
    expect(()=>assertReferenceBundle({...b,visibility:'public'})).toThrow('Private AI');
    expect(()=>assertReferenceBundle({...b,approved_by:'fictional-reviewer'})).toThrow('approval');
    expect(()=>assertReferenceBundle({...b,editorial_status:'approved'})).toThrow('approval');
    expect(()=>assertReferenceBundle({...b,pages:[{...b.pages[0],human_verified:true}]})).toThrow('approval');
    expect(()=>assertReferenceBundle(null)).toThrow('object');
  });
  it('keeps unknown comparators/units unresolved rather than guessing a boundary',()=>{
    const b=referenceFixture();const c=b.pages[0]!.criteria[0]!;c.comparator=null;c.unit=null;c.ai_check='official_summary_checked';b.sources[0]!.kind='official_summary';
    assertReferenceBundle(b);expect(criterionText(c)).toContain('不等号未確認');expect(referenceIssues(b).map(x=>x.kind)).toEqual(['missing_boundary','primary_pending']);
    c.ai_check='primary_checked';expect(()=>assertReferenceBundle(b)).toThrow('Derivative');
  });
  it('requires primary checked values to include method, sex, population and a finite numeric boundary',()=>{
    for(const k of ['method','age','sex','population','normalization','edition','locator']as const){
      const b=referenceFixture();b.pages[0]!.criteria[0]![k]='' as never;expect(()=>assertReferenceBundle(b)).toThrow();
    }
    const b=referenceFixture();b.pages[0]!.criteria[0]!.value=Infinity;expect(()=>assertReferenceBundle(b)).toThrow('Non-finite');
  });
  it('does not round strict/inclusive thresholds or mix units',()=>{
    const c=referenceFixture().pages[0]!.criteria[0]!;
    expect(criterionText(c)).toBe('≤ 12.5 模式単位');c.comparator='<';expect(criterionText(c)).toBe('< 12.5 模式単位');
  });
  it('tracks edition, sex, inequality, source rights and removal changes',()=>{
    const b=referenceFixture(),baseline=referenceCheckpoint(b);
    expect(referenceDelta(referenceCheckpoint(b),baseline).changed).toHaveLength(0);
    b.pages[0]!.criteria[0]!.comparator='<';b.sources[0]!.rights.status='pending';
    const changed=referenceDelta(referenceCheckpoint(b),baseline).changed;
    expect(changed).toContain('specimen-criterion');expect(changed).toContain('specimen-source');
    expect(changed).toContain('specimen-paragraph'); // Changed rights invalidate dependent review entries too.
    b.pages[0]!.criteria=[];expect(referenceDelta(referenceCheckpoint(b),baseline).removed).toContain('specimen-criterion');
  });
  it('rejects dangling source references and duplicate identities',()=>{
    const b=referenceFixture();b.pages[0]!.definition.citations[0]!.source_id='missing';expect(()=>assertReferenceBundle(b)).toThrow('Source/locator');
    b.pages[0]!.definition.citations[0]!.source_id='specimen-source';b.pages[0]!.criteria[0]!.id='specimen-definition';expect(()=>assertReferenceBundle(b)).toThrow('duplicate');
  });
  it('rejects credential-bearing/javascript URLs and escapes draft text',()=>{
    const b=referenceFixture();b.sources[0]!.url='javascript:alert(1)';expect(()=>assertReferenceBundle(b)).toThrow('metadata');
    b.sources[0]!.url='https://name:secret@example.org/';expect(()=>assertReferenceBundle(b)).toThrow('metadata');
    b.sources[0]!.url='https://example.org/';b.pages[0]!.definition.text='<script>alert(1)</script>';
    const html=renderReferenceReview(b,'');expect(html).toContain('&lt;script&gt;');expect(html).not.toContain('<script>alert');expect(html).toContain('noindex,nofollow,noarchive');
    expect(html).toContain('form-action');expect(html).toContain('tabindex="0"');
  });
  it('never invents an evidence id or encodes diagnostic thresholds as outcomes',()=>{
    const b=referenceFixture(),plan=commonDraftPlan(b,b.pages[0]!);
    expect(plan.unresolved_source_ids).toEqual(['specimen-source']);expect(plan.evidence).toHaveLength(0);
    expect(plan).not.toHaveProperty('outcomes');expect(plan.plan_only).toBe(true);expect(plan.created_by.kind).toBe('ai');
  });
  it('uses exact snapshot identity and rejects contradictory and ambiguous mappings',()=>{
    const s=referenceFixture().sources[0]!;s.pmid='123';s.doi='10.1234/test';
    const record={evidence_id:'GME-000001',identifiers:[{type:'pmid',value:'123'},{type:'doi',value:'10.1234/test'}]}as EvidenceView;
    expect(matchReferenceSource(s,[record])).toBe('GME-000001');
    expect(matchReferenceSource(s,[{...record,identifiers:[{type:'pmid',value:'PMID: 000123',url:'https://example.org/pmid'},{type:'doi',value:'https://doi.org/10.1234/TEST',url:'https://example.org/doi'}]}])).toBe('GME-000001');
    expect(()=>matchReferenceSource(s,[record,{...record,evidence_id:'GME-000002'}])).toThrow('Ambiguous');
    s.doi='10.1234/another';expect(()=>matchReferenceSource(s,[record])).toThrow('Conflicting');
    s.doi='invalid';expect(()=>matchReferenceSource(s,[record])).toThrow('Invalid source identifier');
  });
});
