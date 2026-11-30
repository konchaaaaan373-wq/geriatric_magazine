import { sha256 } from '../hash.ts';
import type { ReferenceBundle, ReferenceCheckpoint, ReferenceCriterion, ReferenceIssue } from './types.ts';

const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const slug = (x: unknown): x is string => typeof x === 'string' && /^[a-z][a-z0-9-]*$/.test(x);
const text = (x: unknown): x is string => typeof x === 'string' && x.trim().length > 0;
export const safeUrl = (x: unknown): x is string => {
  if (!text(x)) return false;
  try { const u = new URL(x); return u.protocol === 'https:' && !u.username && !u.password; } catch { return false; }
};
function demand(ok: unknown, message: string): asserts ok { if (!ok) throw new Error(message); }
function noApproval(x: unknown): void {
  if (Array.isArray(x)) { for (const v of x) noApproval(v); return; }
  if (!obj(x)) return;
  for (const [k, v] of Object.entries(x)) {
    if (/status$/i.test(k)) demand(!['approved','published','human_verified'].includes(String(v)), `Reference input cannot carry approval status: ${k}`);
    if (/^(approved|approved_by|verified_by|verified_at|human_verified|human_approved|reviewer_id|published)$/i.test(k)) {
      demand(v === null || v === false, `Reference input cannot carry approval: ${k}`);
    }
    noApproval(v);
  }
}

/** Fail closed on missing editions, unknown roles, duplicate identities, unsafe URLs and fabricated approval. */
export function assertReferenceBundle(raw: unknown): asserts raw is ReferenceBundle {
  demand(obj(raw), 'Reference bundle must be an object');
  demand(raw['schema_version'] === 'work-reference/1' && raw['visibility'] === 'private_review' && raw['not_human_medical_approval'] === true, 'Private AI reference declaration required');
  demand(text(raw['checked_on']) && /^\d{4}-\d{2}-\d{2}$/.test(raw['checked_on']), 'checked_on date required');
  demand(obj(raw['created_by']) && raw['created_by']['kind'] === 'ai' && text(raw['created_by']['provider']) && text(raw['created_by']['model']), 'AI provenance required');
  demand(Array.isArray(raw['sources']) && raw['sources'].length > 0 && Array.isArray(raw['pages']) && raw['pages'].length > 0, 'Sources and pages required');
  noApproval(raw);
  const sources = new Map<string, Record<string, unknown>>();
  const identities = new Set<string>();
  const unique = (id: unknown) => { demand(slug(id) && !identities.has(id), `Invalid or duplicate identity: ${String(id)}`); identities.add(id); return id; };
  for (const s of raw['sources']) {
    demand(obj(s), 'Invalid source'); const id = unique(s['id']);
    demand(text(s['title']) && safeUrl(s['url']) && text(s['edition']) && text(s['checked_on']), `Source metadata missing: ${id}`);
    demand(['original','official','official_summary','review'].includes(String(s['kind'])), `Source kind missing: ${id}`);
    demand(['abstract','selected_full_text','official_document','official_summary','metadata_only'].includes(String(s['scope'])), `Source scope missing: ${id}`);
    if (s['pmid'] !== undefined) demand(typeof s['pmid'] === 'string' && /^\d{1,9}$/.test(s['pmid']) && Number(s['pmid']) > 0, `Invalid PMID: ${id}`);
    if (s['doi'] !== undefined) demand(typeof s['doi'] === 'string' && /^10\.\d{4,9}\/\S+$/i.test(s['doi']), `Invalid DOI: ${id}`);
    const rights = s['rights'];
    demand(obj(rights) && ['pending','link_only','cc_by','cc_by_nc'].includes(String(rights['status'])) && safeUrl(rights['basis_url']) && text(rights['note']), `Rights basis required: ${id}`);
    sources.set(id, s);
  }
  const citations = (v: unknown, context: string) => {
    demand(Array.isArray(v) && v.length > 0, `Citations required: ${context}`);
    for (const c of v) demand(obj(c) && typeof c['source_id'] === 'string' && sources.has(c['source_id']) && text(c['locator']), `Source/locator not found: ${context}`);
  };
  const paragraph = (p: unknown) => {
    demand(obj(p), 'Invalid paragraph'); const id = unique(p['id']); demand(text(p['text']), `Empty paragraph: ${id}`); citations(p['citations'], id);
  };
  for (const p of raw['pages']) {
    demand(obj(p), 'Invalid page'); const id = unique(p['id']);
    demand(text(p['title']) && text(p['dek']) && ['concept','syndrome','assessment','diagnostic_criteria'].includes(String(p['taxonomy'])), `Page metadata missing: ${id}`);
    paragraph(p['definition']);
    demand(p['criteria_coverage'] === undefined || p['criteria_coverage'] === 'complete' || p['criteria_coverage'] === 'partial', `Invalid criteria_coverage: ${id}`);
    demand(Array.isArray(p['sections']) && Array.isArray(p['criteria']) && Array.isArray(p['timeline']) && Array.isArray(p['review_questions']) && Array.isArray(p['related']), `Page lists missing: ${id}`);
    for (const s of p['sections']) {
      demand(obj(s) && text(s['heading']) && Array.isArray(s['paragraphs']), `Invalid section: ${id}`); unique(s['id']);
      for (const v of s['paragraphs']) paragraph(v);
    }
    for (const t of p['timeline']) { demand(obj(t) && text(t['year']) && text(t['text']), `Invalid timeline: ${id}`); citations(t['citations'], id); }
    for (const q of p['review_questions']) demand(text(q), `Empty review question: ${id}`);
    for (const l of p['related']) demand(obj(l) && text(l['label']) && safeUrl(l['url']), `Unsafe related link: ${id}`);
    for (const c of p['criteria']) {
      demand(obj(c), 'Invalid criterion'); const cid = unique(c['id']);
      for (const k of ['edition','component','population','age','method','normalization','locator','note']) demand(text(c[k]), `Criterion ${cid}: ${k} missing`);
      demand(['definition','case_finding','diagnostic_component','severity','assessment','outcome'].includes(String(c['role'])), `Invalid criterion role: ${cid}`);
      demand(['male','female','all','as_reported'].includes(String(c['sex'])), `Criterion sex missing: ${cid}`);
      demand(typeof c['source_id'] === 'string' && sources.has(c['source_id']), `Criterion source not found: ${cid}`);
      demand(c['comparator'] === null || ['<','<=','>','>=','='].includes(String(c['comparator'])), `Invalid comparator: ${cid}`);
      demand(c['value'] === null || (typeof c['value'] === 'number' && Number.isFinite(c['value'])), `Non-finite criterion: ${cid}`);
      demand(c['unit'] === null || text(c['unit']), `Invalid unit: ${cid}`);
      demand(['primary_checked','official_summary_checked','not_accessible'].includes(String(c['ai_check'])), `Invalid check scope: ${cid}`);
      demand(c['align_key'] === undefined || slug(c['align_key']), `Invalid align_key: ${cid}`);
      if (c['ai_check'] === 'primary_checked') {
        const s = sources.get(c['source_id'])!;
        demand(s['kind'] === 'original' || s['kind'] === 'official', `Derivative source cannot be primary checked: ${cid}`);
        demand(c['value'] !== null && c['comparator'] !== null && c['unit'] !== null && s['scope'] !== 'metadata_only', `Primary-checked criterion must include boundaries and units: ${cid}`);
      }
    }
  }
}

export function referenceIssues(b: ReferenceBundle): ReferenceIssue[] {
  const out: ReferenceIssue[] = [];
  for (const p of b.pages) for (const c of p.criteria) {
    if (c.comparator === null || c.value === null || c.unit === null) out.push({ entry_id: c.id, kind: 'missing_boundary', message: '不等号・値・単位の未確認がある。原典の当該表で確かめる。' });
    if (c.ai_check !== 'primary_checked') out.push({ entry_id: c.id, kind: 'primary_pending', message: '原典の数値表との照合待ち。公式解説と原著を同一視しない。' });
  }
  for (const s of b.sources) if (s.rights.status !== 'cc_by') out.push({ entry_id: s.id, kind: 'rights_pending', message: 'リンク/独自要約以外の転載・翻訳・AI処理の許諾は別途確認。公開可否の裁定待ち。' });
  return out;
}
export function criterionText(c: ReferenceCriterion): string {
  const comparator = c.comparator === '<=' ? '≤' : c.comparator === '>=' ? '≥' : c.comparator;
  return `${comparator === null ? '不等号未確認 ' : comparator+' '}${c.value ?? '値未確認'}${c.unit ? ' '+c.unit : '（単位未確認）'}`;
}
export function referenceCheckpoint(b: ReferenceBundle): ReferenceCheckpoint {
  const entries: Record<string, string> = {};
  const sources = new Map(b.sources.map((s) => [s.id,s]));
  const withSources = (value: unknown, ids: string[]) => sha256({ value, sources:[...new Set(ids)].sort().map((id) => sources.get(id)) });
  for (const s of b.sources) entries[s.id] = sha256(s);
  for (const p of b.pages) {
    const paragraphs = [p.definition,...p.sections.flatMap((s) => s.paragraphs)];
    const ids = [...paragraphs.flatMap((v) => v.citations.map((c) => c.source_id)),...p.criteria.map((c) => c.source_id),...p.timeline.flatMap((t) => t.citations.map((c) => c.source_id))];
    entries[p.id] = withSources(p,ids);
    for (const v of paragraphs) entries[v.id] = withSources(v,v.citations.map((c) => c.source_id));
    for (const c of p.criteria) entries[c.id] = withSources(c,[c.source_id]);
  }
  return { schema_version: 'reference-checkpoint/1', bundle_hash: sha256(b), entries };
}
export function referenceDelta(current: ReferenceCheckpoint, previous?: ReferenceCheckpoint) {
  if (previous && previous.schema_version !== 'reference-checkpoint/1') throw new Error('Unknown reference checkpoint');
  return {
    changed: Object.keys(current.entries).filter((id) => previous?.entries[id] !== current.entries[id]),
    removed: Object.keys(previous?.entries ?? {}).filter((id) => !(id in current.entries)),
    baseline: previous?.bundle_hash ?? null,
  };
}
