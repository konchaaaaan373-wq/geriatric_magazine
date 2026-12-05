import { describe, expect, it } from 'vitest';
import { referenceInputKinds } from '../../pipeline/import/reference.ts';
import type { CheckScope } from '../../pipeline/reference/types.ts';

const bundle = (...scopes: CheckScope[]) => ({ sources: scopes.map((scope) => ({ scope })) }) as Parameters<typeof referenceInputKinds>[0];

// AI 実行の記録（ai_runs.input_source_kinds）は、受け渡しが実際に読んだ範囲と一致させる（固定値にしない）
describe('referenceInputKinds', () => {
  it('records full text when a bundle used selected full text or an official document', () => {
    expect(referenceInputKinds(bundle('abstract', 'selected_full_text'))).toEqual(['metadata', 'abstract', 'fulltext']);
    expect(referenceInputKinds(bundle('official_document'))).toEqual(['metadata', 'fulltext']);
  });
  it('does not claim an abstract was read when only bibliographic data was checked', () => {
    // 以前の固定値 ['metadata','abstract'] はこの場合に誤り
    expect(referenceInputKinds(bundle('metadata_only'))).toEqual(['metadata']);
  });
  it('treats an official summary as summary-level input, not full text', () => {
    expect(referenceInputKinds(bundle('official_summary', 'abstract'))).toEqual(['metadata', 'abstract']);
  });
});
