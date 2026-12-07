/**
 * note への受け渡し（ADR-0018）。このサイトを原典・版・履歴の正本とし、note は入口として扱う。
 *
 * - 下書き：公開用スナップショット（人の承認を経た公開中の版だけ）から Markdown の候補を作る。DB・試作版は読まない。
 *   書き出し先は Git 管理外（private-note-drafts/）。投稿は人が手で行う（専用の API・自動投稿は作らない）。
 * - 台帳：data/note/ledger.json（note-ledger/1）。資産の種類と ID・元にした版・サイトの恒久URL・出典・note の URL・状態・日付・訂正の記録。
 *   台帳は ID と URL だけを持ち、本文は持たない。
 * - 訂正の対象：台帳と公開用スナップショットを突き合わせ、改訂・撤回・取り下げ・出典の変更があった投稿を挙げる。
 *
 * 原著の本文・図表・基準表は下書きに入れない。原著の権利は権利者にあり、このサイトの利用条件では上書きしない。
 */
import type { AssetView, BodySectionView, EvidenceView, Snapshot } from './snapshot-types.ts';
import { pathForSlug } from './reference/catalog.ts';

export const NOTE_LEDGER_SCHEMA = 'note-ledger/1';
export const NOTE_DRAFT_SCHEMA = 'note-draft/1';
export type NoteRefKind = 'article' | 'evidence' | 'concept';
export type NoteStatus = 'draft' | 'posted' | 'withdrawn';
export interface NoteRef { kind: NoteRefKind; id: string }

export interface NoteLedgerEntry {
  note_id: string;
  ref: NoteRef;
  /** note の本文の元にしたサイトの版 */
  version_no: number;
  /** 元にしたページの恒久URL（パス） */
  site_path: string;
  /** 出典（研究の ID、基本概念は原典のキー）。下書きを作ったときの値 */
  sources: string[];
  status: NoteStatus;
  note_url: string | null;
  drafted_at: string;
  posted_at: string | null;
  /** note 側を最後に更新した日 */
  updated_at: string | null;
  corrections: { date: string; change: string }[];
}
export interface NoteLedger { schema: typeof NOTE_LEDGER_SCHEMA; entries: NoteLedgerEntry[] }

/** 下書きの対象：公開用スナップショットにあるページ（ない・撤回は null と理由） */
export interface NoteTarget {
  ref: NoteRef;
  title: string;
  dek: string | null;
  path: string;
  version_no: number;
  /** サイトでの内容の更新日（公開の履歴の最後。なければ版の更新日時） */
  updated_at: string;
  sections: BodySectionView[];
  sources: { id: string; citation: string; url: string | null; site_path: string | null }[];
  /** 本文を転載しない（基本概念：基準表・図は原典の権利） */
  linkOnly: boolean;
}

const lastPublished = (a: AssetView) => a.revisions?.at(-1)?.published_at ?? a.updated_at;

export function citation(e: EvidenceView): { citation: string; url: string | null } {
  const authors = e.authors.length > 3 ? `${e.authors.slice(0, 3).join(', ')}, et al.` : e.authors.join(', ');
  const year = e.pub_date?.iso.slice(0, 4) ?? '';
  const doi = e.identifiers.find((i) => i.type === 'doi');
  const pmid = e.identifiers.find((i) => i.type === 'pmid');
  const id = doi ? `doi:${doi.value}` : pmid ? `PMID ${pmid.value}` : '';
  // 末尾のピリオド（et al.・題）を重ねない
  const text = [authors, e.title_original, [e.journal_abbr ?? e.journal, year].filter(Boolean).join(' '), id].filter(Boolean).map((p) => p.replace(/\.\s*$/, '')).join('. ');
  return { citation: text, url: doi?.url ?? pmid?.url ?? null };
}

const evidenceSources = (snap: Snapshot, ids: string[]) => ids.map((id) => {
  const e = snap.evidence.find((x) => x.evidence_id === id);
  if (!e) return { id, citation: '（公開中の研究ではありません）', url: null, site_path: null };
  return { id, ...citation(e), site_path: `/evidence/${id}/` };
});

/** 公開用スナップショットから下書きの対象を引く。ない・撤回・要約のない研究は理由を返す */
export function noteTarget(snap: Snapshot, ref: NoteRef): NoteTarget | { error: string } {
  if (snap.meta.channel !== 'public') return { error: 'note drafts are made from the public snapshot only (approved, published versions)' };
  if (ref.kind === 'article') {
    const a = snap.articles.find((x) => x.asset_id === ref.id && x.human_approved);
    if (!a) return { error: `article ${ref.id} is not published on the site` };
    return { ref, title: a.title, dek: a.dek, path: `/learn/${a.slug}/`, version_no: a.version_no, updated_at: lastPublished(a), sections: a.sections, sources: evidenceSources(snap, a.evidence_ids), linkOnly: false };
  }
  if (ref.kind === 'evidence') {
    const e = snap.evidence.find((x) => x.evidence_id === ref.id);
    if (!e) return { error: `evidence ${ref.id} is not published on the site` };
    if (e.retracted) return { error: `evidence ${ref.id} is retracted; do not promote it on note` };
    const s = e.summary;
    if (!s?.human_approved) return { error: `evidence ${ref.id} has no published summary (a bibliographic card alone is not a note article)` };
    return { ref, title: e.title_ja?.text ?? e.title_original, dek: s.dek, path: `/evidence/${e.evidence_id}/`, version_no: s.version_no, updated_at: lastPublished(s), sections: s.sections, sources: evidenceSources(snap, [e.evidence_id]), linkOnly: false };
  }
  const c = (snap.concepts ?? []).find((x) => x.asset_id === ref.id && x.human_approved);
  if (!c) return { error: `concept ${ref.id} is not published on the site` };
  const keys = Array.isArray(c.extra['source_keys']) ? (c.extra['source_keys'] as unknown[]).filter((k): k is string => typeof k === 'string') : [];
  const sources = keys.map((k) => {
    const s = (snap.concept_sources ?? []).find((x) => x.source_key === k);
    return { id: k, citation: s ? `${s.title}（${s.edition}）` : k, url: s?.url ?? null, site_path: null };
  });
  return { ref, title: c.title, dek: c.dek, path: pathForSlug(c.slug), version_no: c.version_no, updated_at: lastPublished(c), sections: [], sources, linkOnly: true };
}

const jaDate = (iso: string) => new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(iso));
/** 行頭の記号だけを無効にする（note に貼ったとき本文中にバックスラッシュが見えないよう、文中の記号は変えない） */
const mdEscape = (s: string) => s.replace(/^(\s*)([#>*+-]|\d+\.)(\s)/, '$1\\$2$3');

/** note に貼る Markdown の本文（候補）。サイトへ戻る導線・版・更新日・出典・権利・医学的助言でない旨を末尾に付ける */
export function noteMarkdown(t: NoteTarget, siteOrigin: string): string {
  const url = `${siteOrigin}${t.path}`;
  const out: string[] = [`# ${mdEscape(t.title)}`, ''];
  if (t.dek) out.push(mdEscape(t.dek), '');
  if (t.linkOnly) {
    out.push('定義・基準表・原典との対応は、老年医学マガジンのページで確かめてください。基準表と図は原典の権利のため、ここには転載しません。', '', url, '');
  } else {
    for (const s of t.sections) {
      out.push(`## ${mdEscape(s.heading)}`, '');
      for (const b of s.blocks) {
        if (b.type === 'paragraphs') for (const p of b.text ?? []) out.push(mdEscape(p), '');
        else for (const i of b.items ?? b.text ?? []) out.push(`- ${mdEscape(i)}`);
        if (b.type !== 'paragraphs') out.push('');
      }
    }
  }
  out.push('---', '', `この文章は、老年医学マガジンの「${mdEscape(t.title)}」（第${t.version_no}版、${jaDate(t.updated_at)}更新）をもとにしています。最新の内容・訂正・版の履歴は次のページにあります。`, '', url, '');
  if (t.sources.length) {
    out.push('出典（原著）', '');
    for (const s of t.sources) out.push(`- ${mdEscape(s.citation)}${s.url ? ` ${s.url}` : ''}`);
    out.push('');
  }
  out.push('原著の題・著者名・雑誌名などの書誌は原著のものです。原著の本文・図表・基準の権利はそれぞれの権利者にあり、老年医学マガジンの利用条件は原著には及びません。', '');
  out.push('この情報は医学的助言ではありません。治療の開始・変更・中止は、医師・薬剤師などに相談してください。', '');
  return out.join('\n');
}

/** 下書きの管理用の情報（Markdown の隣に置く。台帳に写す値） */
export function noteDraftMeta(t: NoteTarget, siteOrigin: string, today: string) {
  return {
    schema: NOTE_DRAFT_SCHEMA,
    ref: t.ref, version_no: t.version_no, site_url: `${siteOrigin}${t.path}`, site_updated_at: t.updated_at,
    sources: t.sources.map((s) => ({ id: s.id, citation: s.citation, url: s.url })),
    ledger_entry: {
      note_id: `${t.ref.kind}-${t.ref.id}`.toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 60),
      ref: t.ref, version_no: t.version_no, site_path: t.path, sources: t.sources.map((s) => s.id),
      status: 'draft', note_url: null, drafted_at: today, posted_at: null, updated_at: null, corrections: [],
    } satisfies NoteLedgerEntry,
  };
}

const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** 台帳の形の検査 */
export function ledgerShapeErrors(raw: unknown): string[] {
  if (!isObj(raw) || raw['schema'] !== NOTE_LEDGER_SCHEMA || !Array.isArray(raw['entries'])) return [`ledger must be { schema: "${NOTE_LEDGER_SCHEMA}", entries: [] }`];
  const e: string[] = [];
  const ids = new Set<string>();
  raw['entries'].forEach((x: unknown, n) => {
    const at = `entries[${n}]`;
    if (!isObj(x)) { e.push(`${at} must be an object`); return; }
    if (typeof x['note_id'] !== 'string' || !/^[a-z0-9-]{3,60}$/.test(x['note_id'])) e.push(`${at}.note_id must be 3-60 lowercase letters, digits or hyphens`);
    else if (ids.has(x['note_id'])) e.push(`${at}.note_id repeats ${x['note_id']}`);
    else ids.add(x['note_id']);
    const ref = x['ref'];
    if (!isObj(ref) || !['article', 'evidence', 'concept'].includes(String(ref['kind'])) || typeof ref['id'] !== 'string' || !/^[A-Za-z0-9_.-]{1,120}$/.test(ref['id'])) e.push(`${at}.ref must be { kind: article|evidence|concept, id }`);
    if (!Number.isInteger(x['version_no']) || (x['version_no'] as number) < 1) e.push(`${at}.version_no must be a positive integer`);
    if (typeof x['site_path'] !== 'string' || !/^\/[A-Za-z0-9_./-]*\/$/.test(x['site_path'])) e.push(`${at}.site_path must be a site path like /learn/slug/`);
    if (!Array.isArray(x['sources']) || x['sources'].some((s: unknown) => typeof s !== 'string')) e.push(`${at}.sources must be a list of ids`);
    const status = x['status'];
    if (!['draft', 'posted', 'withdrawn'].includes(String(status))) e.push(`${at}.status must be draft, posted or withdrawn`);
    const url = x['note_url'];
    if (status === 'draft' && url !== null) e.push(`${at}: a draft has note_url null (not posted)`);
    if (status === 'posted' && (typeof url !== 'string' || !/^https:\/\/[^\s/]+\/\S+$/.test(url))) e.push(`${at}: a posted entry needs note_url (https)`);
    if (typeof x['drafted_at'] !== 'string' || !DATE.test(x['drafted_at'])) e.push(`${at}.drafted_at must be YYYY-MM-DD`);
    for (const k of ['posted_at', 'updated_at'] as const) if (x[k] !== null && (typeof x[k] !== 'string' || !DATE.test(x[k] as string))) e.push(`${at}.${k} must be YYYY-MM-DD or null`);
    if (status === 'posted' && x['posted_at'] === null) e.push(`${at}: a posted entry needs posted_at`);
    if (!Array.isArray(x['corrections']) || x['corrections'].some((c: unknown) => !isObj(c) || typeof c['date'] !== 'string' || !DATE.test(c['date']) || typeof c['change'] !== 'string' || c['change'].trim() === '')) e.push(`${at}.corrections must be a list of { date, change }`);
  });
  return e;
}

export type SiteState = 'published' | 'retracted' | 'not_published';
export interface NoteStatusRow { entry: NoteLedgerEntry; siteState: SiteState; currentVersion: number | null; currentPath: string | null; actions: string[] }

/** 台帳の各行の、サイトの現在の状態と、note 側で必要な対応（訂正の対象） */
export function noteStatus(ledger: NoteLedger, snap: Snapshot): NoteStatusRow[] {
  return ledger.entries.map((entry) => {
    const actions: string[] = [];
    let siteState: SiteState = 'not_published';
    let currentVersion: number | null = null;
    let currentPath: string | null = null;
    let currentSources: string[] | null = null;
    const ev = entry.ref.kind === 'evidence' ? snap.evidence.find((x) => x.evidence_id === entry.ref.id) : undefined;
    if (ev?.retracted) siteState = 'retracted';
    const t = noteTarget(snap, entry.ref);
    if (!('error' in t)) { siteState = 'published'; currentVersion = t.version_no; currentPath = t.path; currentSources = t.sources.map((s) => s.id); }
    if (entry.status === 'withdrawn') return { entry, siteState, currentVersion, currentPath, actions };
    const live = entry.status === 'posted';
    if (siteState === 'retracted') actions.push(live ? '研究の撤回：note に撤回の注記を加えるか、記事を非公開にする' : '研究の撤回：下書きを破棄する');
    else if (siteState === 'not_published') actions.push(live ? 'サイトで公開していない（取り下げ）：note の記事も取り下げ、台帳を withdrawn にする' : 'サイトで公開していない：下書きを破棄する');
    else {
      if (currentVersion! > entry.version_no) actions.push(live ? `サイトが第${currentVersion}版に改訂：note の本文を更新するか改訂の注記を加え、台帳の版と訂正の記録を更新する` : `サイトが第${currentVersion}版に改訂：下書きを作り直す`);
      if (currentPath !== entry.site_path) actions.push(`サイトの URL が ${currentPath} に変わった：note のリンクを直す`);
      if (currentSources && currentSources.join() !== entry.sources.join()) actions.push('出典が変わった：note の出典の一覧を直す');
      // 出典の研究が撤回された：記事自体は公開中なので、note 側の対応として知らせる（誤りではない）
      for (const id of currentSources ?? []) {
        if (snap.evidence.find((x) => x.evidence_id === id)?.retracted === true) actions.push(live ? `出典の研究 ${id} が撤回された：note に撤回の注記を加え、本文の該当箇所を見直す` : `出典の研究 ${id} が撤回された：下書きを作り直すか破棄する`);
      }
    }
    return { entry, siteState, currentVersion, currentPath, actions };
  });
}

/**
 * CI の試験で使う：台帳の形の誤りと、公開リポジトリに置けない行（下書き・投稿済みなのに公開用スナップショットにない）。
 * 改訂・URL・出典の変更は誤りではなく対応（noteStatus）として扱う。
 */
export function ledgerErrors(raw: unknown, snap: Snapshot): string[] {
  const shape = ledgerShapeErrors(raw);
  if (shape.length) return shape;
  return noteStatus(raw as NoteLedger, snap)
    .filter((r) => r.entry.status !== 'withdrawn' && r.siteState !== 'published')
    .map((r) => `${r.entry.note_id}: ${r.entry.ref.kind}:${r.entry.ref.id} is ${r.siteState} on the site. ${r.actions.join(' ')}`);
}
