import { describe, expect, it } from 'vitest';
import { loadEditorialPublication } from '../../pipeline/editorial-publication.ts';
import { loadEditorialRevisions } from '../../pipeline/editorial-revision.ts';
import { TOOL_DEFS, approvalFor, loadToolRelease, ruleForTool } from '../../pipeline/tools/publication.ts';

const publication = loadEditorialPublication();
const revisions = loadEditorialRevisions(publication.pages, publication.sources, { previewDir: null });
const pages = publication.pages.map((p) => { const revision = revisions.get(p.article.slug); return revision ? { ...p, revision } : p; });

describe('計算ツールの入口（トップ・/tools/）', () => {
  it('公開中の計算ツールは2件で、どれも公開中の基準ページと、いまの決まりへの公開の指示がある', () => {
    const release = loadToolRelease();
    const live = TOOL_DEFS.filter((def) => {
      const reference = pages.find((p) => p.path === def.referencePath);
      const rule = ruleForTool(def, reference);
      return rule !== null && approvalFor(release, rule) !== undefined;
    });
    expect(live).toHaveLength(2);
    expect(new Set(live.map((t) => t.path)).size).toBe(2);
    for (const t of live) {
      expect(t.path).toMatch(/^\/tools\/[a-z0-9-]+\/$/);
      expect(t.name).not.toBe('');
      expect(t.summary).not.toBe('');
    }
  });
});
