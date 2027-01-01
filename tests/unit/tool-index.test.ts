import { describe, expect, it } from 'vitest';
import { TOOL_INDEX, toolIndex } from '../../src/lib/tool-index';
import { MEASURE_IDS } from '../../src/lib/measure-tools';
import { TOOL_DEFS } from '../../pipeline/tools/publication';

describe('計算ツールの索引', () => {
  const rows = TOOL_INDEX.flatMap((g) => g.rows);
  it('すべてのツールを一度ずつ載せる（ツールを足したら索引にも足す）', () => {
    expect(rows.map((r) => r.id).sort()).toEqual([...TOOL_DEFS.map((t) => t.id), ...MEASURE_IDS].sort());
  });
  it('腎機能の2つは単位と必要な体重で、GNRI は式の版で見分けられる', () => {
    const row = (id: string) => rows.find((r) => r.id === id)!;
    expect([row('egfr-cr').gives, row('ccr-cockcroft-gault').gives]).toEqual(['mL/分/1.73 m²', 'mL/分']);
    expect(row('egfr-cr').from).not.toContain('体重'); expect(row('ccr-cockcroft-gault').from).toContain('実体重');
    expect(row('gnri-lorentz').use).toContain('Lorentz');
    expect(TOOL_INDEX.find((g) => g.id === 'kidney')!.note).toContain('別の指標');
    expect(TOOL_INDEX.find((g) => g.id === 'nutrition')!.note).toContain('BMI 22');
  });
  it('確認用のビルドでなければ、公開していないツールの行を出さない', () => {
    const shown = toolIndex().flatMap((g) => g.rows.map((r) => r.id));
    for (const id of MEASURE_IDS) expect(shown).not.toContain(id);
  });
});
