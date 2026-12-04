/**
 * 公開データの書き出し（docs/design/site-definition.md §7、docs/data-spec.md §7.3）。
 * 範囲は画面と同じ：公開版では承認済み（要約か書誌カード）で撤回されていない研究だけ、項目は人が原文と照合したものだけ。
 * どのファイルにも版（スナップショットの content_hash と生成日時）を添え、引用・再現ができるようにする。
 * 利用条件（data/site/data-policy.json の license）が決まるまで、公開版には書き出さない（試作版で形式だけを確かめる）。
 * 新しい項目を足すときは、画面に出している項目かを先に確かめ、scripts/verify-public-build.ts の検査も足す。
 */
import type { Channel, EvidenceView, FieldView, Snapshot } from '../../pipeline/snapshot-types';
import type { PartialDate } from '../../pipeline/dates';
import { fieldText } from './evidence-compare';

export interface DataLicense { id: string; name: string; url: string }
export interface DataPolicy { license: DataLicense | null; attribution: string }

export const DATA_FILES = ['index.json', 'evidence.json', 'evidence.csv', 'topics.json'] as const;
export type DataFile = (typeof DATA_FILES)[number];
export const DATA_SCHEMA = 'geriatrics-magazine/data@1';

export function dataExportEnabled(preview: boolean, policy: DataPolicy): boolean {
  // license の項目がない（undefined）ときも「未定」として扱う（漏えい検査の判定と同じ）
  return preview || policy.license != null;
}

export interface ExportMeta {
  schema: string;
  channel: Channel;
  generated_at: string;
  content_hash: string;
  license: DataLicense | null;
  attribution: string;
}

export interface EvidenceRecord {
  evidence_id: string;
  url: string;
  title_original: string;
  title_ja: string | null;
  title_ja_status: string | null;
  authors: string[];
  journal: string | null;
  volume: string | null;
  issue: string | null;
  pages: string | null;
  /** 原典の精度のまま（YYYY / YYYY-MM / YYYY-MM-DD）。分からない部分を埋めない */
  pub_date: string | null;
  design: string | null;
  design_code: string | null;
  doi: string | null;
  pmid: string | null;
  topics: string[];
  sample_size: string | null;
  sample_size_verified: boolean | null;
  followup: string | null;
  followup_verified: boolean | null;
  /** 掲載日（site-definition.md §4）。公開の履歴がなければ null */
  listed_at: string | null;
  summary_approved: boolean;
  retracted: boolean;
  record_version_hash: string;
}

const datePart = (d: PartialDate | null): string | null =>
  d ? (d.precision === 'year' ? d.iso.slice(0, 4) : d.precision === 'month' ? d.iso.slice(0, 7) : d.iso.slice(0, 10)) : null;
const ident = (e: EvidenceView, type: string) => e.identifiers.find((i) => i.type === type)?.value ?? null;

/** 画面に出すのと同じ範囲の研究。公開版は承認済み（要約か書誌カード）で撤回されていないものだけ */
export function exportableEvidence(snap: Snapshot): EvidenceView[] {
  if (snap.meta.channel === 'preview') return snap.evidence;
  return snap.evidence.filter((e) => (e.summary?.human_approved || e.card?.human_approved) && !e.retracted);
}

function field(f: FieldView | undefined, channel: Channel): { text: string | null; verified: boolean | null } {
  const text = fieldText(f);
  if (!text || !f) return { text: null, verified: null };
  // 公開版は人が原文と照合した値だけ（スナップショットの段階でも絞られているが、ここでも確かめる）
  if (channel === 'public' && !f.human_verified) return { text: null, verified: null };
  return { text, verified: f.human_verified };
}

export function evidenceRecords(snap: Snapshot, absoluteUrl: (path: string) => string): EvidenceRecord[] {
  const ch = snap.meta.channel;
  return exportableEvidence(snap).map((e) => {
    const n = field(e.fields['sample_size'], ch);
    const fu = field(e.fields['followup'], ch);
    return {
      evidence_id: e.evidence_id,
      url: absoluteUrl(`/evidence/${e.evidence_id}/`),
      title_original: e.title_original,
      title_ja: e.title_ja?.text ?? null,
      title_ja_status: e.title_ja?.status ?? null,
      authors: e.authors,
      journal: e.journal,
      volume: e.volume,
      issue: e.issue,
      pages: e.pages,
      pub_date: datePart(e.pub_date),
      design: e.design?.label_ja ?? null,
      design_code: e.design?.code ?? null,
      doi: ident(e, 'doi'),
      pmid: ident(e, 'pmid'),
      topics: e.topics,
      sample_size: n.text,
      sample_size_verified: n.verified,
      followup: fu.text,
      followup_verified: fu.verified,
      listed_at: e.listed_at ?? null,
      summary_approved: !!e.summary?.human_approved,
      retracted: e.retracted,
      record_version_hash: e.record_version_hash,
    };
  });
}

/**
 * RFC 4180 の CSV（CRLF、必要なときだけ引用符）。表計算ソフトで文字化けしないよう UTF-8 の BOM を付ける。
 * 表計算ソフトが数式として実行しないよう、= + - @ タブ CR で始まる値は先頭に ' を付けて引用符で囲む
 * （題名・著者名は外部の書誌から入るため。値をそのまま使うときは JSON を使う。docs/data-spec.md §7.3）
 */
export function toCsv(rows: Record<string, unknown>[], columns: string[]): string {
  const cell = (v: unknown): string => {
    const raw = v == null ? '' : Array.isArray(v) ? v.join('; ') : String(v);
    const s = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return s !== raw || /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + [columns.join(','), ...rows.map((r) => columns.map((c) => cell(r[c])).join(','))].join('\r\n') + '\r\n';
}

export const EVIDENCE_COLUMNS: (keyof EvidenceRecord)[] = [
  'evidence_id', 'url', 'title_original', 'title_ja', 'title_ja_status', 'authors', 'journal', 'volume', 'issue', 'pages', 'pub_date',
  'design', 'design_code', 'doi', 'pmid', 'topics', 'sample_size', 'sample_size_verified', 'followup', 'followup_verified',
  'listed_at', 'summary_approved', 'retracted', 'record_version_hash',
];

export function buildExport(snap: Snapshot, policy: DataPolicy, absoluteUrl: (path: string) => string): Record<DataFile, { body: string; type: string }> {
  const meta: ExportMeta = {
    schema: DATA_SCHEMA,
    channel: snap.meta.channel,
    generated_at: snap.meta.generated_at,
    content_hash: snap.meta.content_hash,
    license: policy.license,
    attribution: policy.attribution,
  };
  const evidence = evidenceRecords(snap, absoluteUrl);
  const ids = new Set(evidence.map((e) => e.evidence_id));
  const topics = snap.topics.map((t) => ({
    topic_id: t.topic_id,
    name_ja: t.name_ja,
    name_en: t.name_en ?? null,
    url: absoluteUrl(`/topics/${t.topic_id}/`),
    evidence_ids: t.evidence_ids.filter((id) => ids.has(id)),
  }));
  // 目録は人が読めるよう整形し、件数の多いファイルは詰めて書く（数万件で数十MBにしない）
  const json = (v: unknown) => JSON.stringify(v, null, 2) + '\n';
  const compact = (v: unknown) => JSON.stringify(v) + '\n';
  const files = [
    { path: '/data/evidence.json', format: 'application/json', rows: evidence.length },
    { path: '/data/evidence.csv', format: 'text/csv', rows: evidence.length },
    { path: '/data/topics.json', format: 'application/json', rows: topics.length },
  ];
  return {
    'index.json': { body: json({ meta, files: files.map((f) => ({ ...f, url: absoluteUrl(f.path) })) }), type: 'application/json' },
    'evidence.json': { body: compact({ meta, items: evidence }), type: 'application/json' },
    'evidence.csv': { body: toCsv(evidence as unknown as Record<string, unknown>[], EVIDENCE_COLUMNS), type: 'text/csv; charset=utf-8' },
    'topics.json': { body: compact({ meta, items: topics }), type: 'application/json' },
  };
}
