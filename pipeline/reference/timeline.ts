/**
 * 診断基準の版の年表（ADR-0013）。目録（catalog.ts）の書誌情報（基準名・年・前後の版）だけから作る。医学的な内容は含まない。
 * HTML（src/components/EditionTimeline.astro）と SVG（/figures/{cluster}-editions.svg）は同じモデルから描く。
 */
import type { ReferenceCluster } from './catalog.ts';
import { escapeXml, FW, textWidth, wrap } from './svg.ts';

/** 系列名：「AWGS 2014」「EWGSOP（2010）」のように末尾が年だけのときは年を除く。それ以外は版の表記のまま */
function familyLabel(label: string): string {
  const m = label.match(/^(.+?)\s+\d{4}$/) ?? label.match(/^(.+?)（\d{4}）$/);
  return m ? m[1]!.trim() : label;
}

export interface TimelineEdition { key: string; label: string; year: number; latest: boolean; href: string | null; note?: string }
export interface TimelineFamily { family: string; label: string; issuer: string; editions: TimelineEdition[] }
export interface EditionTimeline { cluster: string; title: string; families: TimelineFamily[]; minYear: number; maxYear: number }

/** href：その版の基準ページがこのチャネルで表示できるときだけ（public は承認済みだけ） */
export function editionTimeline(cluster: ReferenceCluster, hrefFor: (setKey: string) => string | null): EditionTimeline | null {
  if (cluster.criteria_sets.length === 0) return null;
  const families = new Map<string, TimelineFamily>();
  for (const s of [...cluster.criteria_sets].sort((a, b) => a.year - b.year || a.key.localeCompare(b.key))) {
    let f = families.get(s.family);
    if (!f) { f = { family: s.family, label: familyLabel(s.label), issuer: s.issuer, editions: [] }; families.set(s.family, f); }
    f.editions.push({ key: s.key, label: s.label, year: s.year, latest: false, href: hrefFor(s.key), ...(s.note ? { note: s.note } : {}) });
  }
  // 「最新」は版が2つ以上ある系列だけ（1版だけの系列に付けると、改訂があったかのように読める）
  for (const f of families.values()) if (f.editions.length > 1) f.editions.at(-1)!.latest = true;
  const years = cluster.criteria_sets.map((s) => s.year);
  return { cluster: cluster.id, title: `${cluster.name}の基準の版の年表`, families: [...families.values()], minYear: Math.min(...years), maxYear: Math.max(...years) };
}

const FONT = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP","Noto Sans CJK JP","Yu Gothic",Meiryo,sans-serif';

/** 年表の SVG。系列ごとに1段、版を年の位置に置き、前後の版を線で結ぶ。最新版は塗りつぶし＋「最新」の文字（色だけに頼らない） */
export function timelineSvg(t: EditionTimeline, url: string): string {
  const W = 1200, PAD = 40, LABEL_W = 230, ROW_H = 96, TOP = 120;
  const span = Math.max(1, t.maxYear - t.minYear);
  const x0 = PAD + LABEL_W + 30, x1 = W - PAD - 60;
  const x = (year: number) => x0 + ((year - t.minYear) / span) * (x1 - x0);
  const parts: string[] = [];
  const text = (xx: number, yy: number, s: string, size: number, attrs = '') => `<text x="${xx.toFixed(1)}" y="${yy.toFixed(1)}" font-size="${size}"${attrs}>${escapeXml(s)}</text>`;
  // 版の名前は印の中央に置き、図の端からはみ出す場合は端に寄せる
  const centered = (cx: number, yy: number, s: string, size: number, attrs = '') => {
    const w = textWidth(s, size);
    const left = Math.min(Math.max(cx - w / 2, x0 - 20), W - PAD - w);
    return text(left, yy, s, size, attrs);
  };
  parts.push(text(PAD, PAD + 26, t.title, 26, ` font-weight="${FW.semibold}"`));
  parts.push(text(PAD, PAD + 52, '基準名と年は各原典の書誌情報による。年は基準の名称上の年（原著の刊行年と異なる場合がある）。', 14, ' fill="#4d4d4d"'));
  // 年の目盛り
  const axisY = TOP + t.families.length * ROW_H + 10;
  const step = span > 20 ? 5 : span > 8 ? 2 : 1;
  for (let y = Math.ceil(t.minYear / step) * step; y <= t.maxYear; y += step) {
    parts.push(`<line x1="${x(y).toFixed(1)}" y1="${TOP - 10}" x2="${x(y).toFixed(1)}" y2="${axisY}" stroke="#e3e0d8"/>`);
    parts.push(text(x(y) - 16, axisY + 22, String(y), 13, ' fill="#4d4d4d"'));
  }
  // 版の注記（年の意味が違うなど）は※番号で脚注にする
  const notes: string[] = [];
  const mark = (e: TimelineEdition) => {
    if (!e.note) return '';
    notes.push(`※${notes.length + 1} ${e.label}：${e.note}`);
    return `※${notes.length}`;
  };
  t.families.forEach((f, i) => {
    const cy = TOP + i * ROW_H + ROW_H / 2;
    const nameLines = wrap(f.label, LABEL_W, 16).slice(0, 2);
    nameLines.forEach((l, n) => parts.push(text(PAD, cy - 10 + n * 20 - (nameLines.length - 1) * 10, l, 16, ` font-weight="${FW.medium}"`)));
    parts.push(text(PAD, cy + 16 + (nameLines.length - 1) * 10, wrap(f.issuer, LABEL_W, 12)[0]!, 12, ' fill="#4d4d4d"'));
    if (f.editions.length > 1) parts.push(`<line x1="${x(f.editions[0]!.year).toFixed(1)}" y1="${cy}" x2="${x(f.editions.at(-1)!.year).toFixed(1)}" y2="${cy}" stroke="#1b1b1b" stroke-width="2"/>`);
    for (const e of f.editions) {
      parts.push(`<circle cx="${x(e.year).toFixed(1)}" cy="${cy}" r="9" fill="${e.latest ? '#1f4d43' : '#ffffff'}" stroke="#1f4d43" stroke-width="3"/>`);
      parts.push(centered(x(e.year), cy - 18, e.label, 14, ` font-weight="${FW.medium}"`));
      parts.push(centered(x(e.year), cy + 30, `${e.year}年${mark(e)}${e.latest ? '・最新' : ''}`, 12, ' fill="#4d4d4d"'));
    }
  });
  let ny = axisY + 50;
  for (const n of notes) for (const l of wrap(n, W - PAD * 2, 12)) { parts.push(text(PAD, ny, l, 12, ' fill="#4d4d4d"')); ny += 18; }
  const H = ny + 50;
  parts.push(text(PAD, H - 34, '老年医学マガジン編集部が目録の書誌情報から作成。各版の基準の内容は、それぞれの基準ページと原典で確かめる。', 12, ' fill="#4d4d4d"'));
  parts.push(text(PAD, H - 16, url, 12, ' fill="#4d4d4d"'));
  const desc = t.families.map((f) => `${f.label}：${f.editions.map((e) => `${e.label}（${e.year}年${e.latest ? '、最新' : ''}${e.note ? `、${e.note}` : ''}）`).join('→')}`).join('。');
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="tl-title tl-desc" lang="ja">`,
    `<title id="tl-title">${escapeXml(t.title)}</title>`,
    `<desc id="tl-desc">${escapeXml(desc)}</desc>`,
    `<rect width="${W}" height="${H}" fill="#ffffff"/>`,
    `<g font-family='${FONT}' fill="#1b1b1b">`, ...parts, '</g>', '</svg>', '',
  ].join('\n');
}
