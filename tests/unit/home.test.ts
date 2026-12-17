import { describe, expect, it } from 'vitest';
import { CRITERIA_SHORTCUTS, criteriaShortcuts, pickHomeArticles, type HomeArticle } from '../../src/lib/home';
import { loadEditorialPublication } from '../../pipeline/editorial-publication';

const page = (slug: string, theme: string, kind: string, approvedOn = '2026-12-13', reference_id: string | null = null): HomeArticle & { slug: string } =>
  ({ slug, path: `/articles/${slug}/`, approvedOn, article: { title: slug, theme, kind, reference_id } });

describe('トップの「主な基準・評価法」', () => {
  it('公開されているページだけを、目録の順で出す', () => {
    const published = new Set(['/reference/frailty/j-chs-2020/', '/reference/sarcopenia/awgs-2025/']);
    expect(criteriaShortcuts((p) => published.has(p)).map((s) => s.name)).toEqual(['AWGS 2025', 'J-CHS 2020']);
    expect(criteriaShortcuts(() => false)).toEqual([]);
  });

  it('目録の行き先は、いまの公開版の解説にあるページ（版の表記の名前と行き先が食い違わない）', () => {
    const paths = new Set(loadEditorialPublication().pages.map((p) => p.path));
    for (const s of CRITERIA_SHORTCUTS) expect(paths.has(s.path), s.path).toBe(true);
    expect(new Set(CRITERIA_SHORTCUTS.map((s) => s.path)).size).toBe(CRITERIA_SHORTCUTS.length);
  });
});

describe('トップの「解説」', () => {
  it('基本概念・基準のページを除き、領域が重ならないように選ぶ（各領域は総論を優先、なければ掲載の順の先頭）', () => {
    const pages = [
      page('ref', 'frailty', '総論', '2026-12-13', 'frailty'),
      page('f-practice', 'frailty', '実務'),
      page('f-overview', 'frailty', '総論'),
      page('s-measure', 'sarcopenia', '測定'),
      page('s-overview', 'sarcopenia', '総論'),
      page('cga-practice', 'function', '実務'),
    ];
    expect(pickHomeArticles(pages, 3).map((p) => p.slug)).toEqual(['f-overview', 's-overview', 'cga-practice']);
  });

  it('領域が足りないときは、残りを公開日の新しい順・掲載の順で足す', () => {
    const pages = [page('a1', 'a', '実務'), page('a2', 'a', '測定'), page('b1', 'b', '実務')];
    expect(pickHomeArticles(pages, 5).map((p) => p.slug)).toEqual(['a1', 'b1', 'a2']);
  });

  it('新しく公開された解説が先に来る（古い日の総論より、その領域の新しい日の解説を優先）', () => {
    const pages = [page('old-overview', 'a', '総論', '2026-12-13'), page('new-practice', 'a', '実務', '2026-12-20'), page('b1', 'b', '実務', '2026-12-13')];
    expect(pickHomeArticles(pages, 2).map((p) => p.slug)).toEqual(['new-practice', 'b1']);
  });

  it('公開版の解説から5本、すべて別の領域', () => {
    const picked = pickHomeArticles(loadEditorialPublication().pages, 5);
    expect(picked).toHaveLength(5);
    expect(new Set(picked.map((p) => p.article.theme)).size).toBe(5);
    expect(picked.every((p) => p.article.reference_id === null)).toBe(true);
  });
});
