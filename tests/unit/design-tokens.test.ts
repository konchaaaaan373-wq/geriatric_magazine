/**
 * 仕様文書（docs/design-system.md の「トークン」節）に書いたデザイントークンが、実装（src/styles/global.css）にあるか。
 * 文書と CSS の食い違いを防ぐ（Project MASTER §22.3：direction.md・design-system.md・global.css を役割別に同期する）。
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/styles/global.css', 'utf8');
const defined = new Set([...css.matchAll(/(--[a-z][a-z0-9-]*)\s*:/g)].map((m) => m[1]!));

function section(doc: string, heading: string): string {
  const s = readFileSync(doc, 'utf8');
  const start = s.indexOf(`\n## ${heading}`);
  if (start < 0) throw new Error(`${doc} に「${heading}」の節がない`);
  const end = s.indexOf('\n## ', start + 1);
  return s.slice(start, end < 0 ? undefined : end);
}

/** `--name` の形で書かれたトークン名。`--m-*` のような総称、`-2` のような省略形は除く */
function tokens(text: string): string[] {
  return [...new Set([...text.matchAll(/`(--[a-z][a-z0-9-]*[a-z0-9])`/g)].map((m) => m[1]!))];
}

describe('design tokens in docs exist in global.css', () => {
  it('docs/design-system.md「トークン」', () => {
    const names = tokens(section('docs/design-system.md', 'トークン'));
    expect(names.length).toBeGreaterThan(20);
    expect(names.filter((n) => !defined.has(n))).toEqual([]);
  });
  it('docs/design/direction.md「配色」', () => {
    const names = tokens(section('docs/design/direction.md', '2. 配色'));
    expect(names.filter((n) => !defined.has(n))).toEqual([]);
  });
  it('docs/design/direction.md「書体と組版」（文字の太さのトークン）', () => {
    const names = tokens(section('docs/design/direction.md', '3. 書体と組版'));
    expect(names).toEqual(expect.arrayContaining(['--fw-regular', '--fw-medium', '--fw-semibold', '--fw-bold']));
    expect(names.filter((n) => !defined.has(n))).toEqual([]);
  });
});

/** 文字の太さは4段のトークンだけで指定する（direction.md §3「文字の太さ」、2026-12-12）。
 *  ページや部品が増えても、数値や bold を直接書いて太字が広がらないようにする。トークンの定義（global.css の --fw-*）だけは数値 */
describe('font weights use the --fw-* tokens', () => {
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => e.isDirectory() ? files(join(dir, e.name)) : /\.(astro|css|ts)$/.test(e.name) ? [join(dir, e.name)] : []);
  it('src/ に font-weight の数値・bold を直接書かない', () => {
    const literal = /font-weight\s*:(?!\s*var\(--fw-)\s*[^;}"'`]+/g;
    const found = files('src').flatMap((f) => [...readFileSync(f, 'utf8').matchAll(literal)].map((m) => `${f}: ${m[0]}`));
    expect(found).toEqual([]);
  });
  it('トークンは 400・500・600・700 の4段', () => {
    const value = (n: string) => css.match(new RegExp(`${n}\\s*:\\s*(\\d+)`))?.[1];
    expect(['--fw-regular', '--fw-medium', '--fw-semibold', '--fw-bold'].map(value)).toEqual(['400', '500', '600', '700']);
  });
});
