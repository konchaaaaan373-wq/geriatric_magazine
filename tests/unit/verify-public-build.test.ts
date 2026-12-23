import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { verifyPublicBuild } from '../../scripts/verify-public-build.ts';
import { sha256 } from '../../pipeline/hash.ts';
import type { Snapshot } from '../../pipeline/snapshot-types.ts';

// content_hash は空の本文のハッシュ（verifyPublicSnapshot が手編集を検出するため、正しい値にしておく）
const snap = { meta: { schema_version: 1, channel: 'public', generated_at: '', content_hash: sha256({ evidence: [], topics: [], articles: [], concepts: [], concept_sources: [], perspectives: [], internal: null }), counts: { evidence: 0, topics: 0, articles: 0 } }, evidence: [], topics: [], articles: [], concepts: [], concept_sources: [], perspectives: [], internal: null } as Snapshot;
const page = (body: string) => `<html><head><meta name="robots" content="noindex, nofollow"></head><body>${body}</body></html>`;

function dist(files: Record<string, string>) {
  const d = mkdtempSync(join(tmpdir(), 'gm-dist-'));
  for (const [p, c] of Object.entries({ 'robots.txt': 'User-agent: *\nDisallow: /\n', ...files })) {
    mkdirSync(join(d, p, '..'), { recursive: true });
    writeFileSync(join(d, p), c);
  }
  return d;
}
const rules = (d: string) => verifyPublicBuild(d, snap, false).map((v) => v.rule);

describe('verifyPublicBuild', () => {
  it('passes a clean build', () => {
    expect(rules(dist({ 'index.html': page('ok'), 'evidence/index.json': '[]' }))).toEqual([]);
  });
  it('requires an open robots.txt and no site-wide noindex once indexing is allowed (2026-12-11)', () => {
    const open = (files: Record<string, string>) => verifyPublicBuild(dist({ 'robots.txt': 'User-agent: *\nAllow: /\nDisallow: /internal/\n\nUser-agent: Google-Extended\nAllow: /\nDisallow: /internal/\n', ...files }), snap, true).map((v) => v.rule);
    const indexable = '<html><head></head><body>ok</body></html>';
    const searchPage = '<html><head><meta name="robots" content="noindex, follow"></head><body>検索</body></html>';
    expect(open({ 'index.html': indexable, 'search/index.html': searchPage })).toEqual([]);
    expect(open({ 'index.html': page('ok') })).toContain('stray-noindex');
    expect(open({ 'index.html': indexable, 'robots.txt': 'User-agent: *\nAllow: /\nDisallow: /internal/\n' })).toContain('robots-google-extended');
    expect(open({ 'index.html': indexable, 'robots.txt': 'User-agent: *\nAllow: /\nDisallow: /internal/\n\nUser-agent: Google-Extended\nAllow: /\n' })).toContain('robots-google-extended');
    expect(verifyPublicBuild(dist({ 'index.html': indexable }), snap, true).map((v) => v.rule)).toContain('robots-closed');
  });
  it('catches each leak class', () => {
    const d = dist({
      'index.html': page('<div class="preview-bar"></div><a href="/internal/">x</a><span class="status status--draft">下書き</span> GME-000009'),
      'internal/index.html': page(''),
      'learn/draft/index.html': page(''),
      'evidence/index.json': JSON.stringify([{ id: 'GME-000009', r: false }]),
      'other.html': '<html>no meta postgres://u:p@h/db</html>',
      'sitemap.xml': '<urlset><url><loc>https://x/evidence/GME-000009/</loc></url></urlset>',
    });
    const r = rules(d);
    for (const k of ['internal-pages', 'preview-banner', 'internal-link', 'draft-badge', 'unapproved-evidence-ref', 'unapproved-article-page', 'search-index-unapproved', 'missing-noindex', 'secret-like', 'sitemap-unapproved']) expect(r).toContain(k);
  });
  it('rejects unapproved pages listed in the RSS feed, and accepts an empty feed', () => {
    const feed = (links: string[]) => `<rss><channel><link>https://x/</link>${links.map((l) => `<item><link>https://x${l}</link></item>`).join('')}</channel></rss>`;
    const r = rules(dist({ 'index.html': page('ok'), 'feed.xml': feed(['/evidence/GME-000009/', '/learn/draft/', '/reference/sarcopenia/awgs-2025/', '/issues/2026-12/']) }));
    expect(r.filter((k) => k === 'feed-unapproved')).toHaveLength(4);
    expect(rules(dist({ 'index.html': page('ok'), 'feed.xml': feed([]) }))).toEqual([]);
  });
  it('rejects unapproved concept pages, links and sitemap entries (ADR-0012)', () => {
    const r = rules(dist({
      'concepts/index.html': page('<a href="/concepts/frailty/">フレイル</a>'),
      'concepts/frailty/index.html': page('draft'),
      'sitemap.xml': '<urlset><url><loc>https://x/concepts/frailty/</loc></url></urlset>',
    }));
    for (const k of ['unapproved-concept-page', 'unapproved-concept-link', 'sitemap-unapproved']) expect(r).toContain(k);
    expect(rules(dist({ 'concepts/index.html': page('<a href="/concepts/">一覧</a>') }))).toEqual([]);
  });
  it('rejects unapproved reference pages, figures, perspectives and their links (ADR-0013)', () => {
    const r = rules(dist({
      'reference/index.html': page('<a href="/reference/sarcopenia/awgs-2025/">AWGS 2025</a><a href="/reference/">一覧</a>'),
      'reference/sarcopenia/awgs-2025/index.html': page('<img src="/figures/sarcopenia-awgs-2025-criteria.svg" alt="">'),
      'figures/sarcopenia-awgs-2025-criteria.svg': '<svg></svg>',
      'perspectives/index.html': page('<a href="/perspectives/awgs-2025-critical-review/">論説</a>'),
      'perspectives/awgs-2025-critical-review/index.html': page('<p>この論説は人の監修を受けていない下書きです。</p>'),
      'sitemap.xml': '<urlset><url><loc>https://x/reference/sarcopenia/awgs-2025/</loc></url><url><loc>https://x/perspectives/awgs-2025-critical-review/</loc></url></urlset>',
    }));
    for (const k of ['unapproved-reference-page', 'unapproved-reference-link', 'unapproved-figure', 'unapproved-figure-link', 'unapproved-perspective-page', 'unapproved-perspective-link', 'unreviewed-warning', 'sitemap-unapproved']) expect(r).toContain(k);
    // 版の年表は、承認済みのページを持つクラスタだけ
    expect(rules(dist({ 'figures/sarcopenia-editions.svg': '<svg></svg>' }))).toContain('unapproved-figure');
    expect(rules(dist({ 'reference/index.html': page('<a href="/reference/">一覧</a>'), 'perspectives/index.html': page('<a href="/perspectives/">論説</a>') }))).toEqual([]);
  });
  it('flags inline executable scripts but allows external and JSON data scripts', () => {
    expect(rules(dist({ 'a.html': page('<script>alert(1)</script>') }))).toContain('inline-script');
    expect(rules(dist({ 'a.html': page('<script type="module" src="/x.js"></script><script type="application/json" id="c">{}</script>') }))).toEqual([]);
  });
  it('detects the AI draft badge even with Astro scoped attributes', () => {
    expect(rules(dist({ 'a.html': page('<span class="status" data-astro-cid-x>AIによる下書き</span>') }))).toContain('ai-draft-badge');
    expect(rules(dist({ 'a.html': page('<span class="status" data-astro-cid-x>AIの下書きを人が確認・承認</span>') }))).toEqual([]);
  });
  it('requires robots to disallow before launch approval', () => {
    expect(rules(dist({ 'robots.txt': 'User-agent: *\nAllow: /\n' }))).toContain('robots-open');
    expect(rules(dist({ 'robots.txt': 'User-agent: *\nDisallow: /\n\nUser-agent: Google-Extended\nAllow: /\nDisallow: /internal/\n' }))).toContain('robots-open');
  });
  it('accepts a study published with an approved bibliographic card only, and rejects a card flag without approval (ADR-0015)', () => {
    const ev = (card: boolean) => ({ evidence_id: 'GME-000007', fields: {}, outcomes: [], summary: null, retracted: false, notice_open: false,
      card: card ? { version_no: 1, human_approved: true, editorial_status: 'published' } : null }) as unknown as Snapshot['evidence'][number];
    const withEvidence = (e: Snapshot['evidence'][number]) => {
      const body = { evidence: [e], topics: [], articles: [], concepts: [], concept_sources: [], perspectives: [], internal: null };
      return { ...snap, ...body, meta: { ...snap.meta, content_hash: sha256(body) } } as Snapshot;
    };
    const files = { 'index.html': page('<a href="/evidence/GME-000007/">x</a>'), 'evidence/GME-000007/index.html': page('<span class="status status--ok">書誌は人が原典と照合済み・要約は準備中</span>'), 'evidence/index.json': JSON.stringify([{ id: 'GME-000007', r: false, c: true }]) };
    expect(verifyPublicBuild(dist(files), withEvidence(ev(true)), false)).toEqual([]);
    const bad = verifyPublicBuild(dist(files), withEvidence(ev(false)), false).map((v) => v.rule);
    for (const k of ['snapshot-unapproved-evidence', 'search-index-unapproved', 'search-index-unreviewed-flag']) expect(bad).toContain(k);
  });
  it('checks the cross-search index: links to approved pages only, and no editorial state (search/index.json)', () => {
    const body = { evidence: [], topics: [{ topic_id: 'cga', name_ja: 'CGA', name_en: null, sort_order: 0, page: null, evidence_ids: [], article_ids: [] }], articles: [], concepts: [], concept_sources: [], perspectives: [], internal: null };
    const withTopic = { ...snap, ...body, meta: { ...snap.meta, content_hash: sha256(body) } } as Snapshot;
    const item = (k: string, h: string, extra: object = {}) => ({ k, t: '題', m: '', h, x: '', ...extra });
    const run = (items: unknown[]) => verifyPublicBuild(dist({ 'search/index.json': JSON.stringify(items) }), withTopic, false);
    expect(run([item('topic', '/topics/cga/')])).toEqual([]);
    const v = run([
      item('topic', '/topics/falls/'), // スナップショットにないテーマ
      item('learn', '/learn/draft/'), // 未承認の記事
      item('reference', '/reference/'), // 目次そのものは検索の結果にしない
      item('reference', '/reference/sarcopenia/awgs-2025/'), // 未承認の基準ページ
      item('evidence', '/evidence/'), // 研究はこの索引に入れない（研究の索引は /evidence/index.json）
      item('topic', '/topics/cga/', { st: { label: '下書き（未監修）', tone: 'draft' } }), // 編集状態は試作版だけ
    ]);
    expect(v.filter((x) => x.rule === 'search-index-unapproved').map((x) => x.detail)).toEqual(['topic /topics/falls/', 'learn /learn/draft/', 'reference /reference/', 'reference /reference/sarcopenia/awgs-2025/', 'evidence /evidence/']);
    expect(v.filter((x) => x.rule === 'search-index-state').map((x) => x.detail)).toEqual(['/topics/cga/']);
  });
  it('rejects leaked or misclassified readership in cross-search without weakening editorial release checks', async () => {
    const { EDITORIAL_LABEL, loadEditorialPublication } = await import('../../pipeline/editorial-publication.ts');
    const published = loadEditorialPublication().pages.find((p) => p.path.startsWith('/articles/'))!;
    const item = (k: string, h: string, extra: object = {}) => ({ k, t: '題', m: EDITORIAL_LABEL, h, x: '', ...extra });
    const run = (items: unknown[]) => verifyPublicBuild(
      dist({ 'search/index.json': JSON.stringify(items) }), snap, false, undefined, undefined, [published],
    ).filter((v) => v.file === 'search/index.json').map((v) => v.rule);
    expect(run([item('professional', published.path)])).toEqual([]);
    expect(run([item('learn', published.path)])).toEqual(['search-index-unapproved', 'editorial-release-index-missing']);
    expect(run([item('professional', '/articles/not-approved/'), item('professional', '/learn/not-approved/')])).toEqual(
      ['search-index-unapproved', 'search-index-unapproved', 'editorial-release-index-missing'],
    );
    expect(run([item('professional', published.path, { m: '医学監修済み' })])).toEqual(['editorial-release-index-status']);
    expect(run([item('professional', published.path, { st: { label: '下書き' } })])).toEqual(['search-index-state']);
    expect(run([item('professional', published.path), item('professional', published.path)])).toEqual(['editorial-release-index-duplicate']);
  });
  it('accepts first editions in the RSS feed only with their review state', async () => {
    const { EDITORIAL_LABEL, loadEditorialPublication } = await import('../../pipeline/editorial-publication.ts');
    const published = loadEditorialPublication().pages.find((p) => p.path.startsWith('/articles/'))!;
    const run = (path: string, description: string) => verifyPublicBuild(
      dist({ 'feed.xml': `<rss><channel><item><link>https://x${path}</link><description>${description}</description></item></channel></rss>` }), snap, false, undefined, undefined, [published],
    ).filter((v) => v.file === 'feed.xml').map((v) => v.rule);
    expect(run(published.path, EDITORIAL_LABEL)).toEqual([]);
    expect(run(published.path, '解説')).toEqual(['editorial-release-feed-status']);
    expect(run('/articles/not-approved/', EDITORIAL_LABEL)).toEqual(['feed-unapproved']);
  });
  it('accepts only an approved snapshot article with the matching audience and exact URL', () => {
    const article = (slug: string, audience: 'public' | 'professional', human_approved = true): Snapshot['articles'][number] => ({
      asset_id: slug, asset_kind: 'article', slug, audience, topic_id: null, title: '模式', dek: null, sections: [], extra: {},
      evidence_ids: [], editorial_status: human_approved ? 'published' : 'draft', human_approved, version_no: 1,
      created_by_kind: 'human', updated_at: '2026-01-01T00:00:00Z', hold_reason: null,
    });
    const body = { evidence: [], topics: [], articles: [article('general', 'public'), article('clinical', 'professional'), article('draft', 'professional', false)], concepts: [], concept_sources: [], perspectives: [], internal: null };
    const withArticles = { ...snap, ...body, meta: { ...snap.meta, content_hash: sha256(body) } } as Snapshot;
    const item = (k: string, h: string) => ({ k, h, t: '模式', m: '', x: '' });
    const searchViolations = (items: unknown[]) => verifyPublicBuild(
      dist({ 'search/index.json': JSON.stringify(items) }), withArticles, false,
    ).filter((v) => v.file === 'search/index.json').map((v) => v.detail);
    expect(searchViolations([item('learn', '/learn/general/'), item('professional', '/learn/clinical/')])).toEqual([]);
    expect(searchViolations([item('professional', '/learn/general/'), item('learn', '/learn/clinical/'), item('professional', '/learn/draft/'), item('learn', 'general')])).toEqual([
      'professional /learn/general/', 'learn /learn/clinical/', 'professional /learn/draft/', 'learn general',
    ]);
  });
  it('rejects a preview snapshot', () => {
    expect(verifyPublicBuild(dist({}), { ...snap, meta: { ...snap.meta, channel: 'preview' } }, false).map((v) => v.rule)).toContain('channel');
  });
});

// 計算ツール（ADR-0020）：公開の指示（いまの決まりの指紋と一致）がないツールのページ・リンクは、公開ビルドに出さない
describe('verifyPublicBuild: 計算ツール', async () => {
  const { loadEditorialPublication } = await import('../../pipeline/editorial-publication.ts');
  const { JCHS_TOOL, TOOL_LABEL, ruleFromFlow } = await import('../../pipeline/tools/publication.ts');
  const editorial = loadEditorialPublication().pages.filter((p) => p.path === JCHS_TOOL.referencePath);
  const rule = ruleFromFlow(JCHS_TOOL.id, JCHS_TOOL.logic, editorial[0]!.article);
  const toolRules = (files: Record<string, string>, release: { id: string; rule_sha256: string; approved_on: string }[]) =>
    verifyPublicBuild(dist(files), snap, false, undefined, undefined, editorial, release).filter((v) => v.rule.includes('tool')).map((v) => `${v.file} ${v.rule}`);
  const toolHtml = (sha: string, extra = '') => page(`<article data-tool="j-chs-2020" data-tool-rule="${sha}">${TOOL_LABEL}<section id="sources"></section>${extra}</article>`);
  const approved = [{ id: rule.id, rule_sha256: rule.sha256, approved_on: '2026-12-17' }];

  it('指示がなければ、ツールのページ・一覧・リンクはすべて違反', () => {
    expect(toolRules({ 'tools/index.html': page(''), 'tools/j-chs-2020/index.html': toolHtml(rule.sha256), 'index.html': page('<a href="/tools/j-chs-2020/">x</a>') }, []).sort()).toEqual([
      'index.html unapproved-tool-link', 'tools/index.html unapproved-tool-page', 'tools/j-chs-2020/index.html unapproved-tool-page',
    ]);
    // 指紋の違う古い指示も、指示なしと同じ
    expect(toolRules({ 'tools/j-chs-2020/index.html': toolHtml(rule.sha256) }, [{ ...approved[0]!, rule_sha256: 'f'.repeat(64) }])).toEqual(['tools/j-chs-2020/index.html unapproved-tool-page']);
  });

  it('指示があれば通る。指紋の違うページ・確認用の表示・ページの欠落・目録にないツールは違反', () => {
    const ok = { 'tools/index.html': page('<a href="/tools/j-chs-2020/">x</a>'), 'tools/j-chs-2020/index.html': toolHtml(rule.sha256) };
    expect(toolRules(ok, approved)).toEqual([]);
    expect(toolRules({ ...ok, 'tools/j-chs-2020/index.html': toolHtml('0'.repeat(64)) }, approved)).toEqual(['tools/j-chs-2020/index.html tool-release-scope']);
    expect(toolRules({ ...ok, 'tools/j-chs-2020/index.html': toolHtml(rule.sha256, '公開前の確認用') }, approved)).toEqual(['tools/j-chs-2020/index.html tool-release-scope']);
    expect(toolRules({ 'tools/index.html': page('') }, approved)).toEqual(['/tools/j-chs-2020/ tool-release-page-missing']);
    expect(toolRules({ ...ok, 'tools/other/index.html': toolHtml(rule.sha256) }, approved)).toEqual(['tools/other/index.html unapproved-tool-page']);
  });
});

// 基準値と比べるツール（AWGS 2025）：承認済みの改訂から作った決まりに、公開の指示があるときだけ
describe('verifyPublicBuild: 基準値と比べる計算ツール', async () => {
  const { loadEditorialPublication } = await import('../../pipeline/editorial-publication.ts');
  const { loadEditorialRevisions, loadRevisionRecord } = await import('../../pipeline/editorial-revision.ts');
  const { AWGS_TOOL, TOOL_LABEL, ruleForTool } = await import('../../pipeline/tools/publication.ts');
  const pub = loadEditorialPublication();
  const revisions = loadEditorialRevisions(pub.pages, pub.sources, { warn: () => {} });
  const ref = pub.pages.find((p) => p.path === AWGS_TOOL.referencePath)!;
  const editorial = [{ ...ref, revision: revisions.get(ref.article.slug)! }];
  const rule = ruleForTool(AWGS_TOOL, editorial[0])!;
  const records = loadRevisionRecord();
  const approved = [{ id: rule.id, rule_sha256: rule.sha256, approved_on: '2026-12-20' }];
  const html = (sha: string) => page(`<article data-tool="awgs-2025" data-tool-rule="${sha}">${TOOL_LABEL}<section id="sources"></section></article>`);
  const check = (files: Record<string, string>, release: typeof approved, recs = records) =>
    verifyPublicBuild(dist(files), snap, false, undefined, undefined, editorial, release, recs).filter((v) => v.rule.includes('tool')).map((v) => `${v.file} ${v.rule}`);

  it('指示がなければ、ページもリンクも違反（いまのリポジトリの状態）', () => {
    expect(check({ 'tools/awgs-2025/index.html': html(rule.sha256), 'reference/sarcopenia/awgs-2025/index.html': page('<a href="/tools/awgs-2025/">x</a>') }, []).sort()).toEqual([
      'reference/sarcopenia/awgs-2025/index.html unapproved-tool-link', 'tools/awgs-2025/index.html unapproved-tool-page',
    ]);
  });

  it('指示があれば通り、ページの欠落・指紋の違い・確認用の表示は違反', () => {
    const ok = { 'tools/index.html': page('<a href="/tools/awgs-2025/">x</a>'), 'tools/awgs-2025/index.html': html(rule.sha256) };
    expect(check(ok, approved)).toEqual([]);
    expect(check({ 'tools/index.html': page('') }, approved)).toEqual(['/tools/awgs-2025/ tool-release-page-missing']);
    expect(check({ ...ok, 'tools/awgs-2025/index.html': html('0'.repeat(64)) }, approved)).toEqual(['tools/awgs-2025/index.html tool-release-scope']);
    expect(check({ ...ok, 'tools/awgs-2025/index.html': html(rule.sha256).replace('</article>', '公開前の確認用</article>') }, approved)).toEqual(['tools/awgs-2025/index.html tool-release-scope']);
  });

  it('基準値の表の改訂に承認の記録がなければ、ツールの指示があっても出せない', () => {
    expect(check({ 'tools/awgs-2025/index.html': html(rule.sha256) }, approved, [])).toEqual(['tools/awgs-2025/index.html unapproved-tool-page']);
  });
});
