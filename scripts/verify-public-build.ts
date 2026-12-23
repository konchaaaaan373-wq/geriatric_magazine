/**
 * 公開ビルドの漏えい検査。public ビルドの後に必ず実行し、1件でも違反があれば失敗させる。
 * 検査内容：内部画面・プレビュー表示の混入、未承認の研究・記事、準備中の月号、検索索引とサイトマップ、
 * noindex/robots、接続文字列や鍵らしき文字列、公開データ（/data/。利用条件が決まるまでは作らない）。
 * 使い方：tsx scripts/verify-public-build.ts <distDir> [snapshot.json]（既定は SNAPSHOT_FILE、なければ data/published/public/snapshot.json）
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import type { Snapshot } from '../pipeline/snapshot-types.ts';
import { PUBLISHED_PUBLIC_SNAPSHOT, verifyPublicSnapshot } from '../pipeline/published-snapshot.ts';
import { REFERENCE_CLUSTERS, pathForSlug } from '../pipeline/reference/catalog.ts';
import { isMainModule } from '../pipeline/is-main.ts';
import { isPublished, loadIssues, type Issue } from '../pipeline/issues.ts';
import { EDITORIAL_LABEL, loadEditorialPublication, type EditorialPage } from '../pipeline/editorial-publication.ts';
import { REVISION_PREVIEW_LABEL, loadEditorialRevisions, loadRevisionRecord, revisionApprovalFor, type RevisionApproval } from '../pipeline/editorial-revision.ts';
import { TOOL_DEFS, TOOL_LABEL, approvalFor, loadToolRelease, ruleForTool, type ToolApproval } from '../pipeline/tools/publication.ts';

export interface Violation { file: string; rule: string; detail: string; }

/** 公開データの利用条件（data/site/data-policy.json）。license が null のあいだは /data/ を作らない */
export interface DataPolicyLike { license: unknown }
export const readDataPolicy = (file = 'data/site/data-policy.json'): DataPolicyLike =>
  existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as DataPolicyLike) : { license: null };

/** RFC 4180 の CSV を行・列に分ける（引用符の中の , と改行、"" を扱う）。先頭の BOM は除く。検査対象の書き出しの実装とは独立に読む */
export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\r' && src[i + 1] === '\n') { row.push(cell); out.push(row); row = []; cell = ''; i++; }
    else if (ch === '\n') { row.push(cell); out.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); out.push(row); }
  return out;
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const SECRET_PATTERNS: [string, RegExp][] = [
  ['postgres-url', /postgres(?:ql)?:\/\/[^\s"'<]+/i],
  ['anthropic-key', /sk-ant-[A-Za-z0-9_-]{10,}/],
  ['openai-key', /\bsk-[A-Za-z0-9]{20,}/],
  ['github-token', /\bgh[pousr]_[A-Za-z0-9]{20,}/],
  ['env-name', /\b(?:DATABASE_URL|SUPABASE_SERVICE_ROLE|NETLIFY_AUTH_TOKEN)\b/],
];
/** 状態凡例として draft/warn 表示を含めてよいページ */
const LEGEND_PAGES = new Set(['about/index.html']);

export function verifyPublicBuild(dist: string, snap: Snapshot, allowIndexing: boolean, dataPolicy: DataPolicyLike = readDataPolicy(), issues: Issue[] = loadIssues('data/issues'), editorial: EditorialPage[] = [], toolRelease: ToolApproval[] = [], revisionRecord: RevisionApproval[] = []): Violation[] {
  const v: Violation[] = [];
  const add = (file: string, rule: string, detail: string) => v.push({ file, rule, detail });
  for (const p of verifyPublicSnapshot(snap)) add('-', p.rule, p.detail);

  const approvedEvidence = new Set(snap.evidence.filter((e) => (e.summary?.human_approved || e.card?.human_approved) && !e.retracted).map((e) => e.evidence_id));
  const approvedSlugs = new Set(snap.articles.filter((a) => a.human_approved).map((a) => a.slug));
  const approvedConcepts = new Set((snap.concepts ?? []).filter((c) => c.human_approved).map((c) => c.slug));
  const approvedPerspectives = new Set((snap.perspectives ?? []).filter((x) => x.human_approved).map((x) => x.slug));
  // 月号（ADR-0017）：公開済みの号だけページ・リンク・サイトマップに出る。準備中の号は出さない
  const publishedIssueIds = new Set(issues.filter(isPublished).map((i) => i.issue_id));
  // Reference（ADR-0013）：承認済みの概念ページの URL と、承認済みのページを持つクラスタの入口だけ
  const approvedReference = new Set<string>(['/reference/', ...[...approvedConcepts].map(pathForSlug)]);
  for (const c of REFERENCE_CLUSTERS) if (c.pages.some((pg) => approvedConcepts.has(pg.id))) approvedReference.add(`/reference/${c.id}/`);
  const editorialPaths = new Set(editorial.filter(({ article }) => !article.reference_id || !approvedConcepts.has(article.reference_id)).map((p) => p.path));
  const allowedReference = new Set([...approvedReference, ...[...editorialPaths].filter((path) => path.startsWith('/reference/'))]);
  for (const c of REFERENCE_CLUSTERS) if (c.stage === 'active' && c.pages.some((pg) => editorialPaths.has(pathForSlug(pg.id)))) allowedReference.add(`/reference/${c.id}/`);
  const allowedEditorialLinks = new Set(['/articles/', ...[...editorialPaths].filter((path) => path.startsWith('/articles/'))]);
  const renderedEditorial = new Set<string>();
  const clustersWithApproved = new Set(REFERENCE_CLUSTERS.filter((c) => c.pages.some((pg) => approvedConcepts.has(pg.id))).map((c) => c.id));
  const figureAllowed = (id: string) => [...approvedConcepts].some((slug) => id === `${slug}-criteria` || id === `${slug}-comparison`)
    || [...clustersWithApproved].some((c) => id === `${c}-editions`);

  if (existsSync(join(dist, 'internal'))) add('internal/', 'internal-pages', 'internal directory exists in public build');
  // 計算ツール（ADR-0020）：公開の指示（いまの決まりの指紋と一致するもの）があるツールだけ。なければ /tools/ のページもリンクも出さない
  // 基準値の表を使うツールは、承認の記録と指紋が一致する改訂だけをもとにする（承認のない改訂からは作らない）
  const approvedTools = new Map<string, string>();
  for (const def of TOOL_DEFS) {
    const page = editorial.find((p) => p.path === def.referencePath);
    const revisionOk = page?.revision && revisionApprovalFor(revisionRecord, page.article)?.sha256 === page.revision.sha256;
    const rule = ruleForTool(def, page && !revisionOk ? { article: page.article, path: page.path, approvedOn: page.approvedOn } : page);
    if (rule && approvalFor(toolRelease, rule)) approvedTools.set(def.path, rule.sha256);
  }
  // 編集初版の改訂（ADR-0021）：承認の記録（いまの初版の指紋と一致するもの）がある改訂だけ。ページの path → 内容の指紋
  const approvedRevisions = new Map<string, string>();
  for (const p of editorial) {
    if (!editorialPaths.has(p.path)) continue;
    const approval = revisionApprovalFor(revisionRecord, p.article);
    if (approval) approvedRevisions.set(p.path, approval.sha256);
  }
  const renderedRevisions = new Set<string>();
  const allowedToolLinks = new Set(approvedTools.size > 0 ? ['/tools/', ...approvedTools.keys()] : []);
  const renderedTools = new Set<string>();

  for (const abs of walk(dist)) {
    const file = relative(dist, abs).split('\\').join('/');
    if (/\.(png|jpe?g|webp|avif|gif|ico|woff2?)$/.test(file)) continue;
    const text = readFileSync(abs, 'utf8');
    if (file.endsWith('snapshot.json')) add(file, 'snapshot-copied', 'raw snapshot in dist');
    for (const [name, re] of SECRET_PATTERNS) if (re.test(text)) add(file, 'secret-like', name);
    for (const m of text.matchAll(/GME-\d{6}/g)) if (!approvedEvidence.has(m[0])) add(file, 'unapproved-evidence-ref', m[0]);
    const lm = file.match(/^learn\/([^/]+)\/index\.html$/);
    if (lm && !approvedSlugs.has(lm[1]!)) add(file, 'unapproved-article-page', lm[1]!);
    const cm = file.match(/^concepts\/([^/]+)\/index\.html$/);
    if (cm && !approvedConcepts.has(cm[1]!)) add(file, 'unapproved-concept-page', cm[1]!);
    for (const m of text.matchAll(/href="\/concepts\/([^/"#]+)\//g)) if (!approvedConcepts.has(m[1]!)) add(file, 'unapproved-concept-link', m[1]!);
    const rm = file.match(/^reference\/(.+)\/index\.html$/);
    if (rm && !allowedReference.has(`/reference/${rm[1]}/`)) add(file, 'unapproved-reference-page', rm[1]!);
    for (const m of text.matchAll(/href="(\/reference\/[^"#?]*)/g)) if (!allowedReference.has(m[1]!)) add(file, 'unapproved-reference-link', m[1]!);
    const tm = file.match(/^tools\/(?:([^/]+)\/)?index\.html$/);
    if (tm) {
      const toolPath = tm[1] ? `/tools/${tm[1]}/` : '/tools/';
      if (!allowedToolLinks.has(toolPath)) add(file, 'unapproved-tool-page', toolPath);
      else if (tm[1]) {
        renderedTools.add(toolPath);
        // 公開する決まりの指紋・状態の表示・出典がそろっていること。確認用の表示が残っていないこと
        if (!text.includes(`data-tool-rule="${approvedTools.get(toolPath)}"`) || !text.includes(TOOL_LABEL) || !text.includes('id="sources"') || text.includes('公開前の確認用')) add(file, 'tool-release-scope', toolPath);
      }
    }
    for (const m of text.matchAll(/href="(\/tools\/[^"#?]*)/g)) if (!allowedToolLinks.has(m[1]!)) add(file, 'unapproved-tool-link', m[1]!);
    const em = file.match(/^articles\/([^/]+)\/index\.html$/);
    if (em && !editorialPaths.has(`/articles/${em[1]}/`)) add(file, 'unapproved-editorial-page', em[1]!);
    for (const m of text.matchAll(/href="(\/articles\/[^"#?]*)/g)) if (!allowedEditorialLinks.has(m[1]!)) add(file, 'unapproved-editorial-link', m[1]!);
    const pm = file.match(/^perspectives\/([^/]+)\/index\.html$/);
    if (pm && !approvedPerspectives.has(pm[1]!)) add(file, 'unapproved-perspective-page', pm[1]!);
    for (const m of text.matchAll(/href="\/perspectives\/([^/"#]+)\//g)) if (!approvedPerspectives.has(m[1]!)) add(file, 'unapproved-perspective-link', m[1]!);
    const im = file.match(/^issues\/([^/]+)\/index\.html$/);
    if (im && !publishedIssueIds.has(im[1]!)) add(file, 'unpublished-issue-page', im[1]!);
    for (const m of text.matchAll(/href="\/issues\/([^/"#]+)\//g)) if (!publishedIssueIds.has(m[1]!)) add(file, 'unpublished-issue-link', m[1]!);
    for (const m of text.matchAll(/href="\/learn\/([^/"#]+)\//g)) if (!approvedSlugs.has(m[1]!)) add(file, 'unapproved-article-link', m[1]!);
    const fm = file.match(/^figures\/(.+)\.svg$/);
    if (fm && !figureAllowed(fm[1]!)) add(file, 'unapproved-figure', fm[1]!);
    for (const m of text.matchAll(/(?:href|src)="\/figures\/([^"#?]+)\.svg"/g)) if (!figureAllowed(m[1]!)) add(file, 'unapproved-figure-link', m[1]!);
    if (file.endsWith('.html')) {
      const markup = text.replace(/<script\b[\s\S]*?<\/script>/g, '');
      const path = `/${file.replace(/index\.html$/, '')}`;
      if (markup.includes('data-editorial-edition="first"')) {
        if (!editorialPaths.has(path) || !markup.includes(EDITORIAL_LABEL) || !markup.includes('id="sources"')) add(file, 'editorial-release-scope', path);
        else renderedEditorial.add(path);
        if (markup.includes(REVISION_PREVIEW_LABEL)) add(file, 'editorial-revision-preview', path);
      }
      for (const m of markup.matchAll(/data-revision="([^"]*)"/g)) {
        if (approvedRevisions.get(path) !== m[1]) add(file, 'unapproved-editorial-revision', `${path} ${m[1]}`);
        else renderedRevisions.add(path);
      }
      if (/<script(?![^>]*\bsrc=)(?![^>]*type="application\/(?:ld\+)?json")[^>]*>/.test(text)) add(file, 'inline-script', 'inline executable script breaks CSP script-src self');
      if (text.includes('preview-bar')) add(file, 'preview-banner', 'preview bar rendered');
      if (/人の監修を受けていない|実在の専門家の意見ではありません/.test(markup)) add(file, 'unreviewed-warning', 'unreviewed draft warning rendered');
      if (/href="\/internal\//.test(text)) add(file, 'internal-link', 'link to /internal/');
      if (/class="status"[^>]*>AIによる下書き</.test(markup)) add(file, 'ai-draft-badge', 'AI draft label rendered');
      if (!LEGEND_PAGES.has(file) && /status--draft/.test(markup)) add(file, 'draft-badge', 'draft/unverified badge rendered');
      const noindex = /<meta name="robots" content="noindex/.test(text);
      if (!allowIndexing && !noindex) add(file, 'missing-noindex', 'noindex meta missing');
      // 公開の承認後に残してよいのは、検索結果などのページごとの noindex（follow つき）だけ
      if (allowIndexing && /<meta name="robots" content="[^"]*nofollow/.test(text)) add(file, 'stray-noindex', 'site-wide noindex/nofollow meta after launch approval');
    }
  }
  for (const path of editorialPaths) if (!renderedEditorial.has(path)) add(path, 'editorial-release-page-missing', path);
  for (const path of approvedTools.keys()) if (!renderedTools.has(path)) add(path, 'tool-release-page-missing', path);
  for (const path of approvedRevisions.keys()) if (!renderedRevisions.has(path)) add(path, 'editorial-revision-missing', path);

  const idxPath = join(dist, 'evidence', 'index.json');
  if (existsSync(idxPath)) {
    const idx = JSON.parse(readFileSync(idxPath, 'utf8')) as { id: string; r: boolean; c?: boolean }[];
    const cardApproved = new Set(snap.evidence.filter((e) => e.card?.human_approved).map((e) => e.evidence_id));
    for (const it of idx) {
      if (!approvedEvidence.has(it.id)) add('evidence/index.json', 'search-index-unapproved', it.id);
      // 承認済み要約（r）か、承認済みの書誌カード（c、ADR-0015）のどちらかの印が必要
      if (!it.r && !(it.c && cardApproved.has(it.id))) add('evidence/index.json', 'search-index-unreviewed-flag', it.id);
    }
  }
  // 横断検索の索引（研究以外）：リンク先は承認済みのページだけ。編集状態（st）は試作版だけのもの
  const siteIdxPath = join(dist, 'search', 'index.json');
  const indexedEditorial = new Set<string>();
  if (existsSync(siteIdxPath)) {
    const idx = JSON.parse(readFileSync(siteIdxPath, 'utf8')) as { k: string; h: string; m?: string; st?: unknown }[];
    const topicPaths = new Set(snap.topics.map((t) => `/topics/${t.topic_id}/`));
    // DB 記事は承認済みのURLと対象読者の組み合わせだけを許す。
    const approvedArticleKinds = new Map(snap.articles.filter((a) => a.human_approved)
      .map((a) => [`/learn/${a.slug}/`, a.audience === 'public' ? 'learn' : 'professional']));
    for (const it of idx) {
      if (it.st !== undefined) add('search/index.json', 'search-index-state', it.h);
      const editorialMatch = editorialPaths.has(it.h) && (it.k === 'reference' ? it.h.startsWith('/reference/') : it.k === 'professional' && it.h.startsWith('/articles/'));
      if (editorialMatch) {
        if (indexedEditorial.has(it.h)) add('search/index.json', 'editorial-release-index-duplicate', it.h);
        if (!it.m?.includes(EDITORIAL_LABEL)) add('search/index.json', 'editorial-release-index-status', it.h);
        indexedEditorial.add(it.h);
      }
      const ok = editorialMatch || (it.k === 'reference' ? approvedReference.has(it.h) && it.h !== '/reference/'
        : it.k === 'learn' || it.k === 'professional' ? approvedArticleKinds.get(it.h) === it.k
          : it.k === 'topic' ? topicPaths.has(it.h) : false);
      if (!ok) add('search/index.json', 'search-index-unapproved', `${it.k} ${it.h}`);
    }
  }
  for (const path of editorialPaths) if (!indexedEditorial.has(path)) add('search/index.json', 'editorial-release-index-missing', path);
  // 公開データ：利用条件が決まるまでは作らない。作ったときは、このスナップショットの版・承認済みの研究・照合済みの値だけ。
  // JSON は meta（チャネル・版）を、CSV は版を持たないため evidence.json と同じ研究の集合であることを確かめる
  const dataDir = join(dist, 'data');
  if (existsSync(dataDir)) {
    if (dataPolicy.license == null) add('data/', 'data-without-license', 'public data export exists before the license is decided');
    type Meta = { meta?: { channel?: string; content_hash?: string } };
    const readJson = <T,>(name: string): (T & Meta) | null => {
      const f = join(dataDir, name);
      return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as T & Meta) : null;
    };
    const checkMeta = (name: string, j: Meta) => {
      if (j.meta?.channel !== 'public') add(`data/${name}`, 'data-channel', String(j.meta?.channel));
      if (j.meta?.content_hash !== snap.meta.content_hash) add(`data/${name}`, 'data-version', 'content_hash differs from the snapshot');
    };
    const index = readJson<object>('index.json');
    if (index) checkMeta('index.json', index);
    const ex = readJson<{ items?: { evidence_id: string; sample_size_verified?: boolean | null; followup_verified?: boolean | null }[] }>('evidence.json');
    if (ex) {
      checkMeta('evidence.json', ex);
      for (const it of ex.items ?? []) {
        if (!approvedEvidence.has(it.evidence_id)) add('data/evidence.json', 'data-unapproved', it.evidence_id);
        if (it.sample_size_verified === false || it.followup_verified === false) add('data/evidence.json', 'data-unverified', it.evidence_id);
      }
    }
    const tp = readJson<{ items?: { topic_id: string; evidence_ids?: string[] }[] }>('topics.json');
    if (tp) {
      checkMeta('topics.json', tp);
      for (const t of tp.items ?? []) for (const id of t.evidence_ids ?? []) if (!approvedEvidence.has(id)) add('data/topics.json', 'data-unapproved', `${t.topic_id} ${id}`);
    }
    const csvPath = join(dataDir, 'evidence.csv');
    if (existsSync(csvPath)) {
      const [head = [], ...rows] = parseCsv(readFileSync(csvPath, 'utf8'));
      const col = (n: string) => head.indexOf(n);
      const [cId, cN, cF] = [col('evidence_id'), col('sample_size_verified'), col('followup_verified')];
      if (cId < 0) add('data/evidence.csv', 'data-version', 'evidence_id column is missing');
      const csvIds = new Set<string>();
      for (const r of rows) {
        const id = r[cId] ?? '';
        csvIds.add(id);
        if (!approvedEvidence.has(id)) add('data/evidence.csv', 'data-unapproved', id);
        if ((cN >= 0 && r[cN] === 'false') || (cF >= 0 && r[cF] === 'false')) add('data/evidence.csv', 'data-unverified', id);
      }
      const jsonIds = new Set((ex?.items ?? []).map((it) => it.evidence_id));
      if (csvIds.size !== jsonIds.size || [...csvIds].some((id) => !jsonIds.has(id))) add('data/evidence.csv', 'data-version', 'rows differ from evidence.json');
    }
  }
  const robots = existsSync(join(dist, 'robots.txt')) ? readFileSync(join(dist, 'robots.txt'), 'utf8') : '';
  if (!allowIndexing && (!/Disallow: \/\s*$/m.test(robots) || /^Allow:\s*\/\S*/m.test(robots))) add('robots.txt', 'robots-open', 'robots.txt must disallow all before launch approval');
  if (allowIndexing && (/^Disallow: \/\s*$/m.test(robots) || !/^Allow: \/\s*$/m.test(robots))) add('robots.txt', 'robots-closed', 'robots.txt must allow crawling after launch approval');
  if (allowIndexing && !/^User-agent: Google-Extended\r?\nAllow: \/\r?\nDisallow: \/internal\/\r?$/m.test(robots)) {
    add('robots.txt', 'robots-google-extended', 'Google-Extended must explicitly allow public paths and disallow /internal/');
  }
  const sitemap = existsSync(join(dist, 'sitemap.xml')) ? readFileSync(join(dist, 'sitemap.xml'), 'utf8') : '';
  const mappedEditorial = new Set<string>();
  for (const m of sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    const path = m[1]!.replace(/^https?:\/\/[^/]+/, '');
    if (path.startsWith('/internal')) add('sitemap.xml', 'sitemap-internal', path);
    const ev = path.match(/^\/evidence\/(GME-\d{6})\/$/);
    if (ev && !approvedEvidence.has(ev[1]!)) add('sitemap.xml', 'sitemap-unapproved', path);
    const ar = path.match(/^\/learn\/([^/]+)\/$/);
    if (ar && !approvedSlugs.has(ar[1]!)) add('sitemap.xml', 'sitemap-unapproved', path);
    const cp = path.match(/^\/concepts\/([^/]+)\/$/);
    if (cp && !approvedConcepts.has(cp[1]!)) add('sitemap.xml', 'sitemap-unapproved', path);
    if (path.startsWith('/reference/') && !allowedReference.has(path)) add('sitemap.xml', 'sitemap-unapproved', path);
    if (path.startsWith('/articles/') && !allowedEditorialLinks.has(path)) add('sitemap.xml', 'sitemap-unapproved', path);
    if (path.startsWith('/tools/') && !allowedToolLinks.has(path)) add('sitemap.xml', 'sitemap-unapproved', path);
    if (editorialPaths.has(path)) {
      if (mappedEditorial.has(path)) add('sitemap.xml', 'editorial-release-sitemap-duplicate', path);
      mappedEditorial.add(path);
    }
    const ip = path.match(/^\/issues\/([^/]+)\/$/);
    if (ip && !publishedIssueIds.has(ip[1]!)) add('sitemap.xml', 'sitemap-unpublished-issue', path);
    const pp = path.match(/^\/perspectives\/([^/]+)\/$/);
    if (pp && !approvedPerspectives.has(pp[1]!)) add('sitemap.xml', 'sitemap-unapproved', path);
  }
  for (const path of editorialPaths) if (!mappedEditorial.has(path)) add('sitemap.xml', 'editorial-release-sitemap-missing', path);
  // 更新情報の RSS（2026-12-11）：サイトマップと同じく、人の承認を経たページと編集初版だけを載せる。編集初版は医学監修前であることを説明に書く
  const feed = existsSync(join(dist, 'feed.xml')) ? readFileSync(join(dist, 'feed.xml'), 'utf8') : '';
  for (const m of feed.matchAll(/<link>([^<]+)<\/link>/g)) {
    const path = m[1]!.replace(/^https?:\/\/[^/]+/, '');
    if (path === '/') continue;
    const ev = path.match(/^\/evidence\/(GME-\d{6})\/$/);
    const ar = path.match(/^\/learn\/([^/]+)\/$/);
    const ip = path.match(/^\/issues\/([^/]+)\/$/);
    const ok = ev ? approvedEvidence.has(ev[1]!) : ar ? approvedSlugs.has(ar[1]!) : ip ? publishedIssueIds.has(ip[1]!) : path.startsWith('/reference/') ? approvedReference.has(path) : false;
    if (!ok && !editorialPaths.has(path)) add('feed.xml', 'feed-unapproved', path);
  }
  for (const m of feed.matchAll(/<item>[\s\S]*?<\/item>/g)) {
    const path = (m[0].match(/<link>([^<]+)<\/link>/)?.[1] ?? '').replace(/^https?:\/\/[^/]+/, '');
    if (editorialPaths.has(path) && !m[0].includes(EDITORIAL_LABEL)) add('feed.xml', 'editorial-release-feed-status', path);
  }
  return v;
}

/**
 * 検査に渡す編集初版のページ。ビルドと同じく、承認済みの改訂（基準値の表）をページに付ける
 * （基準値と比べる計算ツールの決まりのもと）。本番の検査と試験が同じ入力を使うよう、ここにまとめる。
 */
export function editorialForVerify(): EditorialPage[] {
  const publication = loadEditorialPublication();
  const revisions = loadEditorialRevisions(publication.pages, publication.sources);
  return publication.pages.map((p) => { const revision = revisions.get(p.article.slug); return revision ? { ...p, revision } : p; });
}

const isMain = isMainModule(import.meta.url);
if (isMain) {
  const dist = resolve(process.argv[2] ?? 'dist');
  // ビルドが読んだのと同じファイルを検査する（src/lib/data.ts と同じ解決順）
  const snapFile = resolve(process.argv[3] || process.env['SNAPSHOT_FILE'] || PUBLISHED_PUBLIC_SNAPSHOT);
  const snap = JSON.parse(readFileSync(snapFile, 'utf8')) as Snapshot;
  const allowIndexing = process.env['ALLOW_INDEXING'] === 'true';
  const editorial = editorialForVerify();
  const violations = verifyPublicBuild(dist, snap, allowIndexing, undefined, undefined, editorial, loadToolRelease(), loadRevisionRecord());
  if (violations.length) {
    console.error(`public build leak check FAILED: ${violations.length} violation(s)`);
    for (const x of violations.slice(0, 50)) console.error(`  [${x.rule}] ${x.file}: ${x.detail}`);
    process.exit(1);
  }
  console.log(`public build leak check passed (${dist}, evidence=${snap.evidence.length}, articles=${snap.articles.length}, editorial=${editorial.length})`);
}
