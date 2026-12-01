/**
 * 記事候補の一覧（バックログ④）。テーマごとに、まだどの記事（article）にも根拠として使われていない研究を、
 * 監修の進み具合（要約の承認・数値の照合）と新しさの順に並べる。DB を読むだけで、文章は作らない。
 *
 *   npm run candidates [-- --limit 10]
 */
import type { Db } from './db.ts';

export interface Candidate {
  topic_id: string; topic: string; evidence_id: string; title: string; pub_date: string | null;
  summary_status: string | null; outcomes: number; outcomes_verified: number;
}

export async function articleCandidates(db: Db, limit = 10): Promise<Candidate[]> {
  const r = await db.query<Candidate>(`
    WITH cited AS (
      SELECT DISTINCT e.evidence_id FROM asset_version_evidence e
        JOIN asset_versions v ON v.version_id = e.version_id JOIN editorial_assets a ON a.asset_id = v.asset_id
       WHERE a.asset_kind = 'article' AND a.editorial_status NOT IN ('excluded','archived')
    ), base AS (
      SELECT t.topic_id, tp.name_ja AS topic, r.evidence_id, COALESCE(tr.text, r.title_original) AS title, r.pub_date::text AS pub_date,
             (SELECT a.editorial_status FROM editorial_assets a WHERE a.primary_evidence_id = r.evidence_id AND a.asset_kind = 'evidence_summary' LIMIT 1) AS summary_status,
             (SELECT count(*) FROM outcomes o WHERE o.evidence_id = r.evidence_id)::int AS outcomes,
             (SELECT count(*) FROM outcomes o WHERE o.evidence_id = r.evidence_id AND o.verified_by IS NOT NULL)::int AS outcomes_verified
        FROM record_topics t JOIN records r ON r.evidence_id = t.evidence_id JOIN topics tp ON tp.topic_id = t.topic_id
        LEFT JOIN record_translations tr ON tr.evidence_id = r.evidence_id AND tr.field = 'title' AND tr.language = 'ja'
       WHERE r.evidence_id NOT IN (SELECT evidence_id FROM cited)
         AND NOT EXISTS (SELECT 1 FROM retracted_evidence x WHERE x.evidence_id = r.evidence_id)
    ), ranked AS (
      SELECT *, row_number() OVER (PARTITION BY topic_id ORDER BY (summary_status IN ('approved','published')) DESC NULLS LAST,
             outcomes_verified DESC, pub_date DESC NULLS LAST, evidence_id) AS n FROM base
    )
    SELECT topic_id, topic, evidence_id, title, pub_date, summary_status, outcomes, outcomes_verified FROM ranked WHERE n <= $1
     ORDER BY topic_id, n`, [limit]);
  return r.rows;
}

export function formatCandidates(rows: Candidate[]): string {
  const out: string[] = [];
  let cur = '';
  for (const c of rows) {
    if (c.topic_id !== cur) { cur = c.topic_id; out.push(`\n■ ${c.topic}（${c.topic_id}）`); }
    const state = c.summary_status === 'approved' || c.summary_status === 'published' ? '要約承認済み' : c.summary_status ? '要約は監修前' : '要約なし';
    out.push(`  ${c.evidence_id}  ${(c.pub_date ?? '').slice(0, 7).padEnd(7)}  ${state}・数値 ${c.outcomes_verified}/${c.outcomes}  ${c.title.slice(0, 60)}`);
  }
  return out.join('\n').trim() || 'まだどの記事にも使われていない研究はありません。';
}
