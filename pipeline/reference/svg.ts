/**
 * FigureTable（figure-table.ts）を SVG の図にする（ADR-0013）。
 * HTML の表と同じモデルから作るため、図だけが別の値を持つことはない。図は HTML の表の代わりにしない（画像だけのページにしない）。
 * 外部フォント・外部画像・スクリプトを使わない自己完結の SVG。文字は <text> で残し、検索・読み上げ・拡大に耐えるようにする。
 */
import { STATE_LABEL, type FigureTable, type TableCell } from './figure-table.ts';

const W = 1200;
const PAD = 40;
const FONT = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP","Noto Sans CJK JP","Yu Gothic",Meiryo,sans-serif';
/** 図の文字の太さ（docs/design/direction.md §3「文字の太さ」の4段に合わせる）。
 *  HTML の表（FigureTableView）と同じ役割に同じ太さを使い、太字（700）は使わない：図の題は 600、列見出し・群の見出し・状態・強調の値は 500 */
export const FW = { medium: '500', semibold: '600' } as const;
const C = { ink: '#1b1b1b', sub: '#4d4d4d', rule: '#c9c6bd', head: '#efece4', changed: '#fff1cc', paper: '#ffffff', accent: '#7a4a00', muted: '#6b6b6b' };

export function escapeXml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
}

/** 文字幅の概算（em）。全角は1、半角英数は約0.56、空白は0.3 */
function charWidth(ch: string): number {
  const cp = ch.codePointAt(0)!;
  if (ch === ' ') return 0.3;
  if (cp < 0x2e80) return cp >= 0x2000 && cp <= 0x206f ? 1 : 0.56; // 記号類（―…）は全角扱い
  return 1;
}
export function textWidth(s: string, size: number): number {
  let w = 0;
  for (const ch of s) w += charWidth(ch);
  return w * size;
}

/** 幅に収まるように折り返す。英単語の途中ではできるだけ切らない */
export function wrap(s: string, width: number, size: number): string[] {
  const out: string[] = [];
  for (const para of s.split('\n')) {
    let line = '';
    const tokens = para.match(/[A-Za-z0-9.,%()\-+/:≥≤<>=]+|\s+|./gu) ?? [];
    for (const tok of tokens) {
      // 行頭禁則：閉じ括弧・句読点は前の行に残す（わずかにはみ出してよい）
      if (/^[、。，．）」』】〕）\]!?！？・ー]$/u.test(tok) && line !== '') { line += tok; continue; }
      const next = line + tok;
      if (textWidth(next, size) <= width || line === '') {
        if (textWidth(tok, size) > width && line === '') {
          // 1語が幅を超える：文字単位で切る
          for (const ch of tok) {
            if (textWidth(line + ch, size) > width && line) { out.push(line); line = ''; }
            line += ch;
          }
        } else line = next;
      } else {
        out.push(line.trimEnd());
        line = tok.trimStart();
      }
    }
    out.push(line.trimEnd());
  }
  return out.filter((l, _i, a) => l !== '' || a.length === 1);
}

interface Col { x: number; w: number }
function layoutColumns(t: FigureTable): Col[] {
  const weights = t.kind === 'criteria' ? [2.1, 2.5, 1.9, 2.4, 1.7] : [2.6, ...t.columns.map(() => 2.3)];
  const total = weights.reduce((a, b) => a + b, 0);
  const inner = W - PAD * 2;
  let x = PAD;
  return weights.map((wt) => { const w = (inner * wt) / total; const c = { x, w }; x += w; return c; });
}

export interface SvgOptions { sourceNumber?: (key: string) => number | undefined }

/** 図の代替テキスト（<img alt>）。表の内容は本文の HTML 表と同じであることを示す */
export function figureAlt(t: FigureTable): string {
  return `${t.caption}。${t.meta.edition}の表を図にしたもの。内容は本文の表と同じ。`;
}

export function figureSvg(t: FigureTable, opt: SvgOptions = {}): string {
  const cols = layoutColumns(t);
  const body = 15, small = 13, cellPadX = 10, cellPadY = 9;
  const lh = (size: number) => Math.round(size * 1.55);
  const parts: string[] = [];
  let y = PAD;

  const text = (x: number, yy: number, s: string, size: number, attrs = '') =>
    `<text x="${x.toFixed(1)}" y="${yy.toFixed(1)}" font-size="${size}"${attrs}>${escapeXml(s)}</text>`;

  // 見出し
  for (const l of wrap(t.title, W - PAD * 2, 26)) { y += lh(26); parts.push(text(PAD, y, l, 26, ` font-weight="${FW.semibold}"`)); }
  for (const l of wrap(t.caption, W - PAD * 2, 16)) { y += lh(16); parts.push(text(PAD, y, l, 16, ` fill="${C.sub}"`)); }
  y += 18;

  type Line = { s: string; size: number; weight?: string | undefined; fill?: string | undefined };
  const cellLines = (c: TableCell, w: number, isHeader: boolean): Line[] => {
    const out: Line[] = [];
    if (c.state && c.state !== 'none' && c.state !== 'same' && c.state !== 'unavailable') out.push({ s: `［${STATE_LABEL[c.state]}］`, size: small, weight: FW.medium, fill: C.accent });
    c.lines.forEach((line, i) => {
      let s = line;
      if (i === 0 && c.sourceKey && t.kind === 'criteria' && !isHeader) {
        const n = opt.sourceNumber?.(c.sourceKey);
        if (n) s = `[${n}] ${line}`;
      }
      const strong = (c.emphasis && (t.kind === 'comparison' || i === 0)) || (isHeader && i === 0);
      const size = strong || i === 0 ? body : small;
      for (const w2 of wrap(s, w - cellPadX * 2, size)) {
        out.push({ s: w2, size, weight: strong ? FW.medium : undefined, fill: c.state === 'unavailable' ? C.muted : i === 0 ? C.ink : C.sub });
      }
    });
    return out;
  };
  const rowHeight = (cells: ReturnType<typeof cellLines>[]) =>
    Math.max(...cells.map((ls) => ls.reduce((a, l) => a + lh(l.size), 0))) + cellPadY * 2;

  // 列見出し
  const headCells = [t.rowHeader, ...t.columns].map((h, i) => wrap(h, cols[i]!.w - cellPadX * 2, small).map((s) => ({ s, size: small, weight: FW.medium })));
  const hh = rowHeight(headCells);
  parts.push(`<rect x="${PAD}" y="${y}" width="${W - PAD * 2}" height="${hh}" fill="${C.head}"/>`);
  headCells.forEach((ls, i) => {
    let yy = y + cellPadY;
    for (const l of ls) { yy += lh(l.size); parts.push(text(cols[i]!.x + cellPadX, yy - 4, l.s, l.size, ` font-weight="${FW.medium}"`)); }
  });
  y += hh;
  parts.push(`<line x1="${PAD}" y1="${y}" x2="${W - PAD}" y2="${y}" stroke="${C.ink}" stroke-width="1.5"/>`);

  for (const g of t.groups) {
    // 群の見出し（役割）
    const gh = lh(small) + 10;
    parts.push(`<rect x="${PAD}" y="${y}" width="${W - PAD * 2}" height="${gh}" fill="${C.paper}"/>`);
    parts.push(text(PAD + cellPadX, y + gh - 9, g.label, small, ` font-weight="${FW.medium}" fill="${C.sub}"`));
    y += gh;
    parts.push(`<line x1="${PAD}" y1="${y}" x2="${W - PAD}" y2="${y}" stroke="${C.rule}"/>`);
    for (const r of g.rows) {
      const cells = [cellLines(r.header, cols[0]!.w, true), ...r.cells.map((c, i) => cellLines(c, cols[i + 1]!.w, false))];
      const h = rowHeight(cells);
      r.cells.forEach((c, i) => {
        if (c.state === 'changed' || c.state === 'added' || c.state === 'removed') {
          parts.push(`<rect x="${cols[i + 1]!.x.toFixed(1)}" y="${y}" width="${cols[i + 1]!.w.toFixed(1)}" height="${h}" fill="${C.changed}"/>`);
        }
      });
      cells.forEach((ls, i) => {
        let yy = y + cellPadY;
        for (const l of ls) {
          yy += lh(l.size);
          parts.push(text(cols[i]!.x + cellPadX, yy - 4, l.s, l.size, `${l.weight ? ` font-weight="${l.weight}"` : ''}${l.fill ? ` fill="${l.fill}"` : ''}`));
        }
      });
      y += h;
      parts.push(`<line x1="${PAD}" y1="${y}" x2="${W - PAD}" y2="${y}" stroke="${C.rule}"/>`);
    }
  }
  parts.push(`<line x1="${PAD}" y1="${y}" x2="${W - PAD}" y2="${y}" stroke="${C.ink}" stroke-width="1.5"/>`);
  y += 14;

  // 注（出典・基準年・適用対象・測定条件）と作成情報
  const footer = [...t.notes, ...(t.kind === 'criteria' && opt.sourceNumber ? t.sources.map((s) => `[${opt.sourceNumber!(s.key) ?? '-'}] ${s.label}`) : []), `${t.meta.credit}。図表の版：${t.meta.version}・更新：${t.meta.updated}`, t.meta.url];
  for (const n of footer) for (const l of wrap(n, W - PAD * 2, small)) { y += lh(small); parts.push(text(PAD, y, l, small, ` fill="${C.sub}"`)); }
  y += PAD;

  const H = Math.ceil(y);
  const desc = [t.caption, ...t.notes].join(' ');
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="fig-title fig-desc" lang="ja">`,
    `<title id="fig-title">${escapeXml(t.title)}</title>`,
    `<desc id="fig-desc">${escapeXml(desc)}</desc>`,
    `<rect width="${W}" height="${H}" fill="${C.paper}"/>`,
    `<g font-family='${FONT}' fill="${C.ink}">`,
    ...parts,
    '</g>',
    '</svg>',
    '',
  ].join('\n');
}
