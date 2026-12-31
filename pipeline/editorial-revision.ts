import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from './hash.ts';
import { assertSource, type EditorialArticle, type EditorialPage, type EditorialSource } from './editorial-publication.ts';

// 編集初版への改訂（ADR-0021）。ZIP から作った公開済みファイル（data/published/editorial/*.json）は変えずに、
// 運営者が承認した追加（いまは基準値の表）を別のファイルに置き、同じページに出す。
// 公開版に出すのは、承認の記録（revisions.json）に、内容ファイルの指紋と、改訂のもとになった初版の記事の指紋がそろって書かれたものだけ。
// AI は承認の記録を作らない（運営者の承認を受けて、その日付で記入する）。医学監修の記録とは別。

export const EDITORIAL_REVISION_DIR = 'data/published/editorial/revisions';
export const EDITORIAL_REVISION_RECORD = 'data/published/editorial/revisions.json';
/** 手元の確認用ビルドだけが読む、承認前の内容ファイルの置き場（Git 管理外）。 */
export const EDITORIAL_REVISION_PREVIEW_DIR = 'private-reference/editorial-revisions';
export const REVISION_PREVIEW_LABEL = '公開前の確認用';

export interface RevisionCitation { source_id: string; locator: string }
export interface ThresholdRow { age: string; male: string; female: string }
export interface ThresholdGroup {
  id: string;
  label: string;
  condition: string | null;
  unit: string | null;
  /** 比較の向き。'lt' は「未満」。null は原典が向きを示していない（カットオフ値とだけある）。 */
  comparator: 'lt' | null;
  method: string | null;
  adjustment: string | null;
  /** 値は原典の表記のまま（数に直さない）。 */
  rows: ThresholdRow[];
  citations: RevisionCitation[];
}
export interface Thresholds {
  title: string;
  groups: ThresholdGroup[];
  lines: { text: string; citations: RevisionCitation[] }[];
}
export interface EditorialRevision { slug: string; thresholds: Thresholds }

export interface RevisionApproval { slug: string; sha256: string; base_sha256: string; approved_on: string }

/** ページに付ける改訂。revisedOn が null のものは承認前（確認用のビルドだけ）。 */
export interface ThresholdPageRevision { thresholds: Thresholds; sha256: string; revisedOn: string | null }
/** 初版の導入・判定の流れ・URLは維持し、本文段落単位で差し替える。 */
export interface BodyPatch { index: number; paragraphs: EditorialArticle['paragraphs'] }
export interface BodyRevision { slug: string; body: { patches: BodyPatch[]; sources: EditorialSource[] } }
export interface BodyPageRevision { body: BodyRevision['body']; sha256: string; revisedOn: string | null }
export type PageRevision = ThresholdPageRevision | BodyPageRevision;

const slugRe = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const hashRe = /^[0-9a-f]{64}$/;
const dateRe = /^\d{4}-\d{2}-\d{2}$/;
const text = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const textOrNull = (v: unknown) => v === null || text(v);

function need(ok: unknown, where: string, detail: string): asserts ok {
  if (!ok) throw new Error(`Editorial revision ${where}: ${detail}`);
}

/** 決まったキーだけを持つオブジェクト（足りない・余分なキーは誤り）。 */
function exact(v: unknown, keys: readonly string[], where: string): Record<string, unknown> {
  need(v !== null && typeof v === 'object' && !Array.isArray(v), where, 'オブジェクトではありません');
  const o = v as Record<string, unknown>;
  const extra = Object.keys(o).filter((k) => !keys.includes(k));
  const missing = keys.filter((k) => !Object.hasOwn(o, k));
  need(extra.length === 0 && missing.length === 0, where, `キーが違います（余分：${extra.join(',') || 'なし'}、不足：${missing.join(',') || 'なし'}）`);
  return o;
}

function citations(v: unknown, sources: ReadonlyMap<string, EditorialSource>, where: string): void {
  need(Array.isArray(v) && v.length > 0, where, '出典がありません');
  for (const c of v) {
    const r = exact(c, ['source_id', 'locator'], where);
    need(typeof r.source_id === 'string' && sources.has(r.source_id), where, `出典の一覧にない出典です（${String(r.source_id)}）`);
    need(text(r.locator), where, '確認箇所がありません');
  }
}

/** 改訂の内容を検査する。形が違えば誤りにする（黙って直さない）。 */
export function parseRevision(raw: unknown, sources: ReadonlyMap<string, EditorialSource>, where = 'content'): EditorialRevision {
  const r = exact(raw, ['slug', 'thresholds'], where);
  need(typeof r.slug === 'string' && slugRe.test(r.slug), where, 'slug が不正です');
  const t = exact(r.thresholds, ['title', 'groups', 'lines'], `${where} thresholds`);
  need(text(t.title), where, '表の題がありません');
  need(Array.isArray(t.groups) && t.groups.length > 0, where, '基準値のまとまりがありません');
  const ids = new Set<string>();
  for (const [i, g] of t.groups.entries()) {
    const at = `${where} groups[${i}]`;
    const o = exact(g, ['id', 'label', 'condition', 'unit', 'comparator', 'method', 'adjustment', 'rows', 'citations'], at);
    need(typeof o.id === 'string' && slugRe.test(o.id) && !ids.has(o.id), at, 'id が不正か重複しています');
    ids.add(o.id);
    need(text(o.label), at, '見出しがありません');
    need(textOrNull(o.condition) && textOrNull(o.unit) && textOrNull(o.method) && textOrNull(o.adjustment), at, '条件・単位・測定法・補正は文字列か null です');
    need(o.comparator === 'lt' || o.comparator === null, at, "比較の向きは 'lt' か null です");
    need(Array.isArray(o.rows) && o.rows.length > 0, at, '行がありません');
    const ages = new Set<string>();
    for (const row of o.rows) {
      const x = exact(row, ['age', 'male', 'female'], at);
      need(text(x.age) && text(x.male) && text(x.female), at, '年齢区分・男性・女性の値がありません');
      need(!ages.has(x.age), at, `年齢区分が重複しています（${x.age}）`);
      ages.add(x.age);
    }
    citations(o.citations, sources, at);
  }
  need(Array.isArray(t.lines), where, '注記は配列です');
  for (const [i, l] of t.lines.entries()) {
    const at = `${where} lines[${i}]`;
    const o = exact(l, ['text', 'citations'], at);
    need(text(o.text), at, '注記の文がありません');
    citations(o.citations, sources, at);
  }
  return raw as EditorialRevision;
}

/** 本文改訂は初版の本文段落（導入を除く）に紐づける。追加出典も改訂ファイルに含め、指紋で承認を照合する。 */
export function parseBodyRevision(raw: unknown, sources: ReadonlyMap<string, EditorialSource>, article: EditorialArticle, where = 'content'): BodyRevision {
  const r = exact(raw, ['slug', 'body'], where);
  need(r.slug === article.slug, where, '初版の記事と slug が違います');
  const b = exact(r.body, ['patches', 'sources'], where);
  need(Array.isArray(b.sources), where, '追加出典は配列です');
  const combined = new Map(sources);
  const added = new Set<string>();
  for (const rawSource of b.sources) {
    assertSource(rawSource);
    need(!combined.has(rawSource.source_id), where, '出典IDの重複・上書きはできません');
    combined.set(rawSource.source_id, rawSource);
    added.add(rawSource.source_id);
  }
  need(Array.isArray(b.patches) && b.patches.length > 0, where, '差し替える本文段落がありません');
  const indices = new Set<number>();
  const used = new Set<string>();
  for (const rawPatch of b.patches) {
    const patch = exact(rawPatch, ['index', 'paragraphs'], where);
    need(typeof patch.index === 'number' && Number.isInteger(patch.index) && patch.index >= 1 && patch.index < article.paragraphs.length && !indices.has(patch.index), where, '本文段落の位置が不正か重複しています');
    indices.add(patch.index);
    need(Array.isArray(patch.paragraphs) && patch.paragraphs.length > 0, where, '差し替え段落がありません');
    for (const rawParagraph of patch.paragraphs) {
      const part = exact(rawParagraph, ['heading', 'text', 'citations'], where);
      need(textOrNull(part.heading) && text(part.text), where, '本文の見出しまたは文章が不正です');
      citations(part.citations, combined, where);
      for (const c of part.citations as RevisionCitation[]) used.add(c.source_id);
    }
  }
  for (const id of added) need(used.has(id), where, '本文に参照のない追加出典があります');
  // 既存の図表は初版の出典IDに依存する。本文改訂でその出典の参照先を失わない。
  const shown = new Set(used);
  for (const [index, part] of article.paragraphs.entries()) {
    if (!indices.has(index)) for (const c of part.citations) shown.add(c.source_id);
  }
  if (article.flow) {
    for (const line of [...article.flow.items.flatMap((item) => item.lines), ...article.flow.results.map((result) => result.line)]) {
      for (const c of line.citations) shown.add(c.source_id);
    }
  }
  for (const part of article.paragraphs) for (const c of part.citations) {
    need(shown.has(c.source_id), where, '初版の出典への導線が失われます');
  }
  return raw as BodyRevision;
}

function parsePageRevision(raw: unknown, sources: ReadonlyMap<string, EditorialSource>, article: EditorialArticle, where: string, sha256: string, revisedOn: string | null): PageRevision {
  if (raw !== null && typeof raw === 'object' && Object.hasOwn(raw, 'body')) {
    const revision = parseBodyRevision(raw, sources, article, where);
    return { body: revision.body, sha256, revisedOn };
  }
  const revision = parseRevision(raw, sources, where);
  need(revision.slug === article.slug, where, '内容ファイルの slug が違います');
  return { thresholds: revision.thresholds, sha256, revisedOn };
}

/** 元の本文位置と挿入図表の位置を保った表示用の段落群。導入（index=0）は対象外。 */
export function bodySegments(article: EditorialArticle, revision?: BodyPageRevision) {
  const patches = new Map(revision?.body.patches.map((patch) => [patch.index, patch.paragraphs]) ?? []);
  return article.paragraphs.slice(1).map((paragraph, index) => ({
    index: index + 1,
    paragraphs: patches.get(index + 1) ?? [paragraph],
    revised: patches.has(index + 1),
  }));
}

/** 改訂のもとになった初版の記事の指紋。初版が差し替わると変わり、古い承認は使えなくなる。 */
export const revisionBase = (article: EditorialArticle): string => sha256(article);

/** 承認の記録を読む。ファイルがなければ承認はまだない。形が違えば誤りにする。 */
export function loadRevisionRecord(file = EDITORIAL_REVISION_RECORD): RevisionApproval[] {
  if (!existsSync(file)) return [];
  const r = exact(JSON.parse(readFileSync(file, 'utf8')), ['schema', 'revisions'], file);
  need(r.schema === 'owner-editorial-revision/1' && Array.isArray(r.revisions), file, '承認の記録の形が違います');
  const slugs = new Set<string>();
  return r.revisions.map((x: unknown) => {
    const o = exact(x, ['slug', 'sha256', 'base_sha256', 'approved_on'], file);
    need(typeof o.slug === 'string' && slugRe.test(o.slug) && !slugs.has(o.slug), file, 'slug が不正か重複しています');
    slugs.add(o.slug);
    need(typeof o.sha256 === 'string' && hashRe.test(o.sha256) && typeof o.base_sha256 === 'string' && hashRe.test(o.base_sha256), file, '指紋がありません');
    need(typeof o.approved_on === 'string' && dateRe.test(o.approved_on), file, '承認の日付がありません');
    return { slug: o.slug, sha256: o.sha256, base_sha256: o.base_sha256, approved_on: o.approved_on } as RevisionApproval;
  });
}

/** いまの初版に対して有効な承認（初版の指紋が違う古い承認は使わない）。 */
export const revisionApprovalFor = (records: readonly RevisionApproval[], article: EditorialArticle): RevisionApproval | undefined =>
  records.find((r) => r.slug === article.slug && r.base_sha256 === revisionBase(article));

export interface RevisionLoadOptions {
  record?: string;
  dir?: string;
  /** 確認用のビルドだけ：承認前の内容ファイルの置き場。null なら読まない。 */
  previewDir?: string | null;
  warn?: (message: string) => void;
}

/**
 * 公開済みのページに付ける改訂を読む（slug ごと）。
 * 承認の記録があるのに、内容ファイルがない・指紋が違う・形が違うときは誤りにする（ビルドを止める）。
 * 初版が差し替わって古くなった承認は使わない（知らせるだけ）。
 */
export function loadEditorialRevisions(pages: readonly EditorialPage[], sources: ReadonlyMap<string, EditorialSource>, options: RevisionLoadOptions = {}): Map<string, PageRevision> {
  const { record = EDITORIAL_REVISION_RECORD, dir = EDITORIAL_REVISION_DIR, previewDir = null, warn = (m) => console.warn(m) } = options;
  const bySlug = new Map(pages.map((p) => [p.article.slug, p]));
  const out = new Map<string, PageRevision>();
  for (const approval of loadRevisionRecord(record)) {
    const page = bySlug.get(approval.slug);
    need(page, approval.slug, '承認の記録の slug に当たる公開済みのページがありません');
    const file = join(dir, `${approval.slug}.json`);
    need(existsSync(file), approval.slug, `内容ファイルがありません（${file}）`);
    const body = readFileSync(file, 'utf8');
    need(sha256(body) === approval.sha256, approval.slug, '内容ファイルの指紋が承認の記録と違います');
    const raw: unknown = JSON.parse(body);
    const isBody = raw !== null && typeof raw === 'object' && Object.hasOwn(raw, 'body');
    // 基準値改訂の形は、初版の指紋が変わっていても従来どおり検査する。
    const thresholdRevision = isBody ? null : parsePageRevision(raw, sources, page.article, file, approval.sha256, approval.approved_on);
    // 本文改訂の段落位置は指紋が一致する初版に対してのみ検査する。
    if (approval.base_sha256 !== revisionBase(page.article)) {
      warn(`編集初版の改訂 ${approval.slug}：もとの初版が変わったため、承認を使いません（承認を取り直してください）`);
      continue;
    }
    out.set(approval.slug, thresholdRevision ?? parsePageRevision(raw, sources, page.article, file, approval.sha256, approval.approved_on));
  }
  if (previewDir && existsSync(previewDir)) {
    for (const name of readdirSync(previewDir).filter((n) => n.endsWith('.json')).sort()) {
      const slug = name.replace(/\.json$/, '');
      if (out.has(slug)) continue;
      const file = join(previewDir, name);
      const body = readFileSync(file, 'utf8');
      const page = bySlug.get(slug);
      need(page, slug, '内容ファイルの slug に当たる公開済みのページがありません');
      out.set(slug, parsePageRevision(JSON.parse(body), sources, page.article, file, sha256(body), null));
    }
  }
  return out;
}
