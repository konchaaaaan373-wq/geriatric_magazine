/**
 * 記事の AI 下書きを作る前の準備（バックログ④：記事の下書きの準備）。
 *
 *   npm run article:prepare -- <出力フォルダ> --topic frailty [--audience clinician|public] [--limit 3] [GME-… …]
 *
 * 人が承認した研究の要約（editorial_status が approved・published）と、人が照合した数値（verified_by あり）だけを集めて、
 * 記事の下書きの入力にする。証拠 ID を省くと、そのテーマでまだ記事に使っていない研究から `npm run candidates` と同じ順で選ぶ。
 * 出力（すべて非公開。リポジトリの外か、Git 管理外の private-reference/ にだけ書く）：
 *   - input.json：研究ごとの書誌・承認済みの要約・照合済みの数値（article-input/1）
 *   - article-manifest.json：記事1本分の受け渡しの雛形（import:articles がそのまま読む。asset_id・path は書き換えてよい）
 *   - quality-review.json：自己検証の記録の雛形（work-quality/1、指摘なし）
 *   - articles/<audience>/：下書きの Markdown を置くフォルダ
 * 下書きの規則は docs/operations/drafting-brief.md の「記事」。DB は読むだけで、ネットワークは使わない。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { Db } from './db.ts';
import { articleCandidates } from './article-candidates.ts';
import { assertPrivateOutDir } from './drafts-prepare.ts';

export interface ArticleInputOutcome {
  name: string; comparison: string | null; population: string | null; timepoint: string | null; measure: string | null;
  value: number | null; ci_low: number | null; ci_high: number | null; ci_level: number; unit: string | null;
  /** 片側の信頼区間を、区間の欠けと区別するため（例：上限なしの片側 97.5% 区間） */
  ci_sided: 'two_sided' | 'lower_one_sided' | 'upper_one_sided'; ci_lower_unbounded: boolean; ci_upper_unbounded: boolean;
  n_intervention: number | null; n_control: number | null; adjusted: boolean | null; absolute_effect: string | null;
}
export interface ArticleInputEvidence {
  evidence_id: string; pmid: string; doi: string | null; title: string; pub_date: string | null;
  summary: { asset_id: string; status: string; version_no: number; title: string | null; dek: string | null; body: unknown };
  outcomes: ArticleInputOutcome[];
}
export interface ArticleInput {
  schema_version: 'article-input/1'; visibility: 'private_drafting'; prepared_on: string; topic: string; audience: 'clinician' | 'public';
  rules: string; evidence: ArticleInputEvidence[];
}

const num = (v: unknown) => (v == null ? null : Number(v));

export async function prepareArticleInput(db: Db, opts: { topic: string; audience?: 'clinician' | 'public'; evidenceIds?: string[]; limit?: number; now?: Date }): Promise<ArticleInput> {
  const audience = opts.audience ?? 'clinician';
  if (audience !== 'clinician' && audience !== 'public') throw new Error('--audience は clinician か public です');
  if (!(await db.query(`SELECT 1 FROM topics WHERE topic_id=$1`, [opts.topic])).rowCount) throw new Error(`不明なテーマ：${opts.topic}`);
  let ids = opts.evidenceIds?.filter(Boolean) ?? [];
  if (!ids.length) {
    const limit = opts.limit ?? 3;
    if (!Number.isInteger(limit) || limit < 1 || limit > 10) throw new Error('--limit は 1〜10 です');
    ids = (await articleCandidates(db, 50)).filter((c) => c.topic_id === opts.topic && (c.summary_status === 'approved' || c.summary_status === 'published')).slice(0, limit).map((c) => c.evidence_id);
    if (!ids.length) throw new Error(`テーマ ${opts.topic} に、要約が承認済みで記事にまだ使っていない研究がありません（npm run candidates で確認）`);
  }
  const evidence: ArticleInputEvidence[] = [];
  for (const id of ids) {
    const r = (await db.query(`
      SELECT r.evidence_id, r.title_original, r.pub_date::text AS pub_date,
             (SELECT value_normalized FROM identifiers WHERE evidence_id=r.evidence_id AND id_type='pmid' LIMIT 1) AS pmid,
             (SELECT value_normalized FROM identifiers WHERE evidence_id=r.evidence_id AND id_type='doi' LIMIT 1) AS doi,
             EXISTS (SELECT 1 FROM retracted_evidence x WHERE x.evidence_id=r.evidence_id) AS retracted,
             a.asset_id, a.editorial_status, v.version_no, v.title, v.dek, v.body
        FROM records r
        LEFT JOIN editorial_assets a ON a.primary_evidence_id=r.evidence_id AND a.asset_kind='evidence_summary'
        LEFT JOIN asset_versions v ON v.version_id=a.current_version_id
       WHERE r.evidence_id=$1`, [id])).rows[0];
    if (!r) throw new Error(`研究が見つかりません：${id}`);
    if (r.retracted) throw new Error(`撤回の記録がある研究は使えません：${id}`);
    if (!r.asset_id || !['approved', 'published'].includes(r.editorial_status)) throw new Error(`研究の要約が人の承認を経ていません：${id}（${r.editorial_status ?? '要約なし'}）`);
    if (!r.pmid) throw new Error(`PMID のない研究は記事の受け渡しに使えません：${id}`);
    const outcomes = (await db.query(`
      SELECT name, comparison, population, timepoint, measure, value, ci_low, ci_high, ci_level, ci_sided, ci_lower_unbounded, ci_upper_unbounded, unit, n_intervention, n_control, adjusted, absolute_effect
        FROM outcomes WHERE evidence_id=$1 AND verified_by IS NOT NULL AND data_status='reported' ORDER BY outcome_id`, [id])).rows
      .map((o): ArticleInputOutcome => ({ ...o, value: num(o.value), ci_low: num(o.ci_low), ci_high: num(o.ci_high), ci_level: Number(o.ci_level) }));
    evidence.push({ evidence_id: r.evidence_id, pmid: r.pmid, doi: r.doi, title: r.title_original, pub_date: r.pub_date,
      summary: { asset_id: r.asset_id, status: r.editorial_status, version_no: Number(r.version_no), title: r.title, dek: r.dek, body: r.body }, outcomes });
  }
  return { schema_version: 'article-input/1', visibility: 'private_drafting', prepared_on: (opts.now ?? new Date()).toISOString().slice(0, 10), topic: opts.topic, audience,
    rules: 'docs/operations/drafting-brief.md の「記事」。数値は outcomes（人が照合済み）と承認済みの要約にあるものだけを使う', evidence };
}

export async function writeArticleInput(input: ArticleInput, outDir: string, repoRoot = process.cwd()): Promise<{ dir: string; files: string[] }> {
  const dir = assertPrivateOutDir(outDir, repoRoot);
  // 同じ日・同じテーマで別の研究の組を準備しても ID がぶつからないよう、研究の組から短い識別子を付ける
  const set = createHash('sha256').update([...input.evidence.map((e) => e.evidence_id)].sort().join(',')).digest('hex').slice(0, 8);
  const slug = `${input.topic}-draft-${input.prepared_on.replaceAll('-', '')}-${set}`;
  const manifest = [{
    asset_id: `${input.audience}-${slug}`, version: 1, audience: input.audience, language: 'ja', path: `articles/${input.audience}/${slug}.md`,
    evidence_ids: input.evidence.map((e) => `ev-${e.pmid}`), metadata_record_ids: input.evidence.map((e) => `pubmed:${e.pmid}`),
    review_state: 'needs_human_review', human_reviewer_id: null, rights: 'needs_review',
  }];
  const quality = { schema_version: 'work-quality/1', checked_on: input.prepared_on, review_kind: 'self_verification', not_human_medical_approval: true,
    evidence: input.evidence.map((e) => ({ evidence_id: `ev-${e.pmid}`, pmid: e.pmid, findings: [] })) };
  await mkdir(join(dir, 'articles', input.audience), { recursive: true });
  const files: [string, unknown][] = [['input.json', input], ['article-manifest.json', manifest], ['quality-review.json', quality]];
  for (const [name, v] of files) await writeFile(join(dir, name), JSON.stringify(v, null, 2) + '\n', 'utf8');
  return { dir, files: files.map(([n]) => n) };
}
