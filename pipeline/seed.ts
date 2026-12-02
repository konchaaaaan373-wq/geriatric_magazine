/**
 * 開発・試作用の初期データ投入（冪等）。
 * - 情報源80件（全件 enabled=false）
 * - PubMed 書誌の手動取得分と、Work が集めた20件の書誌（curated-bibliography：書誌とテーマだけ）を、本番と同じ収集経路（manual_import）で取り込む
 * - テーマの分類（data/seed/editorial.json）
 * - 訳題・テーマ解説・記事の AI 下書きは、非公開の受け渡し（Git 管理外の private-work-import/editorial-drafts.json）を指定したときだけ登録する
 *   （未監修の本文は公開リポジトリに置かない。ADR-0016）。人の承認はしない
 * レビュー担当者は登録しない。実在の担当者は本人が `review add-reviewer` で登録する。
 */
import { readFile } from 'node:fs/promises';
import type { Db } from './db.ts';
import { withTx } from './db.ts';
import { runIngestion } from './ingest.ts';
import { loadEsummaryFile } from './collect/esummary-file.ts';
import { metadataToRaw } from './collect/to-raw.ts';
import type { MetadataRecord } from './collect/types.ts';
import { createVersion, type BodySection } from './editorial.ts';
import { sha256 } from './hash.ts';
import { fileURLToPath } from 'node:url';

const SEED_DIR = fileURLToPath(new URL('../data/seed/', import.meta.url));

interface SourceSeed { source_id: string; name: string; country_region: string; source_type: string; priority: string; acquisition_gate: string; verification_level: string; terms_url: string | null; verified_at: string }
/** 訳題・テーマ解説・記事の AI 下書きの非公開の置き場（Git 管理外。ADR-0016） */
export const EDITORIAL_DRAFTS_FILE = fileURLToPath(new URL('../private-work-import/editorial-drafts.json', import.meta.url));

interface EditorialSeed {
  topics: { topic_id: string; name_ja: string; name_en: string; sort_order: number }[];
}
/** 2026-12-02 までの data/seed/editorial.json と同じ形（topics があっても読まない） */
interface EditorialDrafts {
  ai_run: { provider: string; model: string; purpose: string; note: string };
  title_translations: Record<string, string>;
  topic_pages: { asset_id: string; slug: string; topic_id: string; title: string; dek: string; body: BodySection[] }[];
  articles: { asset_id: string; slug: string; topic_id: string; status: 'draft' | 'in_review'; title: string; dek: string; body: BodySection[]; evidence_pmids: string[]; consult: string[] }[];
}

export async function seedAll(db: Db, opts: { log?: (s: string) => void; drafts?: string } = {}) {
  const log = opts.log ?? (() => undefined);
  const { sources } = JSON.parse(await readFile(SEED_DIR + 'sources.json', 'utf8')) as { sources: SourceSeed[] };
  const ed = JSON.parse(await readFile(SEED_DIR + 'editorial.json', 'utf8')) as EditorialSeed;

  await withTx(db, async (tx) => {
    for (const s of sources) {
      await tx.query(
        `INSERT INTO sources (source_id, name, country_region, source_type, priority, acquisition_gate, verification_level, terms_url, verified_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (source_id) DO NOTHING`,
        [s.source_id, s.name, s.country_region, s.source_type, s.priority, s.acquisition_gate, s.verification_level, s.terms_url, s.verified_at],
      );
      await tx.query(`INSERT INTO source_permissions (source_id, data_kind) VALUES ($1,'metadata') ON CONFLICT DO NOTHING`, [s.source_id]);
    }
    // 以下の初期値は、人が判断を記録した行（approved_by あり。npm run review -- permit-source）を上書きしない。
    // 種データの投入（db:seed・setup:local）は何度でも走るため、無条件に書くと人の判断が初期値に戻ってしまう。
    // DB-PUBMED の書誌：Phase 1 で「metadata_candidate_only」（識別子・書誌は出典付き保存候補）と整理済み。
    // 条件付き（conditional）であり、人の承認（approved_by）は未記録。抄録・AI処理は unknown のまま。
    await tx.query(
      `UPDATE source_permissions SET acquire='conditional', store='conditional', publish='conditional',
         evidence_url='https://www.ncbi.nlm.nih.gov/home/about/policies/'
       WHERE source_id='DB-PUBMED' AND data_kind='metadata' AND approved_by IS NULL`,
    );
    await tx.query(
      `INSERT INTO source_permissions (source_id, data_kind, acquire, store, ai_process, publish, evidence_url)
       VALUES ('DB-PUBMED','abstract','unknown','unknown','unknown','denied','https://www.ncbi.nlm.nih.gov/home/about/policies/')
       ON CONFLICT DO NOTHING`,
    );
    // J-STAGE API 由来は 24 時間を超えて保存しない
    await tx.query(
      `UPDATE source_permissions SET store='conditional', max_retention=interval '23 hours', evidence_url='https://www.jstage.jst.go.jp/static/pages/WebAPI/-char/ja'
       WHERE source_id='DB-JSTAGE' AND data_kind='metadata' AND approved_by IS NULL`,
    );
    for (const id of ['GL-MINDS', 'GL-NICE']) {
      await tx.query(`UPDATE source_permissions SET acquire='denied', store='denied', ai_process='denied', publish='denied' WHERE source_id=$1 AND approved_by IS NULL`, [id]);
    }
    for (const t of ed.topics) {
      await tx.query(`INSERT INTO topics (topic_id, name_ja, name_en, sort_order) VALUES ($1,$2,$3,$4) ON CONFLICT (topic_id) DO NOTHING`, [
        t.topic_id, t.name_ja, t.name_en, t.sort_order,
      ]);
    }
  });
  log(`sources: ${sources.length}, topics: ${ed.topics.length}`);

  const file = await loadEsummaryFile(SEED_DIR + 'pubmed-esummary-20261128.json');
  const already = await db.query(`SELECT 1 FROM ingestion_runs WHERE query_version = 'seed-20261128' AND status='succeeded'`);
  if (already.rowCount === 0) {
    const r = await runIngestion(db, {
      sourceId: file.sourceId,
      queryVersion: 'seed-20261128',
      window: { start: new Date('2021-01-01T00:00:00Z'), end: new Date(file.retrievedAt) },
      mode: 'manual_import',
      fetchRecords: async () => file.records,
    });
    log(`ingestion: ${JSON.stringify({ ...r, evidenceIds: r.evidenceIds.length })}`);
  }

  // 書誌だけ（研究の結果・要約・記事の下書きは非公開の受け渡し。ADR-0016）
  const bib = JSON.parse(await readFile(SEED_DIR + 'curated-bibliography-20261128.json', 'utf8')) as { records: { topics: string[]; metadata: MetadataRecord }[] };
  const bibDone = await db.query(`SELECT 1 FROM ingestion_runs WHERE query_version = 'seed-bibliography-20261128' AND status='succeeded'`);
  if (bibDone.rowCount === 0) {
    const raws = bib.records.map((x) => metadataToRaw(x.metadata, 'pubmed', x.topics));
    const retrieved = raws.map((x) => x.retrievedAt).sort();
    const r = await runIngestion(db, {
      sourceId: file.sourceId,
      queryVersion: 'seed-bibliography-20261128',
      window: { start: new Date(Date.parse(retrieved[0]!) - 86_400_000), end: new Date(retrieved.at(-1)!) },
      mode: 'manual_import',
      fetchRecords: async () => raws,
    });
    if (r.status !== 'succeeded') throw new Error(`bibliography seed failed: ${r.error ?? 'unknown'}`);
    log(`bibliography: ${JSON.stringify({ ...r, evidenceIds: r.evidenceIds.length })}`);
  }

  if (opts.drafts) await seedEditorialDrafts(db, opts.drafts, log);
}

/** 訳題・テーマ解説・記事の AI 下書き（非公開の受け渡し）を登録する。冪等。人の承認はしない */
export async function seedEditorialDrafts(db: Db, file: string, log: (s: string) => void = () => undefined): Promise<void> {
  const ed = JSON.parse(await readFile(file, 'utf8')) as EditorialDrafts;
  await withTx(db, async (tx) => {
    const existing = await tx.query(`SELECT ai_run_id FROM ai_runs WHERE note = $1`, [ed.ai_run.note]);
    let aiRunId = existing.rows[0]?.ai_run_id as number | undefined;
    if (!aiRunId) {
      const r = await tx.query(
        `INSERT INTO ai_runs (provider, model, purpose, input_hash, input_source_kinds, status, note) VALUES ($1,$2,$3,$4,$5,'manual_session',$6) RETURNING ai_run_id`,
        [ed.ai_run.provider, ed.ai_run.model, ed.ai_run.purpose, sha256(ed), ['metadata'], ed.ai_run.note],
      );
      aiRunId = r.rows[0].ai_run_id;
    }
    const pmidToId = new Map(
      (await tx.query(`SELECT value_normalized, evidence_id FROM identifiers WHERE id_type='pmid'`)).rows.map((r) => [r.value_normalized, r.evidence_id]),
    );
    for (const [pmid, text] of Object.entries(ed.title_translations)) {
      const id = pmidToId.get(pmid);
      if (!id) continue;
      await tx.query(
        `INSERT INTO record_translations (evidence_id, field, language, text, status, ai_run_id) VALUES ($1,'title','ja',$2,'ai_draft',$3) ON CONFLICT DO NOTHING`,
        [id, text, aiRunId],
      );
    }
    for (const p of ed.topic_pages) {
      const ins = await tx.query(
        `INSERT INTO editorial_assets (asset_id, asset_kind, audience, slug, topic_id) VALUES ($1,'topic_page','professional',$2,$3) ON CONFLICT DO NOTHING RETURNING asset_id`,
        [p.asset_id, p.slug, p.topic_id],
      );
      if (ins.rowCount) {
        await createVersion(tx, { assetId: p.asset_id, title: p.title, dek: p.dek, body: p.body, evidence: [], createdByKind: 'ai', aiRunId: aiRunId ?? null });
      }
    }
    for (const a of ed.articles) {
      const ins = await tx.query(
        `INSERT INTO editorial_assets (asset_id, asset_kind, audience, slug, topic_id) VALUES ($1,'article','public',$2,$3) ON CONFLICT DO NOTHING RETURNING asset_id`,
        [a.asset_id, a.slug, a.topic_id],
      );
      if (ins.rowCount) {
        const evidence = a.evidence_pmids.map((p) => pmidToId.get(p)).filter((x): x is string => !!x).map((evidenceId) => ({ evidenceId, role: 'context' as const }));
        await createVersion(tx, { assetId: a.asset_id, title: a.title, dek: a.dek, body: a.body, extra: { consult: a.consult }, evidence, createdByKind: 'ai', aiRunId: aiRunId ?? null });
        if (a.status === 'in_review') await tx.query(`UPDATE editorial_assets SET editorial_status='in_review' WHERE asset_id=$1`, [a.asset_id]);
      }
    }
  });
  log('editorial drafts seeded');
}
