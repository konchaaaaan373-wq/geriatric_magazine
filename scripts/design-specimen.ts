/** 表示試験専用の模式データ。DB・実研究・公開スナップショットには投入しない。 */
import type { AssetView, EvidenceView, FieldView, Snapshot, TopicView } from '../pipeline/snapshot-types.ts';
import type { ConceptContent } from '../pipeline/concept/content.ts';
import type { ReferenceCriterion } from '../pipeline/reference/types.ts';
import type { PerspectiveContent } from '../pipeline/perspective/content.ts';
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
    fields: {}, outcomes: [], assessments: [], summary: i === 0 ? { ...asset, asset_id: 'SPECIMEN-SUMMARY', asset_kind: 'evidence_summary', audience: 'professional', title: '表示確認用の要約', evidence_ids: ['SPECIMEN-001'],
      // 30秒サマリーの表示見本（模式の文。実在する研究の結論ではない）
      extra: { bottom_line: ['表示確認用の一言です。実在する研究の結論ではありません。', '2〜3行の枠に収まるか、行間と折り返しを確かめます。'], professions: ['care', 'physician', 'nursing', 'pharmacy', 'rehabilitation'] } } : null,
    related_articles: i === 0 ? [asset.asset_id] : [], integrity: [], retracted: false, notice_open: false,
    // 掲載日の表示見本（模式の日時）。出版日の順と食い違うように置き、「新しく掲載した研究」の並びを確かめる。後半は掲載の履歴なし
    listed_at: i < 8 ? `2026-11-${String(20 + ((i * 5) % 8)).padStart(2, '0')}T0${i}:30:00.000Z` : null,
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
  // テーマの比較表の表示見本（同じテーマの研究に、模式の対象者数・追跡期間・結果）。値は架空で、人の照合済みにはしない
  const mock = (value: string): FieldView => ({ value, data_status: 'not_verified', statement_kind: 'fact', derived_from: null, human_verified: false });
  for (const [i, n, f] of [[0, '模式 1,200（架空）', '模式 2年（架空）'], [3, '模式 86（架空）', null], [6, null, '模式 6か月（架空）']] as const) {
    const e = evidence[i]!;
    e.fields = { ...e.fields, ...(n ? { sample_size: mock(n) } : {}), ...(f ? { followup: mock(f) } : {}) };
  }
  evidence[3]!.outcomes = [{ ...evidence[0]!.outcomes[0]!, name: '模式値C（実在の研究結果ではありません）', value: 0.9, ci_low: 0.8, ci_high: 1.05 }];
  evidence.sort((a, b) => (b.pub_date?.iso ?? '').localeCompare(a.pub_date?.iso ?? '') || a.evidence_id.localeCompare(b.evidence_id));
  for (const t of topics) t.evidence_ids = evidence.filter((e) => e.topics.includes(t.topic_id)).map((e) => e.evidence_id);
  topics[0]!.article_ids = [asset.asset_id];
  topics[0]!.page = { ...asset, asset_id: 'SPECIMEN-TOPIC', asset_kind: 'topic_page', title: '表示確認用のテーマ解説', evidence_ids: ['SPECIMEN-001'] };
  // Reference（ADR-0013）の表示見本：模式クラスタ（catalog.ts の SPECIMEN_CLUSTER）だけ。実在の基準名・値を使わない
  const src = 'specimen-source';
  const cite = [{ source_id: src, locator: '模式位置' }];
  const crit = (id: string, edition: string, component: string, value: number, extra: Partial<ReferenceCriterion> = {}): ReferenceCriterion => ({
    id, edition, role: 'diagnostic_component', component, population: '模式集団（実在しない）', age: '模式年齢帯', sex: 'all', method: '模式測定法', normalization: '補正なし',
    comparator: '<', value, unit: '模式単位', source_id: src, locator: '模式表1', ai_check: 'primary_checked', note: '表示試験用。診断や判定には使えません。', ...extra,
  });
  const concept = (slug: string, title: string, dek: string, c: Partial<ConceptContent>): AssetView => ({
    asset_id: `concept-${slug}`, asset_kind: 'concept', audience: 'professional', slug, topic_id: null, title, dek, sections: [],
    extra: { concept: { taxonomy: 'concept', definition: { id: `${slug}-lead`, text: `${notice}このページは、定義から基準表と原典へ移動する表示を確かめるものです。`, citations: cite }, sections: [], timeline: [], criteria: [], review_questions: [], related: [], ...c } satisfies ConceptContent, source_keys: [src] },
    evidence_ids: [], editorial_status: 'draft', human_approved: false, version_no: 1, created_by_kind: 'ai', updated_at: updated, hold_reason: null,
  });
  const concepts: AssetView[] = [
    concept('specimen', '表示見本：概念のページ', '概念ページの表示見本です。医学的な定義ではありません。', {
      sections: [{ id: 'specimen-s1', heading: '表示見本：見出しと段落', paragraphs: [{ id: 'specimen-p1', text: '長い日本語の見出し、本文、原典への近道を、狭い画面でも確認します。', citations: cite }] }],
      timeline: [{ id: 'specimen-t1', year: '模式年', text: 'この年表は表示確認専用です。', citations: cite }],
    }),
    concept('specimen-criteria-2', '表示見本：模式基準 第2版', '基準ページの表示見本です。値は医学的な意味を持ちません。', {
      taxonomy: 'diagnostic_criteria', criteria_coverage: 'complete',
      criteria: [
        crit('sp2-a', '模式基準 第2版', '模式の測定項目A', 11, { sex: 'male' }),
        crit('sp2-b', '模式基準 第2版', '模式の測定項目A', 9, { sex: 'female' }),
        crit('sp2-c', '模式基準 第2版', '模式の測定項目B（とても長い名前の折り返しを確かめる）', 5, { comparator: '<=', age: '模式年齢帯（拡張）', align_key: 'specimen-b' }),
        crit('sp2-d', '模式基準 第2版', '模式の測定項目C', 3, { role: 'case_finding', comparator: null, align_key: 'specimen-c' }),
        crit('sp2-f', '模式基準 第2版', '模式の測定項目E（表記の違いを確かめる）', 4),
      ],
    }),
    concept('specimen-criteria-1', '表示見本：模式基準 第1版', '旧版の基準ページの表示見本です。値は医学的な意味を持ちません。', {
      taxonomy: 'diagnostic_criteria', criteria_coverage: 'complete',
      criteria: [
        crit('sp1-a', '模式基準 第1版', '模式の測定項目A', 10, { sex: 'male' }),
        crit('sp1-b', '模式基準 第1版', '模式の測定項目A', 9, { sex: 'female' }),
        crit('sp1-e', '模式基準 第1版', '模式の測定項目D（第2版で削除）', 2, { align_key: 'specimen-d' }),
        crit('sp1-f', '模式基準 第1版', '模式の測定項目E（表記違い）', 4),
      ],
    }),
    concept('specimen-comparison', '表示見本：第2版と第1版の比較', '比較ページの表示見本です。値は医学的な意味を持ちません。', {}),
  ];
  const concept_sources: Snapshot['concept_sources'] = [{ source_key: src, title: '表示試験用の模式出典（実在の文献ではありません）', url: 'https://example.org/reference-specimen', doi: null, pmid: null, kind: 'original', edition: '模式版', scope: 'official_document', rights_decision: 'pending' }];
  const perspective: PerspectiveContent = {
    format: 'critical_review', byline: { kind: 'editorial_board', authors: [] },
    subject: { reference_pages: ['specimen-criteria-2', 'specimen-comparison'], criteria_sets: ['specimen-a-2'], evidence_ids: [] },
    questions: ['模式の論点：新しい版の変更は妥当か', '模式の論点：どのような検証が必要か'],
    sections: [
      { id: 'pv-1', heading: '表示見本：基準の記載と解釈', statements: [
        { id: 'pv-1a', kind: 'guideline_statement', text: '模式文：基準の記載を要約した文です。', citations: [{ kind: 'reference_source', ref: src, locator: '模式位置' }] },
        { id: 'pv-1b', kind: 'editorial_interpretation', text: '模式文：編集部の解釈を表す文です。長い文の折り返しとラベルの表示を確かめます。', citations: [] },
      ] },
      { id: 'pv-2', heading: '表示見本：異なる立場', statements: [{ id: 'pv-2a', kind: 'hypothesis', text: '模式文：検証が必要な仮説を表す文です。', citations: [] }] },
    ],
    counterpoint_sections: ['pv-2'], coi_statement: '表示見本：申告すべき利益相反はありません。',
  };
  const perspectives: AssetView[] = [{
    asset_id: 'perspective-specimen-review', asset_kind: 'perspective', audience: 'professional', slug: 'specimen-review', topic_id: null,
    title: '表示見本：新しい版をどう読むか', dek: '論説ページの表示見本です。実在の論説・専門家の意見ではありません。', sections: [],
    extra: { perspective, source_keys: [src] }, evidence_ids: [], editorial_status: 'draft', human_approved: false, version_no: 1, created_by_kind: 'ai', updated_at: updated, hold_reason: null,
  }];
  const body = { evidence, topics, articles: [asset], concepts, concept_sources, perspectives, internal: { review_queue: [], ingestion_runs: [], source_state: [], sources: [], integrity_events: [], identity_conflicts: 0, ai_runs: [] } };
  return { meta: { schema_version: 1, channel: 'preview', generated_at: updated, content_hash: sha256(body), counts: { evidence: evidence.length, topics: topics.length, articles: 1, concepts: concepts.length, perspectives: perspectives.length }, source: 'fixture' }, ...body };
}
