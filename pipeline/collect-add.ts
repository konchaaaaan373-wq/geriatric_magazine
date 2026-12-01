/**
 * 重要な研究を PMID で追加する（バックログ④：収集の効率化）。本人がその場で行う取り込み（manual_import）で、定期実行ではない。
 *
 *   npm run add:pmid -- --topic frailty --live 35521829 39964054
 *
 * - PubMed の EFetch は抄録を含むため、抄録の取得許可（人が記録した source_permissions DB-PUBMED/abstract）が必要
 * - ネットワークへの接続は、本人が --live を付けたときの1回だけ（MetadataHttp の one-shot live）
 * - 取り込んだ研究の書誌カードを作り、確認待ちに置く（承認・公開は人。ADR-0015）。抄録は保存しない
 */
import type { Db } from './db.ts';
import { runIngestion, type IngestResult } from './ingest.ts';
import { MetadataHttp } from './collect/http.ts';
import { Pubmed } from './collect/pubmed.ts';
import { metadataToRaw } from './collect/to-raw.ts';
import { PUBMED_SOURCE_ID } from './collect/vocab.ts';
import { pubmedAbstractAcquisitionPermitted } from './daily.ts';
import { syncEvidenceCards, type CardSyncResult } from './evidence-card.ts';

export async function addByPmid(db: Db, pmids: string[], opts: { topics: string[]; live?: boolean; http?: MetadataHttp; actor?: string }):
  Promise<{ ingestion: IngestResult; cards: CardSyncResult }> {
  const ids = [...new Set(pmids.map((p) => p.trim()).filter(Boolean))];
  if (!ids.length) throw new Error('PMID を1つ以上指定してください');
  if (ids.some((p) => !/^\d{1,9}$/.test(p))) throw new Error(`PMID は数字だけです：${ids.filter((p) => !/^\d{1,9}$/.test(p)).join(', ')}`);
  if (!opts.topics.length) throw new Error('テーマ（--topic）を1つ以上指定してください');
  const known = new Set((await db.query<{ topic_id: string }>(`SELECT topic_id FROM topics`)).rows.map((t) => t.topic_id));
  const unknown = opts.topics.filter((t) => !known.has(t));
  if (unknown.length) throw new Error(`不明なテーマ：${unknown.join(', ')}（登録済み：${[...known].join(', ')}）`);
  if (!(await pubmedAbstractAcquisitionPermitted(db))) {
    throw new Error('PubMed の EFetch は抄録を含むため、抄録の取得許可の記録が必要です（npm run review -- permit-source DB-PUBMED abstract …）');
  }
  const http = opts.http ?? new MetadataHttp({ live: opts.live === true, allowedSources: ['pubmed'] });
  const client = new Pubmed(http, { abstractAcquisitionPermitted: true });
  const now = new Date();
  const ingestion = await runIngestion(db, {
    sourceId: PUBMED_SOURCE_ID, queryVersion: 'manual-pmid-v1', window: { start: new Date(now.getTime() - 1000), end: now }, mode: 'manual_import', // 期間は記録のため（終わりは始まりより後）
    fetchRecords: async () => (await client.fetchIds(ids)).records.map((r) => metadataToRaw(r, 'pubmed', opts.topics)),
  });
  const cards = await syncEvidenceCards(db, opts.actor ?? 'add-pmid');
  return { ingestion, cards };
}
