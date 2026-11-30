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
  // 数値の可読性を実コンポーネントで確認する。医学データ・人の照合済み表示は作らない。
  evidence[0]!.outcomes = [
    { name: '模式値A（実在の研究結果ではありません）', comparison: '表示見本AとB', population: '対象欄の表示見本', timepoint: '時点欄の表示見本', measure: 'RR', value: 1, ci_low: 0.9, ci_high: 1.2, ci_level: 0.95, ci_sided: 'two_sided', ci_lower_unbounded: false, ci_upper_unbounded: false, unit: null, absolute_effect: null, adjusted: null, data_status: 'not_verified', human_verified: false, locator: null },
    { name: '模式値B（片側区間の表示見本）', comparison: '表示見本AとB', population: null, timepoint: null, measure: 'RR', value: 0.8, ci_low: 0.7, ci_high: null, ci_level: 0.975, ci_sided: 'lower_one_sided', ci_lower_unbounded: false, ci_upper_unbounded: true, unit: null, absolute_effect: null, adjusted: null, data_status: 'not_verified', human_verified: false, locator: null },
  ];
  evidence[0]!.fields = {
    question: { value: '模式文：何を比較したかを説明する文章が入ります。実在する研究の問いではありません。', data_status: 'not_verified', statement_kind: 'fact', derived_from: null, human_verified: false },
    population: { value: '模式文：対象集団、年齢、生活機能、併存疾患などの記述を入れたときの折り返しを確かめます。実際の対象者は存在しません。', data_status: 'not_verified', statement_kind: 'fact', derived_from: null, human_verified: false },
    limitations: { value: ['模式文：分かったことの範囲を説明する文章の表示を確かめます。', '模式文：確認できなかった点を説明する文章の表示を確かめます。'], data_status: 'not_verified', statement_kind: 'interpretation', derived_from: null, human_verified: false },
  };
  evidence.sort((a, b) => (b.pub_date?.iso ?? '').localeCompare(a.pub_date?.iso ?? '') || a.evidence_id.localeCompare(b.evidence_id));
  for (const t of topics) t.evidence_ids = evidence.filter((e) => e.topics.includes(t.topic_id)).map((e) => e.evidence_id);
  topics[0]!.article_ids = [asset.asset_id];
  topics[0]!.page = { ...asset, asset_id: 'SPECIMEN-TOPIC', asset_kind: 'topic_page', title: '表示確認用のテーマ解説', evidence_ids: ['SPECIMEN-001'] };
  const body = { evidence, topics, articles: [asset], concepts: [], concept_sources: [], internal: { review_queue: [], ingestion_runs: [], source_state: [], sources: [], integrity_events: [], identity_conflicts: 0, ai_runs: [] } };
  return { meta: { schema_version: 1, channel: 'preview', generated_at: updated, content_hash: sha256(body), counts: { evidence: evidence.length, topics: topics.length, articles: 1 }, source: 'fixture' }, ...body };
}
