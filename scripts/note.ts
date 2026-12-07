/**
 * note への受け渡し（ADR-0018）。読むのはコミット済みの公開用スナップショットと台帳だけで、DB・ネットワークには接続しない。
 *
 *   npm run note -- draft article:<資産ID> [--out <フォルダ>]   Markdown の候補と管理用の情報を書き出す（既定は Git 管理外の private-note-drafts/）
 *   npm run note -- draft evidence:<GME-…>                      承認済みの要約がある研究だけ
 *   npm run note -- draft concept:<資産ID>                      本文は転載せず、サイトへの案内だけ
 *   npm run note -- status                                       台帳の各行の状態と、note 側で必要な対応（訂正の対象）
 *
 * 投稿は人が note の編集画面で行う。投稿したら data/note/ledger.json の行を posted にし、note の URL と日付を記録して PR にする。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isMainModule } from '../pipeline/is-main.ts';
import { PUBLISHED_PUBLIC_SNAPSHOT } from '../pipeline/published-snapshot.ts';
import type { Snapshot } from '../pipeline/snapshot-types.ts';
import { ledgerShapeErrors, noteDraftMeta, noteMarkdown, noteStatus, noteTarget, type NoteLedger, type NoteRefKind } from '../pipeline/note.ts';

export const LEDGER_FILE = 'data/note/ledger.json';
export const DEFAULT_OUT = 'private-note-drafts';
const siteOrigin = (process.env['SITE_URL'] ?? 'https://geriatrics-magazine.netlify.app').replace(/\/$/, '');

export function parseRef(arg: string | undefined): { kind: NoteRefKind; id: string } {
  const m = /^(article|evidence|concept):([A-Za-z0-9_.-]{1,120})$/.exec(arg ?? '');
  if (!m) throw new Error('give the page as article:<asset id>, evidence:<GME-…> or concept:<asset id>');
  return { kind: m[1] as NoteRefKind, id: m[2]! };
}

export function readLedger(file = LEDGER_FILE): NoteLedger {
  const raw: unknown = JSON.parse(readFileSync(file, 'utf8'));
  const errors = ledgerShapeErrors(raw);
  if (errors.length) throw new Error(`${file}:\n  ${errors.join('\n  ')}`);
  return raw as NoteLedger;
}

export function draft(snap: Snapshot, args: string[], today = new Date().toISOString().slice(0, 10)): { files: string[] } {
  const ref = parseRef(args[0]);
  const o = args.indexOf('--out');
  const out = resolve(o >= 0 && args[o + 1] ? args[o + 1]! : DEFAULT_OUT);
  const t = noteTarget(snap, ref);
  if ('error' in t) throw new Error(`${t.error}. Nothing was written.`);
  mkdirSync(out, { recursive: true });
  const base = join(out, `${ref.kind}-${ref.id}-v${t.version_no}`);
  writeFileSync(`${base}.md`, noteMarkdown(t, siteOrigin));
  writeFileSync(`${base}.meta.json`, `${JSON.stringify(noteDraftMeta(t, siteOrigin, today), null, 2)}\n`);
  return { files: [`${base}.md`, `${base}.meta.json`] };
}

if (isMainModule(import.meta.url)) {
  const [cmd, ...args] = process.argv.slice(2);
  const snap = JSON.parse(readFileSync(PUBLISHED_PUBLIC_SNAPSHOT, 'utf8')) as Snapshot;
  try {
    if (cmd === 'draft') {
      const r = draft(snap, args);
      console.log(`wrote (not committed; paste the .md into note by hand, then record the post in ${LEDGER_FILE}):\n  ${r.files.join('\n  ')}`);
    } else if (cmd === 'status') {
      const rows = noteStatus(readLedger(), snap);
      if (!rows.length) console.log('台帳に行はありません（note への投稿・下書きの記録なし）。');
      for (const r of rows) {
        console.log(`${r.entry.note_id}  ${r.entry.status}  ${r.entry.ref.kind}:${r.entry.ref.id}  元の版 ${r.entry.version_no} / サイト ${r.currentVersion ?? '—'}（${r.siteState}）  ${r.entry.note_url ?? ''}`);
        for (const a of r.actions) console.log(`  → ${a}`);
      }
      const n = rows.filter((r) => r.actions.length).length;
      console.log(n ? `対応が必要な行：${n}` : '対応が必要な行はありません。');
    } else {
      throw new Error('usage: npm run note -- draft <kind:id> [--out <dir>] | status');
    }
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  }
}
