/**
 * 月号（ADR-0017）：既存の恒久ページ（基本概念・基準／研究／記事）を束ねる目次。
 *
 * 号の定義はリポジトリのファイル（data/issues/<YYYY-MM>.json、schema issue/1）で、DB や別の CMS は作らない。
 * 号は内容を持たない。収録は ID と収録時の版だけを持ち、題名・要約・日付は表示のたびに公開用スナップショットから引く。
 * そのため、スナップショットにない（未承認・取り下げ）ものは題名を出せず、件数にも数えない。
 *
 * 日付は混ぜない：号の日付（issue_date）・号の公開日（published_at）・収録日（added_at）は号の記録、
 * 原著の出版日・オンライン先行公開日・当サイトへの掲載日・内容の更新日は収録先の記録。
 * 索引（PubMed など）への登録日はスナップショットにないため表示しない（掲載日で代用しない）。
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { PartialDate } from './dates.ts';
import type { AssetView, EvidenceView, Snapshot } from './snapshot-types.ts';
import { pathForSlug } from './reference/catalog.ts';

export const ISSUE_SCHEMA = 'issue/1';
export const CORNERS = ['concepts', 'recent', 'latest'] as const;
export type Corner = (typeof CORNERS)[number];
export type RefKind = 'concept' | 'evidence' | 'article';
export type IssueStatus = 'in_preparation' | 'published';

export const CORNER_LABEL: Record<Corner, { title: string; lead: string }> = {
  concepts: { title: '基本概念・基準', lead: '時間がたっても土台になる定義・診断基準・評価法。版の違いと原典をたどれるページです。' },
  recent: { title: '近年の重要エビデンス', lead: '診療や考え方に影響した研究。発表から年数がたったものも含みます。' },
  latest: { title: '最新エビデンス', lead: '最近発表された研究。新しいことは、確かなことを意味しません。' },
};
/** コーナーに置ける種類。基本概念・基準は概念ページだけ、研究のコーナーは研究と記事 */
const CORNER_KINDS: Record<Corner, readonly RefKind[]> = { concepts: ['concept'], recent: ['evidence', 'article'], latest: ['evidence', 'article'] };
/**
 * 「最新」の点検の目安（月）。原著の出版日（オンライン先行公開があれば早い方）が号の日付からこれより前なら、
 * latest_basis（最新に置く理由）がなければ不合格にする。境界の定義ではなく、取込日・掲載日で最新に見せる誤りの防止。
 */
export const LATEST_GUARD_MONTHS = 12;

export interface IssueEntry {
  ref: { kind: RefKind; id: string };
  /** 収録時の版（概念・記事は資産の版、研究は承認済みの要約の版、要約がなければ書誌カードの版） */
  version_no: number;
  /** 号に収録した日（随時の追加があるため、号の日付とは別） */
  added_at: string;
  /** 選定理由（編集上の理由。研究の結果や医学的な結論は書かない） */
  reason: string;
  /** 最新エビデンスに、出版から時間のたった研究を置く理由 */
  latest_basis?: string;
  /** 公開の取り下げ（収録先がスナップショットにない）の記録 */
  withdrawn?: { date: string; note: string };
}
export interface Issue {
  schema: typeof ISSUE_SCHEMA;
  issue_id: string;
  title: string;
  /** 号の日付（その月の1日） */
  issue_date: string;
  status: IssueStatus;
  /** 号を公開した日（準備中は null） */
  published_at: string | null;
  lead?: string;
  corners: Record<Corner, IssueEntry[]>;
  /** 号の更新履歴（収録の追加・取り下げ・公開）。収録先の医学的な改訂の履歴は各ページにある */
  history: { date: string; change: string }[];
}

const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const ISSUE_ID = /^\d{4}-(0[1-9]|1[0-2])$/;
const REF_ID = /^[A-Za-z0-9_.-]{1,120}$/;
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const nonEmpty = (x: unknown, max = 400): x is string => typeof x === 'string' && x.trim() !== '' && x.length <= max;

/** 号の定義の形の検査（スナップショットを見ない）。file はファイル名の照合用 */
export function issueShapeErrors(raw: unknown, file?: string): string[] {
  const e: string[] = [];
  if (!isObj(raw)) return ['issue must be an object'];
  const i = raw;
  if (i['schema'] !== ISSUE_SCHEMA) e.push(`schema must be "${ISSUE_SCHEMA}"`);
  const id = i['issue_id'];
  if (typeof id !== 'string' || !ISSUE_ID.test(id)) e.push('issue_id must be YYYY-MM');
  else if (file && file.replace(/\.json$/, '') !== id) e.push(`issue_id ${id} does not match the file name ${file}`);
  if (!nonEmpty(i['title'], 80)) e.push('title is required (80 characters or fewer)');
  const date = i['issue_date'];
  if (typeof date !== 'string' || !DATE.test(date)) e.push('issue_date must be YYYY-MM-DD');
  else if (typeof id === 'string' && !date.startsWith(id)) e.push('issue_date must be in the month of issue_id');
  const status = i['status'];
  if (status !== 'in_preparation' && status !== 'published') e.push('status must be in_preparation or published');
  const pub = i['published_at'];
  if (status === 'published' && (typeof pub !== 'string' || !DATE.test(pub))) e.push('a published issue needs published_at (YYYY-MM-DD)');
  if (status === 'in_preparation' && pub !== null) e.push('an issue in preparation has published_at null');
  if (i['lead'] !== undefined && !nonEmpty(i['lead'], 400)) e.push('lead must be a non-empty string (400 characters or fewer)');
  const corners = i['corners'];
  const seen = new Set<string>();
  if (!isObj(corners) || Object.keys(corners).sort().join() !== [...CORNERS].sort().join()) e.push(`corners must have exactly ${CORNERS.join(', ')}`);
  else for (const c of CORNERS) {
    const list = corners[c];
    if (!Array.isArray(list)) { e.push(`corners.${c} must be a list`); continue; }
    list.forEach((x: unknown, n) => {
      const at = `corners.${c}[${n}]`;
      if (!isObj(x)) { e.push(`${at} must be an object`); return; }
      const ref = x['ref'];
      if (!isObj(ref) || !CORNER_KINDS[c].includes(ref['kind'] as RefKind) || typeof ref['id'] !== 'string' || !REF_ID.test(ref['id'])) {
        e.push(`${at}.ref must be { kind: ${CORNER_KINDS[c].join('|')}, id }`);
      } else {
        const key = `${String(ref['kind'])}:${ref['id']}`;
        if (seen.has(key)) e.push(`${at} repeats ${key} (an item appears once per issue)`);
        seen.add(key);
      }
      if (!Number.isInteger(x['version_no']) || (x['version_no'] as number) < 1) e.push(`${at}.version_no must be a positive integer`);
      if (typeof x['added_at'] !== 'string' || !DATE.test(x['added_at'])) e.push(`${at}.added_at must be YYYY-MM-DD`);
      if (!nonEmpty(x['reason'], 200)) e.push(`${at}.reason is required (200 characters or fewer)`);
      if (x['latest_basis'] !== undefined && (c !== 'latest' || !nonEmpty(x['latest_basis'], 200))) e.push(`${at}.latest_basis is only for the latest corner (200 characters or fewer)`);
      const w = x['withdrawn'];
      if (w !== undefined && (!isObj(w) || typeof w['date'] !== 'string' || !DATE.test(w['date']) || !nonEmpty(w['note'], 200))) e.push(`${at}.withdrawn must be { date: YYYY-MM-DD, note }`);
    });
  }
  const history = i['history'];
  if (!Array.isArray(history) || history.length === 0) e.push('history needs at least one entry');
  else {
    history.forEach((h: unknown, n) => {
      if (!isObj(h) || typeof h['date'] !== 'string' || !DATE.test(h['date']) || !nonEmpty(h['change'], 200)) e.push(`history[${n}] must be { date: YYYY-MM-DD, change }`);
    });
    const dates = history.map((h: unknown) => (isObj(h) ? String(h['date']) : ''));
    if (dates.some((d, n) => n > 0 && d < dates[n - 1]!)) e.push('history must be in date order');
  }
  return e;
}

/** data/issues の号をすべて読む（新しい号から）。形の誤りがあれば止める（壊れた目次を配信しない） */
export function loadIssues(dir: string): Issue[] {
  if (!existsSync(dir)) return [];
  const issues = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => {
    let raw: unknown;
    try { raw = JSON.parse(readFileSync(join(dir, f), 'utf8')); } catch (err) { throw new Error(`issue ${f}: invalid JSON (${(err as Error).message})`); }
    const errors = issueShapeErrors(raw, f);
    if (errors.length) throw new Error(`issue ${f}:\n  ${errors.join('\n  ')}`);
    return raw as Issue;
  });
  return issues.sort((a, b) => b.issue_id.localeCompare(a.issue_id));
}

export const isPublished = (i: Issue) => i.status === 'published';
/** 公開済みの号のうち最新（issue_id の最も新しい号）。並び順に頼らない。なければ undefined */
export const latestPublishedIssue = (issues: Issue[]): Issue | undefined =>
  issues.filter(isPublished).reduce<Issue | undefined>((a, b) => (!a || b.issue_id.localeCompare(a.issue_id) > 0 ? b : a), undefined);
export const issueEntries = (i: Issue) => CORNERS.flatMap((c) => i.corners[c].map((entry) => ({ corner: c, entry })));
/** 号の最終更新日（履歴の最後） */
export const issueUpdated = (i: Issue) => i.history.at(-1)!.date;

export interface ItemDates {
  /** 原著の出版日・オンライン先行公開日（研究） */
  pub_date?: PartialDate | null;
  epub_date?: PartialDate | null;
  /** 当サイトへの掲載日（研究：承認済みの要約・書誌カードの初公開） */
  listed_at?: string | null;
  /** 当サイトでの初公開日・内容の更新日（概念・記事・研究の要約の公開の履歴） */
  first_published?: string | null;
  content_updated?: string | null;
}
export type ResolvedEntry =
  | { state: 'available' | 'retracted'; corner: Corner; entry: IssueEntry; title: string; href: string; currentVersion: number | null; revised: boolean; dates: ItemDates }
  /** スナップショットにない。題名・理由は出さない（未承認の内容を漏らさない）。取り下げの記録があれば日付と注記だけ */
  | { state: 'unavailable'; corner: Corner; entry: IssueEntry };

const revisionDates = (a: AssetView | null | undefined): Pick<ItemDates, 'first_published' | 'content_updated'> => {
  const r = a?.revisions ?? [];
  return { first_published: r[0]?.published_at ?? null, content_updated: r.length > 1 ? r.at(-1)!.published_at : null };
};
const evidenceVersion = (e: EvidenceView) => e.summary?.version_no ?? e.card?.version_no ?? null;

export function resolveEntry(snap: Snapshot, corner: Corner, entry: IssueEntry): ResolvedEntry {
  const { kind, id } = entry.ref;
  const done = (title: string, href: string, currentVersion: number | null, dates: ItemDates, retracted = false): ResolvedEntry => ({
    state: retracted ? 'retracted' : 'available', corner, entry, title, href, currentVersion,
    revised: currentVersion !== null && currentVersion > entry.version_no, dates,
  });
  if (kind === 'evidence') {
    const e = snap.evidence.find((x) => x.evidence_id === id);
    if (e) return done(e.title_ja?.text ?? e.title_original, `/evidence/${e.evidence_id}/`, evidenceVersion(e), { pub_date: e.pub_date, epub_date: e.epub_date, listed_at: e.listed_at ?? null, ...revisionDates(e.summary) }, e.retracted);
  } else if (kind === 'article') {
    const a = snap.articles.find((x) => x.asset_id === id);
    if (a) return done(a.title, `/learn/${a.slug}/`, a.version_no, revisionDates(a));
  } else {
    const c = (snap.concepts ?? []).find((x) => x.asset_id === id);
    if (c) return done(c.title, pathForSlug(c.slug), c.version_no, revisionDates(c));
  }
  return { state: 'unavailable', corner, entry };
}

export const resolveIssue = (snap: Snapshot, i: Issue): ResolvedEntry[] => issueEntries(i).map(({ corner, entry }) => resolveEntry(snap, corner, entry));

/** 原著の発表日（オンライン先行公開があれば早い方）。掲載日・取込日は使わない */
export function originalDate(e: Pick<EvidenceView, 'pub_date' | 'epub_date'>): string | null {
  const d = [e.pub_date?.iso, e.epub_date?.iso].filter((x): x is string => !!x).sort();
  return d[0] ?? null;
}
const monthsBefore = (date: string, months: number) => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1 - months, d));
  return t.toISOString().slice(0, 10);
};

/**
 * 号とスナップショットの整合（CI で公開用スナップショットに対して実行する）。
 * - 取り下げの記録のない収録は、スナップショットにあること（未承認の ID を公開リポジトリに置かない）
 * - 収録時の版は現在の版を超えない
 * - 最新エビデンスは原著の発表日で点検する（掲載日で最新に見せない）
 */
export function issueSnapshotErrors(i: Issue, snap: Snapshot): string[] {
  const e: string[] = [];
  const guard = monthsBefore(i.issue_date, LATEST_GUARD_MONTHS);
  for (const r of resolveIssue(snap, i)) {
    const at = `${i.issue_id} ${r.corner} ${r.entry.ref.kind}:${r.entry.ref.id}`;
    if (r.state === 'unavailable') {
      if (!r.entry.withdrawn) e.push(`${at}: not in the public snapshot. Only approved, published items can be listed; record "withdrawn" for an item taken down after it was listed`);
      continue;
    }
    if (r.currentVersion !== null && r.entry.version_no > r.currentVersion) e.push(`${at}: version_no ${r.entry.version_no} is newer than the published version ${r.currentVersion}`);
    if (r.corner === 'latest' && !r.entry.latest_basis) {
      const ev = r.entry.ref.kind === 'evidence'
        ? snap.evidence.filter((x) => x.evidence_id === r.entry.ref.id)
        : snap.evidence.filter((x) => snap.articles.find((a) => a.asset_id === r.entry.ref.id)?.evidence_ids.includes(x.evidence_id));
      const dates = ev.map(originalDate).filter((x): x is string => !!x).sort();
      const newest = dates.at(-1);
      if (!newest) e.push(`${at}: the original publication date is unknown; give latest_basis or use another corner`);
      else if (newest < guard) e.push(`${at}: published ${newest}, more than ${LATEST_GUARD_MONTHS} months before ${i.issue_date}. A recent listing date does not make a study the latest; use "recent" or give latest_basis`);
    }
  }
  return e;
}

/** 「2022年5月」「2022年5月6日」「2022年」（精度を保つ。日を創作しない） */
export function formatPartialDate(d: PartialDate | null | undefined): string | null {
  if (!d) return null;
  const [y, m, day] = d.iso.split('-').map(Number) as [number, number, number];
  return d.precision === 'year' ? `${y}年` : d.precision === 'month' ? `${y}年${m}月` : `${y}年${m}月${day}日`;
}
/** YYYY-MM-DD → 「2026年12月7日」 */
export function formatIsoDate(s: string): string {
  const [y, m, d] = s.slice(0, 10).split('-').map(Number) as [number, number, number];
  return `${y}年${m}月${d}日`;
}
