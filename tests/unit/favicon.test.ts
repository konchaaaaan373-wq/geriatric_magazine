/**
 * 誌名の印とファビコンの一致（docs/design/direction.md §1）。
 * - ヘッダーの Mark.astro と public/favicon.svg は同じ4本のパスを保つ
 * - favicon.svg は背景を置かない（透明）。ダークの配色の切替を持つ
 * - favicon.ico がないと配信先の既定のアイコン（Netlify のロゴ）が返るため、ファイルと大きさを確かめる
 * - タブとホーム画面のアイコンは同じ版（ICON_VERSION）で参照する
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const paths = (s: string) => [...s.matchAll(/\sd="([^"]+)"/g)].map((m) => m[1]);

describe('ファビコン', () => {
  const svg = readFileSync('public/favicon.svg', 'utf8');

  it('Mark.astro と同じ4本のパス', () => {
    const mark = paths(readFileSync('src/components/Mark.astro', 'utf8'));
    expect(mark).toHaveLength(4);
    expect(paths(svg)).toEqual(mark);
  });

  it('背景を置かず、ダークの配色を持つ', () => {
    expect(svg).not.toMatch(/<rect\b/);
    expect(svg).not.toMatch(/\bfill:\s*#/);
    expect(svg).toContain('@media(prefers-color-scheme:dark)');
  });

  it('favicon.ico は 16・32・48px の3枚', () => {
    const ico = readFileSync('public/favicon.ico');
    // ICONDIR：予約0・種類1（アイコン）・枚数。各項目の先頭1バイトが幅（16バイトずつ）
    expect([ico.readUInt16LE(0), ico.readUInt16LE(2)]).toEqual([0, 1]);
    const n = ico.readUInt16LE(4);
    const widths = Array.from({ length: n }, (_, i) => ico[6 + i * 16]);
    expect(widths).toEqual([16, 32, 48]);
  });

  it('apple-touch-icon.png は 180px の PNG', () => {
    const png = readFileSync('public/apple-touch-icon.png');
    expect(png.subarray(1, 4).toString('latin1')).toBe('PNG');
    // IHDR の幅・高さ（8バイトの署名＋長さ4＋種類4の後）
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([180, 180]);
  });

  it('タブとホーム画面のアイコンを同じ版で参照する', () => {
    const base = readFileSync('src/layouts/Base.astro', 'utf8');
    expect(base).toMatch(/const ICON_VERSION = '\d{8}';/);
    expect(base).toContain('href={`/favicon.svg?v=${ICON_VERSION}`}');
    expect(base).toContain('href={`/apple-touch-icon.png?v=${ICON_VERSION}`}');
  });
});
