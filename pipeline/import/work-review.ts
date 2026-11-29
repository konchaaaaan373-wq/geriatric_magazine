/**
 * Work の記事下書き（data/work-import/articles）と自己検証記録（data/work-import/quality-review.json）を、
 * 監修作業台で扱える形で共通DBに入れる。
 *
 * - 記事は AI 下書きの article 資産として入れる（created_by_kind='ai'、未承認）。人が作った現行版は上書きしない。
 * - 自己検証の指摘（findings）は未確認事項（review_issues, origin=work_quality_review）として入れる。
 *   Work の自己検証は人の医学監修ではない（not_human_medical_approval: true）。指摘は公開前に人が解決するまで重大扱い。
 * - 冪等。同じファイルを何度入れても件数は変わらない。閉じた未確認事項を開き直さない。
 */
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { Db, Tx } from '../db.ts';
import { audit, withTx } from '../db.ts';
import { createVersion, versionHash, type BodySection, type VersionInput } from '../editorial.ts';
import { sha256 } from '../hash.ts';
import { WORK_IMPORT_DIR } from './work-clinical.ts';

export const ARTICLE_TAG = 'work-articles/1';

interface ManifestEntry { asset_id: string; audience: 'clinician' | 'public'; path: string; evidence_ids: string[] }
interface Finding { id: string; pmid?: string; severity: string; source_urls?: string[]; locator?: string; observation: string; action: string }
interface QualityReview {
  schema_version: string;
  not_human_medical_approval: boolean;
  evidence: { evidence_id: string; pmid: string; findings: Finding[] }[];
}

export interface ParsedArticle {
  title: string;
  sections: BodySection[];
  /** 本文の段落（出典リストを除く）。[n] は出典リストの n 番目 */
  paragraphs: { text: string; refs: number[]; section: string }[];
  /** 出典リスト n 番目 → PMID */
  references: (string | null)[];
}

/** markdown のリンク・強調を平文にする（表示側は平文で描くため）。URL は括弧で残す */
function plain(s: string): string {
  return s.replace(/\*\*(.+?)\*\*/g, '$1').replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1（$2）').trim();
}

export function parseWorkArticle(md: string): ParsedArticle {
  const body = md.replace(/^---\n[\s\S]*?\n---\n/, '');
  const lines = body.split('\n');
  let title = '';
  const sections: { heading: string; lines: string[] }[] = [{ heading: '', lines: [] }];
  for (const line of lines) {
    if (line.startsWith('# ')) title = line.slice(2).trim();
    else if (line.startsWith('## ')) sections.push({ heading: line.slice(3).trim(), lines: [] });
    else sections.at(-1)!.lines.push(line);
  }
  if (!title) throw new Error('article has no H1 title');
  const references: (string | null)[] = [];
  const paragraphs: ParsedArticle['paragraphs'] = [];
  const out: BodySection[] = [];
  for (const s of sections) {
    const blocks = s.lines.join('\n').split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
    if (blocks.length === 0) continue;
    if (s.heading === '出典') {
      const items = blocks.flatMap((b) => b.split('\n')).filter((l) => /^\d+\.\s/.test(l));
      for (const it of items) references.push(it.match(/pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)/)?.[1] ?? null);
      out.push({ heading: s.heading, blocks: [{ type: 'list', items: items.map((l) => plain(l.replace(/^\d+\.\s*/, ''))) }] });
      continue;
    }
    const texts = blocks.map((b) => plain(b.replace(/\n/g, '')));
    for (const t of texts) paragraphs.push({ text: t, refs: [...t.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])), section: s.heading });
    out.push({ heading: s.heading, blocks: [{ type: 'paragraphs', text: texts }] });
  }
  return { title, sections: out, paragraphs, references };
}

async function pmidMap(db: Db | Tx): Promise<Map<string, string>> {
  const r = await db.query<{ value_normalized: string; evidence_id: string }>(`SELECT value_normalized, evidence_id FROM identifiers WHERE id_type='pmid'`);
  return new Map(r.rows.map((x) => [x.value_normalized, x.evidence_id]));
}

async function ensureArticleAiRun(tx: Tx, hash: string): Promise<number> {
  const note = `${ARTICLE_TAG} import (article drafts by the Work collaborator; model id not recorded)`;
  const found = await tx.query<{ ai_run_id: string }>(`SELECT ai_run_id FROM ai_runs WHERE input_hash=$1 AND note=$2`, [hash, note]);
  if (found.rows[0]) return Number(found.rows[0].ai_run_id);
  const r = await tx.query<{ ai_run_id: string }>(
    `INSERT INTO ai_runs (provider, model, purpose, input_hash, input_source_kinds, status, note)
     VALUES ('work-session', 'not_recorded', 'draft_article', $1, $2, 'manual_session', $3) RETURNING ai_run_id`,
    [hash, ['metadata', 'abstract'], note]);
  return Number(r.rows[0]!.ai_run_id);
}

export interface WorkReviewImportResult { articles: number; articleVersions: number; issues: number; issuesSkippedClosed: number }

export async function importWorkArticles(db: Db, dir = WORK_IMPORT_DIR, actor = 'pipeline'): Promise<{ articles: number; articleVersions: number }> {
  const manifest = JSON.parse(await readFile(join(dir, 'article-manifest.json'), 'utf8')) as ManifestEntry[];
  const parsed = await Promise.all(manifest.map(async (m) => ({ m, md: await readFile(join(dir, m.path), 'utf8') })));
  return withTx(db, async (tx) => {
    const aiRunId = await ensureArticleAiRun(tx, sha256(parsed.map((p) => p.md)));
    const pmids = await pmidMap(tx);
    let versions = 0;
    for (const { m, md } of parsed) {
      const a = parseWorkArticle(md);
      const evidenceIds = m.evidence_ids.map((e) => pmids.get(e.replace(/^ev-/, '')));
      if (evidenceIds.some((x) => !x)) throw new Error(`${m.asset_id}: evidence ${m.evidence_ids.join(',')} not all imported`);
      const topic = (await tx.query<{ topic_id: string }>(`SELECT topic_id FROM record_topics WHERE evidence_id=$1 ORDER BY topic_id LIMIT 1`, [evidenceIds[0]])).rows[0]?.topic_id ?? null;
      const v: VersionInput = {
        assetId: m.asset_id,
        title: a.title,
        dek: null,
        body: a.sections,
        extra: { origin: ARTICLE_TAG },
        evidence: [...new Set(evidenceIds as string[])].map((evidenceId) => ({ evidenceId, role: 'supports' as const })),
        createdByKind: 'ai',
        aiRunId,
      };
      const cur = await tx.query<{ created_by_kind: string | null; content_hash: string | null }>(
        `SELECT v.created_by_kind, v.content_hash FROM editorial_assets a LEFT JOIN asset_versions v ON v.version_id = a.current_version_id WHERE a.asset_id=$1`, [m.asset_id]);
      if (cur.rowCount === 0) {
        await tx.query(`INSERT INTO editorial_assets (asset_id, asset_kind, audience, slug, topic_id) VALUES ($1,'article',$2,$3,$4)`,
          [m.asset_id, m.audience === 'clinician' ? 'professional' : 'public', basename(m.path, '.md'), topic]);
      } else if (cur.rows[0]!.created_by_kind === 'human' || cur.rows[0]!.content_hash === versionHash(v)) {
        continue;
      }
      await createVersion(tx, v);
      versions++;
    }
    await audit(tx, actor, 'work_articles_import', null, { articles: manifest.length, versions });
    return { articles: manifest.length, articleVersions: versions };
  });
}

export async function importWorkQualityReview(db: Db, dir = WORK_IMPORT_DIR, actor = 'pipeline'): Promise<{ issues: number; issuesSkippedClosed: number }> {
  const q = JSON.parse(await readFile(join(dir, 'quality-review.json'), 'utf8')) as QualityReview;
  if (q.schema_version !== 'work-quality/1') throw new Error(`unsupported quality review schema ${q.schema_version}`);
  if (q.not_human_medical_approval !== true) throw new Error('Work quality review must declare not_human_medical_approval: true');
  return withTx(db, async (tx) => {
    const pmids = await pmidMap(tx);
    let issues = 0;
    let skipped = 0;
    for (const e of q.evidence) {
      for (const f of e.findings) {
        const pmid = f.pmid ?? e.pmid; // 指摘に PMID がなければ、属する研究の PMID
        const evidenceId = pmids.get(pmid);
        if (!evidenceId) throw new Error(`finding ${f.id}: PMID ${pmid} not imported`);
        const r = await tx.query(
          `INSERT INTO review_issues (issue_key, evidence_id, severity, category, summary, detail, source_urls, locator, origin)
           VALUES ($1,$2,'blocking',$3,$4,$5,$6,$7,'work_quality_review')
           ON CONFLICT (issue_key) DO UPDATE SET summary=EXCLUDED.summary, detail=EXCLUDED.detail, source_urls=EXCLUDED.source_urls,
             locator=EXCLUDED.locator, category=EXCLUDED.category
           WHERE review_issues.status = 'open'`,
          [`work-quality:${f.id}`, evidenceId, f.severity, f.action, f.observation, f.source_urls ?? [], f.locator ?? null]);
        if (r.rowCount) issues++; else skipped++;
      }
    }
    await audit(tx, actor, 'work_quality_review_import', null, { issues, skipped });
    return { issues, issuesSkippedClosed: skipped };
  });
}

export async function importWorkReview(db: Db, dir = WORK_IMPORT_DIR, actor = 'pipeline'): Promise<WorkReviewImportResult> {
  const a = await importWorkArticles(db, dir, actor);
  const q = await importWorkQualityReview(db, dir, actor);
  return { ...a, ...q };
}
