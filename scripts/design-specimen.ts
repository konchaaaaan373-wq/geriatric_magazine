/** 表示試験専用の模式データ。DB・実研究・公開スナップショットには投入しない。 */
import type { AssetView, EvidenceView, Snapshot, TopicView } from '../pipeline/snapshot-types.ts';
import { sha256 } from '../pipeline/hash.ts';

export function designSpecimen(): Snapshot {
  const updated = '2026-11-29T00:00:00.000Z';
  const notice = '表示確認用の模式データです。実在する研究や研究結果ではありません。';
  const asset: AssetView = {
    asset_id: 'SPECIMEN-ARTICLE', asset_kind: 'article', audience: 'public', slug: 'layout-reading', topic_id: 'cga',
    title: '表示確認用：研究を読むとき、どこを確かめるか',
    dek: '見出し・本文・参照先の読みやすさを確認するための模式記事です。医療情報としては使えません。',
    sections: [
      { heading: '最初に、研究の問いを確かめる', blocks: [{ type: 'paragraphs', text: [notice, 'ここには生活の場面から始まる導入が入ります。長い見出しの折り返しと、本文を続けて読むときの行間を確かめます。特定の病気や治療について述べる文章ではありません。'] }] },
      { heading: '分かったことと、まだ分からないこと', blocks: [{ type: 'paragraphs', text: ['研究で確認された範囲と、そこから考えられることは区別して記します。この段落は、読み幅と文章のまとまりを確認するための文です。'] }, { type: 'list', items: ['対象・方法・結果を確かめるための項目が入ります。', '確認できなかった点や限界を示す項目が入ります。'] }] },
      { heading: '出典をたどる', blocks: [{ type: 'paragraphs', text: ['ページ下部から研究の詳細へ進み、原著の書誌情報をたどる導線を確認します。ここにある参照先も模式データで、実在論文の引用ではありません。'] }] },
    ],
    extra: {}, evidence_ids: ['SPECIMEN-001'], editorial_status: 'draft', human_approved: false, version_no: 1, created_by_kind: 'ai', updated_at: updated, hold_reason: '表示試験専用・実在研究ではない',
  };
  const topics: TopicView[] = [
    { topic_id: 'cga', name_ja: '高齢者総合機能評価（CGA）', name_en: 'Comprehensive geriatric assessment', sort_order: 1, page: null, evidence_ids: [], article_ids: [] },
    { topic_id: 'frailty', name_ja: 'フレイル・生活機能', name_en: 'Frailty and function', sort_order: 2, page: null, evidence_ids: [], article_ids: [] },
    { topic_id: 'polypharmacy', name_ja: 'ポリファーマシー', name_en: 'Polypharmacy', sort_order: 3, page: null, evidence_ids: [], article_ids: [] },
  ];
  const evidence: EvidenceView[] = Array.from({ length: 12 }, (_, i) => ({
    evidence_id: `SPECIMEN-${String(i + 1).padStart(3, '0')}`, document_type: 'other',
    design: { code: i % 2 ? 'cohort' : 'rct', label_ja: `${i % 2 ? 'コホート' : '比較試験'}の表示見本`, basis: '模式・実在しない' },
    title_original: 'Layout specimen: this is not a research report', title_ja: { text: `表示確認用${i + 1}：${['診療と暮らしをつなぐ長い日本語見出しの折り返しを確かめる', '短い見出しの表示を確かめる', '研究の対象と確認範囲を一覧からたどる'][i % 3]}`, status: 'ai_draft' },
    journal: '表示確認用（実在の学術誌ではありません）', journal_abbr: '模式書誌', volume: null, issue: null, pages: null,
    authors: [], author_count: null, pub_date: { iso: `2026-${String((i % 9) + 1).padStart(2, '0')}`, precision: 'month' }, epub_date: null,
    languages: i % 3 ? ['en'] : ['ja'], publication_types: [], identifiers: [], topics: [topics[i % 3]!.topic_id],
    fields: {}, outcomes: [], assessments: [], summary: i === 0 ? { ...asset, asset_id: 'SPECIMEN-SUMMARY', asset_kind: 'evidence_summary', audience: 'professional', title: '表示確認用の要約', evidence_ids: ['SPECIMEN-001'] } : null,
    related_articles: i === 0 ? [asset.asset_id] : [], integrity: [], retracted: false, notice_open: false,
    source_id: 'DESIGN-SPECIMEN-ONLY', retrieved_at: updated, record_version_hash: sha256(`specimen-${i}`),
  }));
  for (const t of topics) t.evidence_ids = evidence.filter((e) => e.topics.includes(t.topic_id)).map((e) => e.evidence_id);
  topics[0]!.article_ids = [asset.asset_id];
  topics[0]!.page = { ...asset, asset_id: 'SPECIMEN-TOPIC', asset_kind: 'topic_page', title: '表示確認用のテーマ解説', evidence_ids: ['SPECIMEN-001'] };
  const body = { evidence, topics, articles: [asset], internal: { review_queue: [], ingestion_runs: [], source_state: [], sources: [], integrity_events: [], identity_conflicts: 0, ai_runs: [] } };
  return { meta: { schema_version: 1, channel: 'preview', generated_at: updated, content_hash: sha256(body), counts: { evidence: evidence.length, topics: topics.length, articles: 1 }, source: 'fixture' }, ...body };
}
