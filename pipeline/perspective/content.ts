/**
 * Perspective（論説・批判的レビュー・Expert Opinion）の本文の形（ADR-0013）。DB の asset_versions.body.extra.perspective に入る。
 *
 * 原則
 * - 文ごとに「何の主張か」を区別する：確立した事実／研究結果／ガイドライン・基準の記載／編集部の解釈／仮説／専門家の意見。
 * - 事実・研究結果・ガイドラインの記載には出典（研究 evidence_id または原典 source_key）が必須。
 * - 署名は2種類だけ：編集部（editorial_board。個人名を出さない）と、実在の執筆者（named_authors）。
 *   「専門家の意見」は named_authors のときだけ書ける。執筆者は有効な人のレビュアーで、公開表示に同意しており（public_credit_allowed）、
 *   その版の内容に本人が署名（perspective_signoffs）していなければ承認・公開できない（DB が強制）。
 * - AI が作った下書きを、実在の専門家の意見として扱わない。AI の下書きは編集部の署名で、AI の関与を明示する。
 */

export type StatementKind =
  | 'established_fact'          // 確立した医学的事実
  | 'study_finding'             // 研究結果（個別研究・メタ解析の結果）
  | 'guideline_statement'       // ガイドライン・診断基準・学会声明の記載内容
  | 'editorial_interpretation'  // 編集部の解釈・評価
  | 'hypothesis'                // 仮説・今後の検証課題
  | 'expert_opinion';           // 署名した専門家の意見（named_authors のみ）

export const STATEMENT_KINDS: StatementKind[] = ['established_fact', 'study_finding', 'guideline_statement', 'editorial_interpretation', 'hypothesis', 'expert_opinion'];
/** 出典が必須の種類 */
export const CITATION_REQUIRED: StatementKind[] = ['established_fact', 'study_finding', 'guideline_statement'];

export const STATEMENT_LABEL: Record<StatementKind, string> = {
  established_fact: '事実',
  study_finding: '研究結果',
  guideline_statement: '基準・指針の記載',
  editorial_interpretation: '編集部の解釈',
  hypothesis: '仮説',
  expert_opinion: '執筆者の意見',
};

export type PerspectiveFormat = 'critical_review' | 'editorial' | 'expert_opinion' | 'hot_topic';
export const FORMAT_LABEL: Record<PerspectiveFormat, string> = {
  critical_review: '批判的レビュー',
  editorial: '論説',
  expert_opinion: 'Expert Opinion',
  hot_topic: 'Hot Topic',
};

export interface PerspectiveCitation {
  kind: 'evidence' | 'reference_source';
  /** evidence：GME-000001 / reference_source：reference_sources.source_key */
  ref: string;
  locator: string;
}
export interface PerspectiveStatement {
  id: string;
  kind: StatementKind;
  text: string;
  citations: PerspectiveCitation[];
}
export interface PerspectiveSection { id: string; heading: string; statements: PerspectiveStatement[] }

export interface PerspectiveContent {
  format: PerspectiveFormat;
  byline: {
    kind: 'editorial_board' | 'named_authors';
    /** named_authors のときの執筆者（reviewers.reviewer_id）。editorial_board では空 */
    authors: { reviewer_id: string; role: 'author' | 'co_author' }[];
  };
  /** 論じる対象（Reference のページ・基準セット・研究） */
  subject: { reference_pages: string[]; criteria_sets: string[]; evidence_ids: string[] };
  /** 冒頭の論点（このレビューが答える問い） */
  questions: string[];
  sections: PerspectiveSection[];
  /** 反対の立場・異なる解釈（本文で扱った節のID） */
  counterpoint_sections: string[];
  /** 利益相反の申告（named_authors のときは必須。editorial_board は編集部の申告） */
  coi_statement: string;
}

const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const text = (x: unknown): x is string => typeof x === 'string' && x.trim().length > 0;
const slug = (x: unknown): x is string => typeof x === 'string' && /^[a-z][a-z0-9-]*$/.test(x);

/** 形の検査（アプリ側）。DB の perspective_blockers が承認・公開の可否を最終的に決める */
export function perspectiveProblems(c: unknown): string[] {
  const out: string[] = [];
  if (!obj(c)) return ['perspective must be an object'];
  if (!['critical_review', 'editorial', 'expert_opinion', 'hot_topic'].includes(String(c['format']))) out.push('format');
  const byline = c['byline'];
  if (!obj(byline) || !['editorial_board', 'named_authors'].includes(String(byline['kind'])) || !Array.isArray(byline['authors'])) {
    out.push('byline');
    return out;
  }
  const named = byline['kind'] === 'named_authors';
  if (named && byline['authors'].length === 0) out.push('named_authors needs at least one author');
  if (!named && byline['authors'].length > 0) out.push('editorial_board must not list personal authors');
  if (c['format'] === 'expert_opinion' && !named) out.push('expert_opinion format requires named authors');
  for (const a of byline['authors']) if (!obj(a) || !text(a['reviewer_id']) || !['author', 'co_author'].includes(String(a['role']))) out.push('author');
  if (!text(c['coi_statement'])) out.push('coi_statement');
  const subject = c['subject'];
  if (!obj(subject) || !Array.isArray(subject['reference_pages']) || !Array.isArray(subject['criteria_sets']) || !Array.isArray(subject['evidence_ids'])) out.push('subject');
  if (!Array.isArray(c['questions'])) out.push('questions');
  if (!Array.isArray(c['counterpoint_sections'])) out.push('counterpoint_sections');
  if (!Array.isArray(c['sections']) || c['sections'].length === 0) { out.push('sections'); return out; }
  const ids = new Set<string>();
  for (const s of c['sections']) {
    if (!obj(s) || !slug(s['id']) || !text(s['heading']) || !Array.isArray(s['statements'])) { out.push('section'); continue; }
    if (ids.has(s['id'])) out.push(`duplicate id ${s['id']}`);
    ids.add(s['id']);
    for (const st of s['statements']) {
      if (!obj(st) || !slug(st['id']) || !text(st['text'])) { out.push(`statement in ${s['id']}`); continue; }
      if (ids.has(st['id'])) out.push(`duplicate id ${st['id']}`);
      ids.add(st['id']);
      const kind = String(st['kind']) as StatementKind;
      if (!STATEMENT_KINDS.includes(kind)) out.push(`${st['id']}: statement kind`);
      if (kind === 'expert_opinion' && !named) out.push(`${st['id']}: expert_opinion requires named authors`);
      const cites = st['citations'];
      if (!Array.isArray(cites)) { out.push(`${st['id']}: citations`); continue; }
      if (CITATION_REQUIRED.includes(kind) && cites.length === 0) out.push(`${st['id']}: ${kind} needs a citation`);
      for (const ct of cites) {
        if (!obj(ct) || !['evidence', 'reference_source'].includes(String(ct['kind'])) || !text(ct['ref']) || !text(ct['locator'])) out.push(`${st['id']}: citation`);
      }
    }
  }
  for (const id of (c['counterpoint_sections'] as unknown[] | undefined) ?? []) if (!ids.has(String(id))) out.push(`counterpoint section ${String(id)} not found`);
  return out;
}

export function perspectiveStatements(c: PerspectiveContent): (PerspectiveStatement & { section: string })[] {
  return c.sections.flatMap((s) => s.statements.map((st) => ({ ...st, section: s.heading })));
}

export function perspectiveSourceKeys(c: PerspectiveContent): string[] {
  return [...new Set(perspectiveStatements(c).flatMap((s) => s.citations.filter((x) => x.kind === 'reference_source').map((x) => x.ref)))].sort();
}
export function perspectiveEvidenceIds(c: PerspectiveContent): string[] {
  return [...new Set([...c.subject.evidence_ids, ...perspectiveStatements(c).flatMap((s) => s.citations.filter((x) => x.kind === 'evidence').map((x) => x.ref))])].sort();
}

/** 公開表示用の執筆者（snapshot に入る。人が公開表示に同意した名前だけ） */
export interface PerspectiveCredit { reviewer_id: string; display_name: string; role: 'author' | 'co_author' }
