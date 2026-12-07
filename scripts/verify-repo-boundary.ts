/**
 * リポジトリ境界の漏えい検査（I07）。公開リポジトリに、未監修の医学内容の受渡し・私的な出力・秘密・DB のダンプが入っていないかを、
 * Git で管理しているファイル（git ls-files）について確かめる。公開ビルドの検査（verify-public-build）とは別の層。
 *
 *   npx tsx scripts/verify-repo-boundary.ts
 *
 * - work-reference/1 の受渡し（基本概念の本文・基準値）は非公開資料に置く（ADR-0012）。試験の模式データ（tests/）だけを許す
 * - 研究の下書き（work-clinical/1）・自己検証（work-quality/1）・記事の下書き（article-manifest.json、articles/ の Markdown、受け渡しの front matter を持つ Markdown）・
 *   drafts:prepare の抄録（abstracts.json）、訳題・テーマ解説・記事の AI 下書き（topic_pages・title_translations）は非公開の受け渡し（ADR-0015・0016）。
 *   模式データ（data/specimen/ と tests/）だけを許し、そこでは実在の PMID・DOI を拒否する（架空の PMID は 99,000,000 以上、DOI は試験用の接頭辞 10.5555）
 * - 私的な出力先（private-note-drafts/ private-reference/ reference-review-output/ review-output/ specimen-out/ dist-specimen*）・DB のダンプ・.env を管理しない
 * - 接続文字列・API キーらしき文字列を入れない（.env.example の書式例は許す）
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { isMainModule } from '../pipeline/is-main.ts';
import { SPECIMEN_DOI_PREFIX, SPECIMEN_PMID_MIN } from '../pipeline/specimen.ts';

export { SPECIMEN_PMID_MIN };

export interface BoundaryViolation { file: string; rule: string; detail: string }

const PRIVATE_PATHS = [/^private-note-drafts\//, /^private-reference\//, /^private-work-import\//, /^data\/work-import\//, /^reference-review-output\//, /^review-output\//, /^specimen-out\//, /^dist-specimen/, /^backups\//, /^data\/snapshots\//];
const DUMP = /\.(dump|backup|sql\.gz|pgdump)$/i;
const SECRETS: [string, RegExp][] = [
  // 試験用のローカル DB（127.0.0.1 / localhost、CI のサービスコンテナ）は除く
  ['postgres-url-with-password', /postgres(?:ql)?:\/\/[^\s:@/"'`]+:[^\s@/"'`]+@(?!(?:127\.0\.0\.1|localhost)[:/])/i],
  ['anthropic-key', /sk-ant-[A-Za-z0-9_-]{10,}/],
  ['openai-key', /\bsk-[A-Za-z0-9]{20,}/],
  ['github-token', /\bgh[pousr]_[A-Za-z0-9]{20,}/],
  ['private-key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
];
/** 模式データを置いてよい場所 */
const SPECIMEN_DIR = /^(data\/specimen\/|tests\/)/;
const DRAFT_SCHEMA = /"schema_version"\s*:\s*"(work-clinical\/1|work-quality\/1)"/;

/** 模式データに紛れ込んだ実在の研究の識別子（PMID・DOI・PMCID・試験登録番号）。架空の PMID は 99,000,000 以上、DOI は 10.5555 */
export function realIdentifiers(text: string): string[] {
  const out = new Set<string>();
  const pmid = /"pmid"\s*:\s*"?(\d{1,9})"?|pubmed\.ncbi\.nlm\.nih\.gov\/(\d{1,9})|\b(?:ev-|pubmed:)(\d{1,9})\b|\bPMID[:：\s]*(\d{1,9})/gi;
  for (const m of text.matchAll(pmid)) {
    const v = Number(m[1] ?? m[2] ?? m[3] ?? m[4]);
    if (v < SPECIMEN_PMID_MIN) out.add(`PMID ${v}`);
  }
  for (const m of text.matchAll(/\b10\.\d{4,9}\/[^\s"'<>)\]]+/g)) if (!m[0].toLowerCase().startsWith(SPECIMEN_DOI_PREFIX)) out.add(`DOI ${m[0]}`);
  // 架空の PMCID・試験登録番号は作らないので、模式データに出てきたら実在のもの
  for (const m of text.matchAll(/\bPMC\d{3,}\b|\bNCT\d{8}\b|\bISRCTN\d{8}\b/g)) out.add(m[0]);
  return [...out];
}

/** 記事の下書きの Markdown か（置き場の名前に頼らず、受け渡しの front matter でも判定する） */
function isArticleDraft(file: string, text: string): boolean {
  if (/(^|\/)article-manifest\.json$/.test(file)) return true;
  if (!file.endsWith('.md')) return false;
  if (/(^|\/)articles\/.+\.md$/.test(file)) return true;
  const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  // 根拠の研究を持つ受け渡しの front matter（中身のない雛形 docs/work/templates/ は article_id: REPLACE・evidence_ids: [] なので対象外）
  return !!fm && /^(review_state:|evidence_ids:\s*\[\s*[^\]\s])/m.test(fm[1]!);
}

/** 秘密の検査から外すファイル（検査規則そのものを書いたもの） */
const SECRET_RULE_FILES = new Set(['scripts/verify-repo-boundary.ts', 'scripts/verify-public-build.ts', 'tests/unit/repo-boundary.test.ts', 'tests/unit/verify-public-build.test.ts']);

export function checkFile(file: string, text: string | null): BoundaryViolation[] {
  const v: BoundaryViolation[] = [];
  const add = (rule: string, detail: string) => v.push({ file, rule, detail });
  if (PRIVATE_PATHS.some((re) => re.test(file))) add('private-output-tracked', 'private output directory must not be committed');
  if (DUMP.test(file)) add('db-dump-tracked', 'database dumps must not be committed');
  if (/(^|\/)\.env($|\.)/.test(file) && file !== '.env.example') add('env-tracked', '.env files must not be committed');
  if (text == null) return v;
  if (/"schema_version"\s*:\s*"work-reference\/1"/.test(text) && !file.startsWith('tests/')) {
    add('private-reference-bundle', 'work-reference/1 bundles (unreviewed concept content) belong in the private handoff, not the public repository');
  }
  const specimen = SPECIMEN_DIR.test(file);
  const articleDraft = isArticleDraft(file, text);
  if (!specimen && DRAFT_SCHEMA.test(text)) {
    add('unreviewed-clinical-draft', 'study drafts and self-verification records (work-clinical/1, work-quality/1) belong in the private handoff (private-work-import/), not the public repository');
  }
  if (!specimen && articleDraft) add('unreviewed-article-draft', 'article drafts belong in the private handoff (private-work-import/), not the public repository');
  // 訳題・テーマ解説・記事の AI 下書き（2026-12-02 まで data/seed/editorial.json にあった形）
  if (!specimen && /"(topic_pages|title_translations)"\s*:/.test(text)) {
    add('unreviewed-editorial-draft', 'AI drafts of translations, topic pages and articles belong in the private handoff (private-work-import/editorial-drafts.json), not the public repository');
  }
  // drafts:prepare が下書きの隣に書く PubMed の抄録（内部利用だけの許可。ADR-0015）
  // note への投稿前の下書き（npm run note -- draft の管理用の情報。ADR-0018）は置き場の名前に頼らず形式で判定する
  if (/"schema"\s*:\s*"note-draft\/1"/.test(text) && !file.startsWith('tests/') && file !== 'pipeline/note.ts') add('note-draft-tracked', 'note drafts (npm run note -- draft) stay out of the public repository until posted; record posts in data/note/ledger.json');
  if (/(^|\/)abstracts\.json$/.test(file) && !file.startsWith('tests/')) add('abstracts-tracked', 'PubMed abstracts (drafts:prepare output) are for internal use only and must not be committed');
  // 模式データ：data/specimen/ の全ファイルと、tests/ にある下書きの形式のファイルは、架空の識別子だけを使う
  if (file.startsWith('data/specimen/') || (specimen && (DRAFT_SCHEMA.test(text) || articleDraft))) {
    const real = realIdentifiers(text);
    if (real.length) add('real-study-in-specimen', `specimen data must use fictitious identifiers only: ${real.slice(0, 3).join(', ')}`);
    if (file.startsWith('data/specimen/') && file.endsWith('.md') && !text.includes('【模式')) add('unmarked-specimen', 'specimen documents must be marked 【模式】');
  }
  if (!SECRET_RULE_FILES.has(file)) {
    for (const [name, re] of SECRETS) {
      const m = text.match(re);
      if (m && !(file === '.env.example' && /postgres:\/\/postgres@/.test(m[0]))) add('secret-like', name);
    }
  }
  return v;
}

export function verifyRepoBoundary(root = process.cwd()): BoundaryViolation[] {
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
  const out: BoundaryViolation[] = [];
  for (const f of files) {
    const abs = resolve(root, f);
    let text: string | null = null;
    try {
      const st = statSync(abs);
      if (st.isFile() && st.size < 8 * 1024 * 1024 && !/\.(png|jpe?g|webp|gif|ico|woff2?|zip)$/i.test(f)) text = readFileSync(abs, 'utf8');
    } catch {
      /* 作業ツリーにない（削除予定）ファイルは名前だけ確かめる */
    }
    out.push(...checkFile(f, text));
  }
  return out;
}

const isMain = isMainModule(import.meta.url);
if (isMain) {
  const v = verifyRepoBoundary();
  if (v.length) {
    console.error(`repository boundary check FAILED: ${v.length} violation(s)`);
    for (const x of v.slice(0, 50)) console.error(`  [${x.rule}] ${x.file}: ${x.detail}`);
    process.exit(1);
  }
  console.log('repository boundary check passed');
}
