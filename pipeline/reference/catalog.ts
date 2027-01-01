/**
 * Reference（基本概念・診断基準）のクラスタ目録（ADR-0013）。
 *
 * ここに置くのは、恒久URL・ページの種類・検索意図・版の前後関係といった「目次と書誌の情報」だけ。
 * 定義・閾値・本文などの医学的内容は置かない。本文は正本DBの concept 資産の版から、
 * 人の項目照合・原典の利用判断・承認を経たものだけがスナップショットに入る（ADR-0012）。
 *
 * - 1つのクラスタ（例：サルコペニア）は複数のページを持つ。ページは検索意図と情報価値ごとに独立させる
 *   （概念、版別の診断基準、版の比較、スクリーニング、測定方法、概念の変遷など）。
 * - 版別の基準ページは「基準セット」（例：AWGS 2025）に対応する。基準の値は基準ページの版にだけ置き、
 *   比較ページ・概要ページ・図は、公開中の基準ページの値から導出する（同じ値を二重に持たない）。
 * - 旧版は削除しない。新版から旧版へ、旧版から新版へ必ずリンクする。
 *
 * page.id は concept 資産の slug（受け渡し work-reference/1 のページID）と同じ。資産ID は `concept-${id}`。
 */

export type ReferencePageType =
  | 'overview'      // 〜とは（定義・概念・全体像）
  | 'criteria'      // 版別の診断基準（基準セット1つ）
  | 'comparison'    // 版・基準の比較（導出した比較表＋編集部の解説）
  | 'screening'     // スクリーニング・症例発見
  | 'measurement'   // 測定・評価方法
  | 'assessment'    // 評価尺度（1つの尺度）
  | 'history';      // 概念・定義の変遷

export const PAGE_TYPE_LABEL: Record<ReferencePageType, string> = {
  overview: '概念',
  criteria: '基準・分類', // 個々のページの表示は criteria_kind（pageTypeLabel）
  comparison: '比較',
  screening: 'スクリーニング',
  measurement: '評価方法',
  assessment: '評価尺度',
  history: '変遷',
};

/**
 * 基準ページ（type='criteria'）の用途（UI-07）。版別の「基準」には、診断のほかに食形態の分類・処方の適正化・リスクの層別化などがあり、
 * 一律に「診断基準」と表示すると用途を取り違えさせる。原典の表題・発行主体の説明という書誌上の事実で決める（医学的内容ではない）。
 * 2026-12-02 の割当は基準名から判断したもので、各原典での確認は未検証（docs/status.md の未検証の一覧）。
 */
export type CriteriaKind = 'diagnostic' | 'diet_texture' | 'prescribing' | 'risk_stratification' | 'guideline' | 'assessment_method';

export const CRITERIA_KIND_LABEL: Record<CriteriaKind, string> = {
  diagnostic: '診断基準',
  diet_texture: '食形態分類',
  prescribing: '処方適正化基準',
  risk_stratification: 'リスク層別化',
  guideline: '診療ガイドライン',
  assessment_method: '評価ツール',
};

/** 一覧・ページの種別表示。基準ページは用途で表示し、他は種類で表示する */
export function pageTypeLabel(page: Pick<CatalogPage, 'type' | 'criteria_kind'>): string {
  return page.type === 'criteria' && page.criteria_kind ? CRITERIA_KIND_LABEL[page.criteria_kind] : PAGE_TYPE_LABEL[page.type];
}

/** 基準セット（例：AWGS 2025）。書誌上の事実（発行主体・年・版の前後）だけを持つ */
export interface CriteriaSet {
  key: string;            // 例 'awgs-2025'。不変
  family: string;         // 版の系列。例 'awgs'。同じ系列の中で新旧をたどる
  label: string;          // 表示名。例 'AWGS 2025'
  year: number;           // 基準の名称上の年（原著の刊行年と異なる場合は note に書く）
  issuer: string;         // 発行主体（日本語）
  issuer_en: string;
  region: 'asia' | 'europe' | 'japan' | 'international' | 'north_america';
  /** 同じ系列で直前の版（ない場合は null） */
  predecessor: string | null;
  /** 受け渡し（work-reference/1）の criteria[].edition の表記。ここに挙げた表記の基準行だけをこの基準セットの行として扱う */
  edition_labels: string[];
  note?: string;
}

export interface CatalogPage {
  id: string;                 // concept 資産の slug。不変
  type: ReferencePageType;
  /** URL：/reference/{cluster}/ または /reference/{cluster}/{segment}/。overview は segment なし */
  segment: string | null;
  title: string;              // ページの見出し（検索で使われる語を含める）
  /** 主な検索意図（編集上の設計メモ。表示はしない） */
  intent: string;
  criteria_set?: string;      // type='criteria'
  /** type='criteria' の用途（必須。試験で確認） */
  criteria_kind?: CriteriaKind;
  compares?: string[];        // type='comparison'：比較する基準セット（並び順＝列の順）
  /** 公開の優先度（小さいほど先に制作・監修） */
  priority: 1 | 2 | 3;
}

export interface ReferenceCluster {
  id: string;                 // URL の {cluster}。不変
  name: string;
  name_en: string;
  /** 一覧に出す短い説明（医学的主張を含まない） */
  scope: string;
  /** 研究（evidence）・テーマ解説との対応。record_topics の topic_id */
  topic_ids: string[];
  criteria_sets: CriteriaSet[];
  pages: CatalogPage[];
  /** 制作の段階。active＝ページ制作中、planned＝目次のみ（公開版の一覧には「準備中」とだけ出す） */
  stage: 'active' | 'planned';
  /**
   * トップの「基本概念・基準を引く」で名前に添える、代表的な基準・評価法の名前（辞書として引けることを示す補足）。
   * この領域の目録（ページの題・基準の版名）に現れる名前だけを書く（tests/unit/reference-cluster.test.ts が確かめる）。
   * 医学的な主張や値は書かない。2〜3個まで。準備中（planned）の領域には付けない（公開版は名前と状態だけ。制作の予定・構成を書かない）
   */
  index_labels?: string[];
}

/**
 * 他の領域のページで扱う概念を、トップの「基本概念・基準を引く」から名前で直接引くための入口。
 * 同じ内容のページを二つ作らないために、領域を増やさず、既存のページ（目次の該当箇所）へ案内する。
 */
export interface ConceptShortcut { id: string; name: string; cluster: string; page: string }
export const CONCEPT_SHORTCUTS: ConceptShortcut[] = [
  // 2026-12-11 本人の要望：社会的フレイルをトップから引けるように。フレイルの領域の「身体的・社会的・認知的フレイル」で扱う
  { id: 'social-frailty', name: '社会的フレイル', cluster: 'frailty', page: 'frailty-domains' },
];

// ------------------------------------------------------------------
// 目録
// ------------------------------------------------------------------
const SARCOPENIA: ReferenceCluster = {
  id: 'sarcopenia',
  name: 'サルコペニア',
  name_en: 'Sarcopenia',
  scope: '定義、AWGS・EWGSOP2の版別の診断基準と比較、スクリーニング、測定方法、概念の変遷',
  topic_ids: ['sarcopenia', 'frailty'],
  stage: 'active',
  index_labels: ['AWGS 2025', 'EWGSOP2'],
  criteria_sets: [
    { key: 'awgs-2014', family: 'awgs', label: 'AWGS 2014', year: 2014, issuer: 'アジアサルコペニアワーキンググループ', issuer_en: 'Asian Working Group for Sarcopenia', region: 'asia', predecessor: null, edition_labels: ['AWGS 2014'] },
    { key: 'awgs-2019', family: 'awgs', label: 'AWGS 2019', year: 2019, issuer: 'アジアサルコペニアワーキンググループ', issuer_en: 'Asian Working Group for Sarcopenia', region: 'asia', predecessor: 'awgs-2014', edition_labels: ['AWGS 2019'], note: '原著の刊行は2020年' },
    { key: 'awgs-2025', family: 'awgs', label: 'AWGS 2025', year: 2025, issuer: 'アジアサルコペニアワーキンググループ', issuer_en: 'Asian Working Group for Sarcopenia', region: 'asia', predecessor: 'awgs-2019', edition_labels: ['AWGS 2025'] },
    { key: 'ewgsop-2010', family: 'ewgsop', label: 'EWGSOP（2010）', year: 2010, issuer: '欧州サルコペニアワーキンググループ', issuer_en: 'European Working Group on Sarcopenia in Older People', region: 'europe', predecessor: null, edition_labels: ['EWGSOP 2010'] },
    { key: 'ewgsop2', family: 'ewgsop', label: 'EWGSOP2', year: 2019, issuer: '欧州サルコペニアワーキンググループ', issuer_en: 'European Working Group on Sarcopenia in Older People', region: 'europe', predecessor: 'ewgsop-2010', edition_labels: ['EWGSOP2', 'EWGSOP2 訂正版'], note: '2018年オンライン公開。訂正文あり' },
  ],
  pages: [
    { id: 'sarcopenia', type: 'overview', segment: null, title: 'サルコペニアとは', intent: 'サルコペニアの定義・概念・診断基準の全体像', priority: 1 },
    { id: 'sarcopenia-awgs-2025', type: 'criteria', segment: 'awgs-2025', title: 'AWGS 2025診断基準', intent: 'サルコペニア AWGS 2025 診断基準・カットオフ・測定条件', criteria_set: 'awgs-2025', criteria_kind: 'diagnostic', priority: 1 },
    { id: 'sarcopenia-awgs-2019', type: 'criteria', segment: 'awgs-2019', title: 'AWGS 2019診断基準', intent: 'サルコペニア AWGS 2019 診断基準・症例発見・カットオフ', criteria_set: 'awgs-2019', criteria_kind: 'diagnostic', priority: 1 },
    { id: 'sarcopenia-awgs-2014', type: 'criteria', segment: 'awgs-2014', title: 'AWGS 2014診断基準', intent: 'サルコペニア AWGS 2014 診断基準（過去の研究の解釈）', criteria_set: 'awgs-2014', criteria_kind: 'diagnostic', priority: 2 },
    { id: 'sarcopenia-awgs-comparison', type: 'comparison', segment: 'awgs-2025-2019-2014', title: 'AWGS 2025・2019・2014の比較', intent: 'AWGS 新旧基準の違い・変更点', compares: ['awgs-2025', 'awgs-2019', 'awgs-2014'], priority: 1 },
    { id: 'sarcopenia-ewgsop2', type: 'criteria', segment: 'ewgsop2', title: 'EWGSOP2診断基準', intent: 'サルコペニア EWGSOP2 診断基準・重症度', criteria_set: 'ewgsop2', criteria_kind: 'diagnostic', priority: 2 },
    { id: 'sarcopenia-ewgsop-2010', type: 'criteria', segment: 'ewgsop-2010', title: 'EWGSOP（2010）診断基準', intent: 'EWGSOP 初版の定義（過去の研究の解釈）', criteria_set: 'ewgsop-2010', criteria_kind: 'diagnostic', priority: 3 },
    { id: 'sarcopenia-awgs-ewgsop2', type: 'comparison', segment: 'awgs-vs-ewgsop2', title: 'AWGSとEWGSOP2の比較', intent: 'アジアと欧州の診断基準の違い', compares: ['awgs-2025', 'awgs-2019', 'ewgsop2'], priority: 2 },
    { id: 'sarcopenia-screening', type: 'screening', segment: 'screening', title: 'サルコペニアのスクリーニング', intent: 'サルコペニア スクリーニング・症例発見の方法', priority: 2 },
    { id: 'sarcopenia-measurement-methods', type: 'measurement', segment: 'measurement', title: '筋量・筋力・身体機能の測定方法', intent: '握力・歩行速度・DXA・BIA などの測定条件と注意点', priority: 2 },
    { id: 'sarcopenia-glis-history', type: 'history', segment: 'glis-and-history', title: 'GLISと国際的な概念定義の変遷', intent: 'サルコペニアの定義の歴史と GLIS の概念定義', priority: 3 },
  ],
};

const FRAILTY: ReferenceCluster = {
  id: 'frailty',
  name: 'フレイル',
  name_en: 'Frailty',
  scope: '定義、J-CHS基準、表現型モデル・欠損累積モデル・CFS・基本チェックリストの違い、多面的なフレイル',
  topic_ids: ['frailty'],
  stage: 'active',
  index_labels: ['J-CHS', 'CFS'],
  criteria_sets: [
    { key: 'fried-2001', family: 'fried', label: 'Friedの表現型モデル（CHS基準）', year: 2001, issuer: 'Cardiovascular Health Study の研究者', issuer_en: 'Cardiovascular Health Study investigators', region: 'north_america', predecessor: null, edition_labels: ['Fried 2001'] },
    // 旧版（改訂前の日本版CHS基準）は、原典で版と年を確かめてから基準セットとして足し、predecessor でつなぐ
    { key: 'j-chs-2020', family: 'j-chs', label: '改訂日本版CHS基準（J-CHS 2020）', year: 2020, issuer: '国立長寿医療研究センターの研究者', issuer_en: 'National Center for Geriatrics and Gerontology investigators', region: 'japan', predecessor: null, edition_labels: ['J-CHS 2020'] },
    { key: 'kihon-checklist', family: 'kihon-checklist', label: '基本チェックリスト', year: 2016, issuer: '厚生労働省（尺度）／妥当性研究の研究者', issuer_en: 'Ministry of Health, Labour and Welfare (instrument)', region: 'japan', predecessor: null, edition_labels: ['基本チェックリスト（Satake 2016）'], note: '年は妥当性研究の刊行年。尺度自体の制定年ではない' },
  ],
  pages: [
    { id: 'frailty', type: 'overview', segment: null, title: 'フレイルとは', intent: 'フレイルの定義・概念・評価法の全体像', priority: 1 },
    { id: 'frailty-j-chs-2020', type: 'criteria', segment: 'j-chs-2020', title: '改訂日本版CHS基準（J-CHS 2020）', intent: 'フレイル 診断基準 J-CHS 5項目と判定', criteria_set: 'j-chs-2020', criteria_kind: 'diagnostic', priority: 1 },
    { id: 'frailty-fried-phenotype', type: 'criteria', segment: 'fried-phenotype', title: 'Friedの表現型モデル（CHS基準）', intent: 'フレイル 表現型 Fried 5項目', criteria_set: 'fried-2001', criteria_kind: 'diagnostic', priority: 2 },
    { id: 'frailty-frailty-index', type: 'assessment', segment: 'frailty-index', title: 'Frailty Index（欠損累積モデル）', intent: 'Frailty Index の考え方と作成手順', priority: 2 },
    { id: 'frailty-clinical-frailty-scale', type: 'assessment', segment: 'clinical-frailty-scale', title: 'Clinical Frailty Scale（CFS）', intent: 'CFS の用途・段階・使用条件', priority: 2 },
    { id: 'frailty-kihon-checklist', type: 'assessment', segment: 'kihon-checklist', title: '基本チェックリストによるフレイル評価', intent: '基本チェックリスト フレイル 判定', criteria_set: 'kihon-checklist', priority: 2 },
    { id: 'frailty-assessment-comparison', type: 'comparison', segment: 'assessment-comparison', title: 'フレイル評価法の比較', intent: '表現型モデル・欠損累積・CFS・基本チェックリストの違いと選び方', compares: ['j-chs-2020', 'fried-2001', 'kihon-checklist'], priority: 1 },
    { id: 'frailty-domains', type: 'overview', segment: 'physical-social-cognitive', title: '身体的・社会的・認知的フレイル', intent: '社会的フレイル・認知的フレイルの定義', priority: 3 },
  ],
};

/*
 * 低栄養・嚥下・口腔機能・CGA（2026-12-01、本人の優先③）。基準セットの書誌（名称・発行主体・年・版の前後）は、
 * PubMed の書誌・学会の公表ページで確かめたものだけを入れた。確かめられなかった点（年の揺れ・初出）は note に書くか入れていない。
 * 質問票・尺度（MNA-SF・EAT-10・OHAT・各種 ADL/認知尺度など）は著作権・利用条件の確認（バックログ R04）が前提で、
 * 様式の転載はしない。医学本文・基準値は非公開の受け渡し（work-reference/1）だけで扱う。
 */
const MALNUTRITION: ReferenceCluster = {
  id: 'malnutrition',
  name: '低栄養',
  name_en: 'Malnutrition',
  scope: 'スクリーニングと診断の区別、GLIM基準とESPEN 2015の比較、主なスクリーニング・評価の尺度',
  topic_ids: ['nutrition'],
  stage: 'active',
  index_labels: ['GLIM', 'MNA-SF'],
  criteria_sets: [
    { key: 'glim-2019', family: 'glim', label: 'GLIM基準', year: 2019, issuer: 'GLIM（Global Leadership Initiative on Malnutrition）', issuer_en: 'Global Leadership Initiative on Malnutrition', region: 'international', predecessor: null, edition_labels: ['GLIM 2019', 'GLIM基準'],
      note: 'Clin Nutr・JPEN に同時掲載（電子版は2018年9月、巻号は2019年）。筋肉量（2022）・炎症（2024）・5年の更新（2025）などの指針で運用を補う' },
    { key: 'espen-2015', family: 'espen-malnutrition', label: 'ESPEN 低栄養の診断基準（2015）', year: 2015, issuer: '欧州臨床栄養代謝学会（ESPEN）', issuer_en: 'European Society for Clinical Nutrition and Metabolism', region: 'europe', predecessor: null, edition_labels: ['ESPEN 2015'] },
    { key: 'mna-sf-2001', family: 'mna-sf', label: 'MNA-SF（2001）', year: 2001, issuer: 'MNA-SF の開発研究者（Rubenstein ら）', issuer_en: 'Rubenstein LZ et al.', region: 'international', predecessor: null, edition_labels: ['MNA-SF 2001'] },
    { key: 'mna-sf-2009', family: 'mna-sf', label: 'MNA-SF（2009年改訂）', year: 2009, issuer: 'MNA-SF の改訂研究者（Kaiser ら）', issuer_en: 'Kaiser MJ et al.', region: 'international', predecessor: 'mna-sf-2001', edition_labels: ['MNA-SF 2009'],
      note: '元の MNA は1994年。様式の利用条件の確認が前提（R04）' },
  ],
  pages: [
    { id: 'malnutrition', type: 'overview', segment: null, title: '高齢者の低栄養とは', intent: '低栄養の定義・スクリーニングと診断の違い・評価の流れ', priority: 1 },
    { id: 'malnutrition-glim', type: 'criteria', segment: 'glim', title: 'GLIM基準（低栄養の診断）', intent: 'GLIM基準 表現型・病因・重症度 判定の手順', criteria_set: 'glim-2019', criteria_kind: 'diagnostic', priority: 1 },
    { id: 'malnutrition-screening', type: 'screening', segment: 'screening', title: '低栄養のスクリーニング', intent: 'MNA-SF・MUST・NRS-2002・SGA・GNRI・CONUT の用途と限界', priority: 1 },
    { id: 'malnutrition-criteria-comparison', type: 'comparison', segment: 'criteria-comparison', title: 'GLIM基準とESPEN 2015基準の比較', intent: 'GLIM と ESPEN 2015 の違い', compares: ['glim-2019', 'espen-2015'], priority: 2 },
    { id: 'malnutrition-mna-sf', type: 'assessment', segment: 'mna-sf', title: 'MNA-SF（簡易栄養状態評価表）', intent: 'MNA-SF の用途・版・評価の手順', criteria_set: 'mna-sf-2009', priority: 2 },
    { id: 'malnutrition-mna-sf-2001', type: 'assessment', segment: 'mna-sf-2001', title: 'MNA-SF（2001年版）', intent: 'MNA-SF 旧版（2001）', criteria_set: 'mna-sf-2001', priority: 3 },
    { id: 'malnutrition-espen-2015', type: 'criteria', segment: 'espen-2015', title: 'ESPEN 低栄養の診断基準（2015）', intent: 'ESPEN 2015 低栄養 診断', criteria_set: 'espen-2015', criteria_kind: 'diagnostic', priority: 3 },
    { id: 'malnutrition-glim-history', type: 'history', segment: 'glim-history', title: 'GLIM基準の運用指針の変遷', intent: 'GLIM の筋肉量・炎症・更新の指針', priority: 3 },
  ],
};

const DYSPHAGIA: ReferenceCluster = {
  id: 'dysphagia',
  name: '摂食嚥下',
  name_en: 'Dysphagia',
  scope: '嚥下スクリーニング・評価法の用途差、重症度の尺度、VF・VE、嚥下調整食の分類（学会分類2021・IDDSI）',
  topic_ids: ['dysphagia'],
  stage: 'active',
  index_labels: ['学会分類2021', 'IDDSI'],
  criteria_sets: [
    { key: 'jsdr-diet-2013', family: 'jsdr-diet', label: '嚥下調整食分類2013（学会分類2013）', year: 2013, issuer: '日本摂食嚥下リハビリテーション学会', issuer_en: 'Japanese Society of Dysphagia Rehabilitation', region: 'japan', predecessor: null, edition_labels: ['学会分類2013'] },
    { key: 'jsdr-diet-2021', family: 'jsdr-diet', label: '嚥下調整食分類2021（学会分類2021）', year: 2021, issuer: '日本摂食嚥下リハビリテーション学会', issuer_en: 'Japanese Society of Dysphagia Rehabilitation', region: 'japan', predecessor: 'jsdr-diet-2013', edition_labels: ['学会分類2021'] },
    { key: 'iddsi', family: 'iddsi', label: 'IDDSI フレームワーク', year: 2016, issuer: 'IDDSI（International Dysphagia Diet Standardisation Initiative）', issuer_en: 'International Dysphagia Diet Standardisation Initiative', region: 'international', predecessor: null, edition_labels: ['IDDSI'],
      note: 'フレームワークの公表は2016年。文書の版は 2.0（2019年）、定義の文書は 2.2（2026年4月）' },
  ],
  pages: [
    { id: 'dysphagia', type: 'overview', segment: null, title: '高齢者の摂食嚥下障害とは', intent: '摂食嚥下障害の定義と評価の流れ', priority: 1 },
    { id: 'dysphagia-screening', type: 'screening', segment: 'screening', title: '嚥下スクリーニングと評価法', intent: 'RSST・改訂水飲みテスト・フードテスト・EAT-10・聖隷式嚥下質問紙の用途差', priority: 1 },
    { id: 'dysphagia-diet-2021', type: 'criteria', segment: 'diet-classification-2021', title: '嚥下調整食分類2021（学会分類2021）', intent: '学会分類2021 コード 早見表の読み方', criteria_set: 'jsdr-diet-2021', criteria_kind: 'diet_texture', priority: 1 },
    { id: 'dysphagia-diet-classification', type: 'comparison', segment: 'diet-classification', title: '嚥下調整食の分類の比較（学会分類2021とIDDSI）', intent: '学会分類と IDDSI の違い（単純な換算を避ける）', compares: ['jsdr-diet-2021', 'iddsi'], priority: 2 },
    { id: 'dysphagia-severity', type: 'assessment', segment: 'severity-scales', title: '摂食嚥下障害の重症度・摂食状況の尺度', intent: 'FOIS・DSS・藤島グレード・摂食状況のレベル（FILS）の用途差', priority: 2 },
    { id: 'dysphagia-instrumental', type: 'measurement', segment: 'vf-ve', title: '嚥下造影検査（VF）と嚥下内視鏡検査（VE）', intent: 'VF・VE の目的と手順書の版', priority: 2 },
    { id: 'dysphagia-iddsi', type: 'criteria', segment: 'iddsi', title: 'IDDSI フレームワーク', intent: 'IDDSI のレベルと検査方法', criteria_set: 'iddsi', criteria_kind: 'diet_texture', priority: 3 },
    { id: 'dysphagia-diet-2013', type: 'criteria', segment: 'diet-classification-2013', title: '嚥下調整食分類2013（学会分類2013）', intent: '学会分類2013（旧版）', criteria_set: 'jsdr-diet-2013', criteria_kind: 'diet_texture', priority: 3 },
  ],
};

const ORAL_FUNCTION: ReferenceCluster = {
  id: 'oral-function',
  name: '口腔機能',
  name_en: 'Oral function',
  scope: 'オーラルフレイル（OF-5）と口腔機能低下症の概念・評価・診断・対象の違い、口腔衛生の評価',
  topic_ids: ['oral'],
  stage: 'active',
  index_labels: ['口腔機能低下症', 'OF-5'],
  criteria_sets: [
    { key: 'oral-hypofunction-2016', family: 'oral-hypofunction', label: '口腔機能低下症（日本老年歯科医学会 2016）', year: 2016, issuer: '日本老年歯科医学会', issuer_en: 'Japanese Society of Gerodontology', region: 'japan', predecessor: null, edition_labels: ['日本老年歯科医学会 2016'],
      note: '学会見解論文（老年歯科医学 2016）。英語版は Gerodontology 2018。2018年度に保険収載。保険診療の検査の解説は版が更新されている' },
    { key: 'oral-frailty-2024', family: 'oral-frailty', label: 'オーラルフレイル（3学会合同ステートメント 2024・OF-5）', year: 2024, issuer: '日本老年医学会・日本老年歯科医学会・日本サルコペニア・フレイル学会', issuer_en: 'Japan Geriatrics Society, Japanese Society of Gerodontology, Japanese Association on Sarcopenia and Frailty', region: 'japan', predecessor: null, edition_labels: ['OF-5', '3学会合同ステートメント 2024'],
      note: '英語版は Geriatr Gerontol Int 2024。それ以前の評価に OFI-8（2021）がある（別の尺度で、版の前後ではない）' },
  ],
  pages: [
    { id: 'oral-function', type: 'overview', segment: null, title: '高齢者の口腔機能の評価とは', intent: '口腔機能の評価の全体像（オーラルフレイル・口腔機能低下症・口腔衛生）', priority: 1 },
    { id: 'oral-hypofunction', type: 'criteria', segment: 'oral-hypofunction', title: '口腔機能低下症の診断基準', intent: '口腔機能低下症 7項目 検査と診断', criteria_set: 'oral-hypofunction-2016', criteria_kind: 'diagnostic', priority: 1 },
    { id: 'oral-frailty', type: 'assessment', segment: 'oral-frailty', title: 'オーラルフレイル（OF-5）', intent: 'オーラルフレイル とは OF-5 チェック', criteria_set: 'oral-frailty-2024', priority: 1 },
    { id: 'oral-frailty-vs-hypofunction', type: 'comparison', segment: 'comparison', title: 'オーラルフレイルと口腔機能低下症の違い', intent: '概念・評価・診断・対象の違い', compares: ['oral-frailty-2024', 'oral-hypofunction-2016'], priority: 2 },
    { id: 'oral-ohat', type: 'assessment', segment: 'ohat', title: '口腔衛生の評価（OHAT・OHAT-J）', intent: 'OHAT-J の用途と評価項目', priority: 3 },
  ],
};

// 2026-12-01 に planned から制作対象へ。書誌は PubMed の ESummary で確認（世界転倒ガイドライン 36178003、AGS/BGS 21226685）
const FALLS: ReferenceCluster = {
  id: 'falls',
  name: '転倒',
  name_en: 'Falls',
  scope: '転倒リスクの層別化（症例発見・歩行の評価）、多因子のリスク評価、ガイドラインの版と対象の場の違い',
  topic_ids: ['falls'],
  stage: 'active',
  index_labels: ['世界転倒ガイドライン', 'AGS/BGS'],
  criteria_sets: [
    { key: 'wfg-2022', family: 'world-falls', label: '世界転倒ガイドライン（2022）', year: 2022, issuer: '高齢者の転倒の世界ガイドライン作業部会', issuer_en: 'Task Force on Global Guidelines for Falls in Older Adults', region: 'international', predecessor: null, edition_labels: ['World Falls Guidelines 2022', 'WFG 2022'],
      note: 'Age Ageing 2022;51(9):afac205。AGS/BGS の指針の改訂ではなく、新しい国際的な取り組み' },
    { key: 'ags-bgs-2010', family: 'ags-bgs-falls', label: 'AGS/BGS 転倒予防の診療ガイドライン（2010）', year: 2010, issuer: '米国老年医学会・英国老年医学会', issuer_en: 'American Geriatrics Society / British Geriatrics Society', region: 'international', predecessor: null, edition_labels: ['AGS/BGS 2010'],
      note: '要約は J Am Geriatr Soc 2011。2001年版からの改訂（2001年版はこの目録に入れていない）' },
  ],
  pages: [
    { id: 'falls', type: 'overview', segment: null, title: '高齢者の転倒リスク評価', intent: '転倒の症例発見・リスクの層別化・多因子の評価の流れ', priority: 1 },
    { id: 'falls-risk-stratification', type: 'criteria', segment: 'risk-stratification', title: '転倒リスクの層別化（世界転倒ガイドライン2022）', intent: '低・中・高リスクの分け方と、歩行速度・TUG の区切り', criteria_set: 'wfg-2022', criteria_kind: 'risk_stratification', priority: 1 },
    { id: 'falls-guidelines-comparison', type: 'comparison', segment: 'guidelines-comparison', title: '転倒予防のガイドラインの比較', intent: '世界転倒ガイドライン2022 と AGS/BGS 2010 の違い', compares: ['wfg-2022', 'ags-bgs-2010'], priority: 2 },
    { id: 'falls-ags-bgs-2010', type: 'criteria', segment: 'ags-bgs-2010', title: 'AGS/BGS 転倒予防の診療ガイドライン（2010）', intent: 'AGS/BGS 2010 の構成（旧ガイドライン）', criteria_set: 'ags-bgs-2010', criteria_kind: 'guideline', priority: 3 },
  ],
};

// 2026-12-01 に planned から制作対象へ。書誌は PubMed の ESummary で確認
// （Beers 2012 22376048・2015 26446832・2019 30693946・2023 37139824、STOPP/START v1 18218287・v2 25324330・v3 37256475）
// 国内の指針（高齢者の安全な薬物療法ガイドライン）は版と書誌を確かめてから加える
const BEERS = { family: 'beers', issuer: '米国老年医学会（AGS）', issuer_en: 'American Geriatrics Society', region: 'north_america' } as const;
const STOPP = { family: 'stopp-start', issuer: 'STOPP/START の作成者（O\'Mahony ら）', issuer_en: "O'Mahony D et al.", region: 'europe' } as const;
const MEDICATION: ReferenceCluster = {
  id: 'medication',
  name: '薬剤・ポリファーマシー',
  name_en: 'Medication and polypharmacy',
  scope: '高齢者で避けたい薬・見直したい処方の基準（Beers・STOPP/START）の版・対象・違い',
  topic_ids: ['polypharmacy'],
  stage: 'active',
  index_labels: ['Beers', 'STOPP/START'],
  criteria_sets: [
    { key: 'beers-2012', ...BEERS, label: 'AGS Beers 基準 2012', year: 2012, predecessor: null, edition_labels: ['Beers 2012'], note: 'AGS は2011年から基準を管理し、定期的に改訂している（2023年版の抄録）。AGS による管理より前の版はこの目録に入れていない' },
    { key: 'beers-2015', ...BEERS, label: 'AGS Beers 基準 2015', year: 2015, predecessor: 'beers-2012', edition_labels: ['Beers 2015'] },
    { key: 'beers-2019', ...BEERS, label: 'AGS Beers 基準 2019', year: 2019, predecessor: 'beers-2015', edition_labels: ['Beers 2019'] },
    { key: 'beers-2023', ...BEERS, label: 'AGS Beers 基準 2023', year: 2023, predecessor: 'beers-2019', edition_labels: ['Beers 2023'] },
    { key: 'stopp-start-v1', ...STOPP, label: 'STOPP/START 第1版（2008）', year: 2008, predecessor: null, edition_labels: ['STOPP/START v1'] },
    { key: 'stopp-start-v2', ...STOPP, label: 'STOPP/START 第2版（2015）', year: 2015, predecessor: 'stopp-start-v1', edition_labels: ['STOPP/START v2'] },
    { key: 'stopp-start-v3', ...STOPP, label: 'STOPP/START 第3版（2023）', year: 2023, predecessor: 'stopp-start-v2', edition_labels: ['STOPP/START v3'] },
  ],
  pages: [
    { id: 'medication', type: 'overview', segment: null, title: '高齢者の薬物療法とポリファーマシー', intent: 'ポリファーマシーと不適切処方の基準の考え方', priority: 1 },
    { id: 'medication-pim-criteria', type: 'comparison', segment: 'pim-criteria', title: '高齢者の不適切処方の基準の比較', intent: 'Beers 2023 と STOPP/START 第3版の対象・構成・使い方の違い', compares: ['beers-2023', 'stopp-start-v3'], priority: 1 },
    { id: 'medication-beers-2023', type: 'criteria', segment: 'beers-2023', title: 'AGS Beers 基準 2023', intent: 'Beers 基準 2023 の構成と改訂点', criteria_set: 'beers-2023', criteria_kind: 'prescribing', priority: 1 },
    { id: 'medication-stopp-start-v3', type: 'criteria', segment: 'stopp-start-v3', title: 'STOPP/START 第3版', intent: 'STOPP/START v3 の構成と改訂点', criteria_set: 'stopp-start-v3', criteria_kind: 'prescribing', priority: 1 },
    { id: 'medication-beers-2019', type: 'criteria', segment: 'beers-2019', title: 'AGS Beers 基準 2019', intent: 'Beers 基準 2019（旧版）', criteria_set: 'beers-2019', criteria_kind: 'prescribing', priority: 2 },
    { id: 'medication-stopp-start-v2', type: 'criteria', segment: 'stopp-start-v2', title: 'STOPP/START 第2版', intent: 'STOPP/START v2（旧版）', criteria_set: 'stopp-start-v2', criteria_kind: 'prescribing', priority: 2 },
    { id: 'medication-pim-history', type: 'history', segment: 'history', title: '不適切処方の基準の改訂の変遷', intent: 'Beers 2012〜2023 と STOPP/START 第1〜3版の変遷', priority: 3 },
    { id: 'medication-beers-2015', type: 'criteria', segment: 'beers-2015', title: 'AGS Beers 基準 2015', intent: 'Beers 基準 2015（旧版）', criteria_set: 'beers-2015', criteria_kind: 'prescribing', priority: 3 },
    { id: 'medication-beers-2012', type: 'criteria', segment: 'beers-2012', title: 'AGS Beers 基準 2012', intent: 'Beers 基準 2012（旧版）', criteria_set: 'beers-2012', criteria_kind: 'prescribing', priority: 3 },
    { id: 'medication-stopp-start-v1', type: 'criteria', segment: 'stopp-start-v1', title: 'STOPP/START 第1版', intent: 'STOPP/START v1（旧版）', criteria_set: 'stopp-start-v1', criteria_kind: 'prescribing', priority: 3 },
  ],
};

// 2026-12-01 に planned から制作対象へ。書誌は PubMed の ESummary で確認
// （SPPB 8126356・10811152、TUG 1991946、歩行速度 21205966、握力の測定 21624928）
const PHYSICAL_FUNCTION: ReferenceCluster = {
  id: 'physical-function',
  name: '身体機能',
  name_en: 'Physical performance',
  scope: 'SPPB・TUG・歩行速度・握力の測定条件と、研究ごとに違う区切りの値の読み方（サルコペニア・フレイルの基準との関係）',
  topic_ids: ['frailty'],
  stage: 'active',
  index_labels: ['SPPB', 'TUG'],
  criteria_sets: [
    { key: 'sppb-1994', family: 'sppb', label: 'SPPB（1994）', year: 1994, issuer: 'SPPB の開発研究者（Guralnik ら）', issuer_en: 'Guralnik JM et al.', region: 'international', predecessor: null, edition_labels: ['SPPB'] },
    { key: 'tug-1991', family: 'tug', label: 'TUG（1991）', year: 1991, issuer: 'TUG の開発研究者（Podsiadlo ら）', issuer_en: 'Podsiadlo D et al.', region: 'international', predecessor: null, edition_labels: ['TUG', 'Timed Up & Go'] },
  ],
  pages: [
    { id: 'physical-function', type: 'overview', segment: null, title: '高齢者の身体機能の評価とは', intent: 'SPPB・TUG・歩行速度・握力の位置づけと測定条件の違い', priority: 1 },
    { id: 'physical-function-sppb', type: 'assessment', segment: 'sppb', title: 'SPPB（Short Physical Performance Battery）', intent: 'SPPB の3つの検査と点数', criteria_set: 'sppb-1994', priority: 1 },
    { id: 'physical-function-gait-speed', type: 'measurement', segment: 'gait-speed', title: '歩行速度の測定', intent: '歩行速度の測定条件（距離・助走・速さの指示）と予後との関係', priority: 1 },
    { id: 'physical-function-tug', type: 'assessment', segment: 'tug', title: 'TUG（Timed Up & Go）', intent: 'TUG の手順と使う場面', criteria_set: 'tug-1991', priority: 2 },
    { id: 'physical-function-grip', type: 'measurement', segment: 'grip-strength', title: '握力の測定', intent: '握力計・姿勢・回数など測定の手順の違い', priority: 2 },
  ],
};

// 2026-12-01 に planned から制作対象へ。書誌（題・雑誌・年・筆頭著者）は PubMed の ESummary で確認
// （CAM 2240918、CAM-ICU 11730446、3D-CAM 25329203、4AT 24590568・31337404）
const DELIRIUM: ReferenceCluster = {
  id: 'delirium',
  name: 'せん妄',
  name_en: 'Delirium',
  scope: '定義・症例発見・評価尺度（CAM・CAM-ICU・3D-CAM・4AT）の用途と対象の違い、尺度の版と権利',
  topic_ids: ['delirium'],
  stage: 'active',
  index_labels: ['CAM', '4AT'],
  criteria_sets: [
    { key: 'cam-1990', family: 'cam', label: 'CAM（1990）', year: 1990, issuer: 'CAM の開発研究者（Inouye ら）', issuer_en: 'Inouye SK et al.', region: 'international', predecessor: null, edition_labels: ['CAM 1990', 'CAM'] },
    { key: 'cam-icu-2001', family: 'cam-icu', label: 'CAM-ICU（2001）', year: 2001, issuer: 'CAM-ICU の開発研究者（Ely ら）', issuer_en: 'Ely EW et al.', region: 'international', predecessor: null, edition_labels: ['CAM-ICU'],
      note: '人工呼吸中の ICU の患者のために CAM を改変した別の尺度（CAM の版の前後ではない）' },
    { key: 'cam-3d-2014', family: 'cam-3d', label: '3D-CAM（2014）', year: 2014, issuer: '3D-CAM の開発研究者（Marcantonio ら）', issuer_en: 'Marcantonio ER et al.', region: 'international', predecessor: null, edition_labels: ['3D-CAM'],
      note: 'CAM の判定の手順に沿った3分の構造化面接（CAM の版の前後ではない）' },
    { key: 'four-at-2014', family: 'four-at', label: '4AT', year: 2014, issuer: '4AT の開発・検証の研究者', issuer_en: '4AT developers (validation: Bellelli G et al.)', region: 'international', predecessor: null, edition_labels: ['4AT'],
      note: '最初の検証研究は Age Ageing 2014。多施設の診断精度研究は BMC Med 2019（Shenkin ら）' },
  ],
  pages: [
    { id: 'delirium', type: 'overview', segment: null, title: 'せん妄とは', intent: 'せん妄の定義・症例発見・評価の流れ', priority: 1 },
    { id: 'delirium-assessment', type: 'assessment', segment: 'assessment', title: 'せん妄の評価尺度', intent: 'CAM・CAM-ICU・3D-CAM・4AT の用途・対象・所要時間の違い', priority: 1 },
    { id: 'delirium-cam', type: 'criteria', segment: 'cam', title: 'CAM（Confusion Assessment Method）', intent: 'CAM の4つの特徴と判定の手順', criteria_set: 'cam-1990', criteria_kind: 'assessment_method', priority: 1 },
    { id: 'delirium-4at', type: 'screening', segment: 'four-at', title: '4AT（せん妄のスクリーニング）', intent: '4AT の項目・点数・使う場面', criteria_set: 'four-at-2014', priority: 2 },
    { id: 'delirium-cam-vs-4at', type: 'comparison', segment: 'cam-vs-4at', title: 'CAM と 4AT の違い', intent: '訓練の要否・所要時間・判定の仕組みの違い', compares: ['cam-1990', 'four-at-2014'], priority: 2 },
    { id: 'delirium-cam-icu', type: 'assessment', segment: 'cam-icu', title: 'CAM-ICU（集中治療室の患者のせん妄の評価）', intent: 'CAM-ICU の対象と手順', criteria_set: 'cam-icu-2001', priority: 3 },
    { id: 'delirium-3d-cam', type: 'assessment', segment: 'cam-3d', title: '3D-CAM（3分の構造化面接）', intent: '3D-CAM の項目と CAM との関係', criteria_set: 'cam-3d-2014', priority: 3 },
  ],
};

const CGA: ReferenceCluster = {
  id: 'cga',
  name: '高齢者総合機能評価（CGA）',
  name_en: 'Comprehensive geriatric assessment',
  scope: '定義・構成領域・実施の形、CGA7、ADL・IADL・認知・気分・意欲・介護負担の代表的な尺度と利用条件',
  topic_ids: ['cga'],
  stage: 'active',
  index_labels: ['CGA7', 'GDS-15'],
  criteria_sets: [],
  pages: [
    { id: 'cga', type: 'overview', segment: null, title: '高齢者総合機能評価（CGA）とは', intent: 'CGA の定義・構成領域・実施方法・効果の根拠', priority: 1 },
    { id: 'cga-cga7', type: 'assessment', segment: 'cga7', title: 'CGA7（簡易版の高齢者総合機能評価）', intent: 'CGA7 の項目と使い方', priority: 1 },
    { id: 'cga-adl-iadl', type: 'assessment', segment: 'adl-iadl', title: 'ADL・IADLの評価尺度', intent: 'Barthel Index・Katz・Lawton IADL・老研式活動能力指標の用途と利用条件', priority: 1 },
    { id: 'cga-barthel-index', type: 'assessment', segment: 'barthel-index', title: 'Barthel Indexの版の違いと記録', intent: 'Barthel Index（BI・MBI）の版と満点の見分け方、点に添える記録、利用条件', priority: 1 },
    { id: 'cga-cognition', type: 'assessment', segment: 'cognition', title: '認知機能の評価尺度', intent: 'MMSE・HDS-R・MoCA-J・Mini-Cog・DASC-21 の用途差', priority: 1 },
    { id: 'cga-guideline-2024', type: 'overview', segment: 'guideline-2024', title: 'CGAに基づく診療・ケアガイドライン2024', intent: 'ガイドラインの構成と旧ガイドライン（2003）からの変化', priority: 2 },
    { id: 'cga-mood-motivation', type: 'assessment', segment: 'mood-motivation', title: '気分・意欲の評価尺度（GDS-15・Vitality Index）', intent: 'GDS-15・Vitality Index の用途', priority: 2 },
    { id: 'cga-caregiver-burden', type: 'assessment', segment: 'caregiver-burden', title: '介護負担の評価（J-ZBI_8）', intent: 'J-ZBI_8 の用途', priority: 3 },
  ],
};

// 2026-12-05 に planned から制作対象へ（本人の同意）。目次と書誌だけで、医学本文・基準の値は置かない。
// 書誌（題・雑誌・年・発行主体）は PubMed の ESummary・抄録で確認：NINCDS-ADRDA 6610841（1984）、NIA-AA の認知症 21514250・MCI 21514249（2011。
// 抄録に「1984年の基準の改訂」とある）、Alzheimer's Association Workgroup 38934362（2024。抄録に「2018年の研究用の枠組みの改訂」とある）、
// MCI の国際ワーキンググループ 15324367（2004）、DSM-5-TR の解説 35524596（2022）。DSM-5 の刊行年（2013）は出版社の書誌では未確認（docs/status.md の未検証）。
// 認知機能の評価尺度（MMSE・HDS-R・MoCA-J など）のページは CGA（cga-cognition）にあり、ここでは重ねない。
const DEMENTIA: ReferenceCluster = {
  id: 'dementia',
  name: '認知症・MCI',
  name_en: 'Dementia and MCI',
  scope: '認知症と軽度認知障害（MCI）の定義、DSM・NIA-AA などの版別の診断基準と比較、主な病型、重症度と行動・心理症状の評価、用語と概念の変遷',
  topic_ids: ['dementia'],
  stage: 'active',
  index_labels: ['DSM-5-TR', 'NIA-AA'],
  criteria_sets: [
    { key: 'dsm-5', family: 'dsm', label: 'DSM-5', year: 2013, issuer: '米国精神医学会', issuer_en: 'American Psychiatric Association', region: 'north_america', predecessor: null, edition_labels: ['DSM-5'] },
    { key: 'dsm-5-tr', family: 'dsm', label: 'DSM-5-TR', year: 2022, issuer: '米国精神医学会', issuer_en: 'American Psychiatric Association', region: 'north_america', predecessor: 'dsm-5', edition_labels: ['DSM-5-TR'], note: 'DSM-5 の本文改訂版（Text Revision）' },
    { key: 'nincds-adrda-1984', family: 'ad-clinical', label: 'NINCDS-ADRDA（1984）', year: 1984, issuer: 'NINCDS-ADRDA の作業部会', issuer_en: 'NINCDS-ADRDA Work Group', region: 'north_america', predecessor: null, edition_labels: ['NINCDS-ADRDA 1984'] },
    { key: 'nia-aa-2011', family: 'ad-clinical', label: 'NIA-AA 2011（アルツハイマー病による認知症）', year: 2011, issuer: '米国国立老化研究所・アルツハイマー病協会の作業部会', issuer_en: 'National Institute on Aging–Alzheimer\'s Association workgroups', region: 'north_america', predecessor: 'nincds-adrda-1984', edition_labels: ['NIA-AA 2011'] },
    { key: 'aa-2024', family: 'ad-biological', label: 'アルツハイマー病協会 2024 改訂基準', year: 2024, issuer: 'アルツハイマー病協会の作業部会', issuer_en: 'Alzheimer\'s Association Workgroup', region: 'north_america', predecessor: null, edition_labels: ['AA 2024'],
      note: '2018年の NIA-AA Research Framework（研究用の枠組み）を改訂したもの。2018年版は目録にまだ入れていない' },
    { key: 'iwg-mci-2004', family: 'iwg-mci', label: 'MCI 国際ワーキンググループ（2004）', year: 2004, issuer: 'MCI に関する国際ワーキンググループ', issuer_en: 'International Working Group on Mild Cognitive Impairment', region: 'international', predecessor: null, edition_labels: ['IWG-MCI 2004'] },
    { key: 'nia-aa-mci-2011', family: 'nia-aa-mci', label: 'NIA-AA 2011（アルツハイマー病による MCI）', year: 2011, issuer: '米国国立老化研究所・アルツハイマー病協会の作業部会', issuer_en: 'National Institute on Aging–Alzheimer\'s Association workgroups', region: 'north_america', predecessor: null, edition_labels: ['NIA-AA 2011 MCI'] },
  ],
  pages: [
    { id: 'dementia', type: 'overview', segment: null, title: '認知症とは', intent: '認知症の定義・診断の枠組み・評価の流れの全体像', priority: 1 },
    { id: 'dementia-mci', type: 'overview', segment: 'mci', title: '軽度認知障害（MCI）とは', intent: 'MCI の概念・認知症との区別・診断の枠組み', priority: 1 },
    { id: 'dementia-dsm-5-tr', type: 'criteria', segment: 'dsm-5-tr', title: 'DSM-5-TRの認知症（神経認知障害）の診断基準', intent: 'DSM-5-TR 認知症 神経認知障害 診断基準', criteria_set: 'dsm-5-tr', criteria_kind: 'diagnostic', priority: 1 },
    { id: 'dementia-dsm-5', type: 'criteria', segment: 'dsm-5', title: 'DSM-5の認知症（神経認知障害）の診断基準', intent: 'DSM-5 の診断基準（過去の研究の解釈）', criteria_set: 'dsm-5', criteria_kind: 'diagnostic', priority: 3 },
    { id: 'dementia-nia-aa-2011', type: 'criteria', segment: 'nia-aa-2011', title: 'NIA-AA 2011 アルツハイマー病による認知症の診断基準', intent: 'NIA-AA 2011 アルツハイマー型認知症 診断基準', criteria_set: 'nia-aa-2011', criteria_kind: 'diagnostic', priority: 2 },
    { id: 'dementia-nincds-adrda-1984', type: 'criteria', segment: 'nincds-adrda-1984', title: 'NINCDS-ADRDA（1984）アルツハイマー病の臨床診断基準', intent: 'NINCDS-ADRDA の基準（過去の研究の解釈）', criteria_set: 'nincds-adrda-1984', criteria_kind: 'diagnostic', priority: 3 },
    { id: 'dementia-aa-2024', type: 'criteria', segment: 'aa-2024', title: 'アルツハイマー病の改訂診断基準と病期分類（2024）', intent: 'アルツハイマー病 2024 改訂基準 バイオマーカー 病期', criteria_set: 'aa-2024', criteria_kind: 'diagnostic', priority: 2 },
    { id: 'dementia-ad-criteria-comparison', type: 'comparison', segment: 'ad-criteria-comparison', title: 'アルツハイマー病の診断基準の比較（2024・2011・1984）', intent: 'アルツハイマー病の診断基準の新旧の違い', compares: ['aa-2024', 'nia-aa-2011', 'nincds-adrda-1984'], priority: 2 },
    { id: 'dementia-mci-iwg-2004', type: 'criteria', segment: 'mci-iwg-2004', title: 'MCI 国際ワーキンググループの基準（2004）', intent: 'MCI 診断基準 国際ワーキンググループ', criteria_set: 'iwg-mci-2004', criteria_kind: 'diagnostic', priority: 2 },
    { id: 'dementia-mci-nia-aa-2011', type: 'criteria', segment: 'mci-nia-aa-2011', title: 'NIA-AA 2011 アルツハイマー病による MCI の診断基準', intent: 'NIA-AA 2011 MCI 診断基準', criteria_set: 'nia-aa-mci-2011', criteria_kind: 'diagnostic', priority: 2 },
    { id: 'dementia-mci-criteria-comparison', type: 'comparison', segment: 'mci-criteria-comparison', title: 'MCI の診断基準の比較', intent: 'MCI の診断基準の違いと使い分け', compares: ['nia-aa-mci-2011', 'iwg-mci-2004'], priority: 2 },
    { id: 'dementia-subtypes', type: 'overview', segment: 'subtypes', title: '認知症の主な病型', intent: 'アルツハイマー型・血管性・レビー小体型・前頭側頭型の区別と、それぞれの診断基準の所在', priority: 2 },
    { id: 'dementia-severity', type: 'assessment', segment: 'severity', title: '認知症の重症度の評価（CDR・FAST）', intent: 'CDR・FAST の用途と利用条件', priority: 2 },
    { id: 'dementia-bpsd', type: 'assessment', segment: 'bpsd', title: '行動・心理症状（BPSD）の評価', intent: 'NPI などの評価尺度の用途と利用条件', priority: 3 },
    { id: 'dementia-history', type: 'history', segment: 'history', title: '認知症・MCIの用語と概念の変遷', intent: '用語（痴呆・認知症・神経認知障害）と、アルツハイマー病の定義の変遷', priority: 3 },
  ],
};

/** 目次のみ（ページ制作前）。展開の順序と検索意図の設計を残す */
const planned = (id: string, name: string, name_en: string, scope: string, topic_ids: string[], pages: [string, ReferencePageType, string | null, string, string, CriteriaKind?][]): ReferenceCluster => ({
  id, name, name_en, scope, topic_ids, stage: 'planned', criteria_sets: [],
  pages: pages.map(([pid, type, segment, title, intent, kind]) => ({ id: pid, type, segment, title, intent, priority: 3, ...(kind ? { criteria_kind: kind } : {}) })),
});

/**
 * 表示試験専用の模式クラスタ（DESIGN_SPECIMEN=true の試作ビルドだけ）。実在の基準名・ページIDに模式の値を入れないために分ける。
 */
export const SPECIMEN_CLUSTER: ReferenceCluster = {
  id: 'specimen',
  name: '表示見本',
  name_en: 'Layout specimen',
  scope: '表示確認用の模式クラスタ（医学的な内容ではありません）',
  topic_ids: [],
  stage: 'active',
  criteria_sets: [
    { key: 'specimen-a-1', family: 'specimen-a', label: '模式基準 第1版', year: 2001, issuer: '表示見本（実在しない発行主体）', issuer_en: 'Layout specimen', region: 'international', predecessor: null, edition_labels: ['模式基準 第1版'] },
    { key: 'specimen-a-2', family: 'specimen-a', label: '模式基準 第2版', year: 2002, issuer: '表示見本（実在しない発行主体）', issuer_en: 'Layout specimen', region: 'international', predecessor: 'specimen-a-1', edition_labels: ['模式基準 第2版'] },
  ],
  pages: [
    { id: 'specimen', type: 'overview', segment: null, title: '表示見本：概念のページ', intent: '表示確認', priority: 1 },
    { id: 'specimen-criteria-2', type: 'criteria', segment: 'criteria-2', title: '表示見本：模式基準 第2版', intent: '表示確認', criteria_set: 'specimen-a-2', criteria_kind: 'diagnostic', priority: 1 },
    { id: 'specimen-criteria-1', type: 'criteria', segment: 'criteria-1', title: '表示見本：模式基準 第1版', intent: '表示確認', criteria_set: 'specimen-a-1', criteria_kind: 'diagnostic', priority: 2 },
    { id: 'specimen-comparison', type: 'comparison', segment: 'comparison', title: '表示見本：第2版と第1版の比較', intent: '表示確認', compares: ['specimen-a-2', 'specimen-a-1'], priority: 1 },
  ],
};

export const REFERENCE_CLUSTERS: ReferenceCluster[] = [
  ...(process.env['DESIGN_SPECIMEN'] === 'true' ? [SPECIMEN_CLUSTER] : []),
  SARCOPENIA,
  FRAILTY,
  MALNUTRITION,
  DYSPHAGIA,
  ORAL_FUNCTION,
  CGA,
  PHYSICAL_FUNCTION,
  DEMENTIA,
  DELIRIUM,
  MEDICATION,
  planned('osteoporosis', '骨粗鬆症', 'Osteoporosis', '診断・骨折リスク評価・治療適応の区別', ['osteoporosis'], [
    ['osteoporosis', 'criteria', null, '骨粗鬆症の診断基準', '原発性骨粗鬆症の診断基準と骨折リスク評価', 'diagnostic'],
  ]),
  FALLS,
  // バックログ R18（2026-12-01 の照合で目録の抜けとして見つかった）
  planned('pressure-injury', '褥瘡', 'Pressure injury', '定義・発生リスクの評価・重症度の分類の区別', ['pressure-injury'], [
    ['pressure-injury', 'overview', null, '褥瘡とは', '褥瘡の定義・発生要因・評価の流れ'],
    ['pressure-injury-assessment', 'assessment', 'assessment', '褥瘡のリスク評価と重症度の分類', 'リスク評価の尺度と重症度の分類の用途・版'],
  ]),
  // 2026-12-11 本人の要望で目次の予定に追加（重要領域）。目次の見出しだけで、医学本文・基準の値は置かない。
  // 公開版では名前と状態だけを出す（index_labels は付けない）。本人が挙げた語（5Ms・ICOPE、尿失禁・便秘、難聴・視力低下）は名前に含める
  planned('care-frameworks', '診療の枠組み（5Ms・ICOPE）', 'Frameworks for geriatric care', '高齢者の診療・ケアを組み立てる枠組みと、内在的能力の評価の区別', [], [
    ['care-frameworks', 'overview', null, '高齢者診療の枠組みとは', '高齢者の診療・ケアの全体を組み立てる枠組みの考え方'],
    ['care-frameworks-5ms', 'overview', 'geriatric-5ms', '老年医学の5つのM（Geriatric 5Ms）', 'Geriatric 5Ms の各要素と使い方'],
    ['care-frameworks-icope', 'screening', 'icope', 'ICOPE（WHO の内在的能力の評価）', 'ICOPE のスクリーニングと評価の流れ'],
  ]),
  planned('advance-care-planning', 'アドバンス・ケア・プランニング', 'Advance care planning', '定義・話し合いの進め方・事前指示との区別', [], [
    ['advance-care-planning', 'overview', null, 'アドバンス・ケア・プランニング（ACP）とは', 'ACP の定義と、事前指示・人生会議との関係'],
  ]),
  planned('continence', '排泄障害（尿失禁・便秘）', 'Urinary incontinence and constipation', '尿失禁と便秘の定義・評価・診断基準の区別', [], [
    ['continence', 'overview', null, '高齢者の排泄障害とは', '尿失禁・便秘の定義と評価の流れ'],
    ['continence-urinary-incontinence', 'assessment', 'urinary-incontinence', '尿失禁の評価（ICIQ-SF）', '尿失禁の病型と質問票の用途'],
    ['continence-constipation', 'criteria', 'constipation', '便秘の診断基準（Rome IV）', '機能性便秘の診断基準と便の形状の評価', 'diagnostic'],
  ]),
  planned('sensory', '感覚器（難聴・視力低下）', 'Hearing and vision impairment', '難聴・視力低下の評価とスクリーニングの区別', [], [
    ['sensory', 'overview', null, '高齢者の難聴・視力低下とは', '加齢に伴う難聴・視力低下の評価の流れ'],
    ['sensory-hearing', 'screening', 'hearing', '難聴のスクリーニング（HHIE-S）', '聴覚のスクリーニングの方法と質問票の用途'],
    ['sensory-vision', 'screening', 'vision', '視力低下のスクリーニング', '視力のスクリーニングの方法と受診の目安の考え方'],
  ]),
];

// ------------------------------------------------------------------
// 参照用の関数（純粋）
// ------------------------------------------------------------------
export interface PageRef { cluster: ReferenceCluster; page: CatalogPage }

export function clusterById(id: string): ReferenceCluster | undefined {
  return REFERENCE_CLUSTERS.find((c) => c.id === id);
}

export function findPage(pageId: string): PageRef | undefined {
  for (const cluster of REFERENCE_CLUSTERS) {
    const page = cluster.pages.find((p) => p.id === pageId);
    if (page) return { cluster, page };
  }
  return undefined;
}

export function pagePath(ref: PageRef): string {
  return ref.page.segment ? `/reference/${ref.cluster.id}/${ref.page.segment}/` : `/reference/${ref.cluster.id}/`;
}

/** 目録にない concept 資産（今後の追加分）の URL。目録への登録を促すため、テストで検出する */
export function pathForSlug(slug: string): string {
  const ref = findPage(slug);
  return ref ? pagePath(ref) : `/reference/${slug}/`;
}

export function criteriaSet(cluster: ReferenceCluster, key: string): CriteriaSet | undefined {
  return cluster.criteria_sets.find((s) => s.key === key);
}

/** 同じ系列の版（新しい順） */
export function familyEditions(cluster: ReferenceCluster, setKey: string): CriteriaSet[] {
  const set = criteriaSet(cluster, setKey);
  if (!set) return [];
  return cluster.criteria_sets.filter((s) => s.family === set.family).sort((a, b) => b.year - a.year || b.key.localeCompare(a.key));
}

/** 版の前後：newer（直後の版。最新なら null）、older（直前の版）、latest（系列の最新） */
export function editionNeighbours(cluster: ReferenceCluster, setKey: string): { newer: CriteriaSet | null; older: CriteriaSet | null; latest: CriteriaSet | null; isLatest: boolean } {
  const set = criteriaSet(cluster, setKey);
  if (!set) return { newer: null, older: null, latest: null, isLatest: false };
  const newer = cluster.criteria_sets.find((s) => s.predecessor === set.key) ?? null;
  const older = set.predecessor ? criteriaSet(cluster, set.predecessor) ?? null : null;
  const latest = familyEditions(cluster, setKey)[0] ?? null;
  return { newer, older, latest, isLatest: latest?.key === set.key };
}

/** 基準セットを担当する基準ページ */
export function pageForSet(cluster: ReferenceCluster, setKey: string): CatalogPage | undefined {
  return cluster.pages.find((p) => p.type === 'criteria' && p.criteria_set === setKey)
    ?? cluster.pages.find((p) => p.criteria_set === setKey);
}

/** 基準セットを含む比較ページ */
export function comparisonsFor(cluster: ReferenceCluster, setKey: string): CatalogPage[] {
  return cluster.pages.filter((p) => p.type === 'comparison' && p.compares?.includes(setKey));
}

/** 受け渡しの edition 表記から基準セットを引く */
export function setForEdition(cluster: ReferenceCluster, edition: string): CriteriaSet | undefined {
  return cluster.criteria_sets.find((s) => s.edition_labels.includes(edition));
}

export function clusterForTopic(topicId: string): ReferenceCluster[] {
  return REFERENCE_CLUSTERS.filter((c) => c.topic_ids.includes(topicId));
}

/**
 * テーマから Reference への導線（UI-08）。領域ごとに、公開中のページがあればそのページへ、まだ1ページもなければ公開の目録（/reference/#領域）へ。
 * ある領域のページが公開されても、ほかの未公開の領域への案内は消さない。未承認の本文の URL は出さない（published に入れない）。
 */
export function topicReferenceLinks(
  clusters: ReferenceCluster[],
  published: (c: ReferenceCluster) => { path: string; title: string }[],
): { pages: { path: string; title: string }[]; catalog: { id: string; href: string; name: string }[] } {
  const pages: { path: string; title: string }[] = [];
  const catalog: { id: string; href: string; name: string }[] = [];
  for (const c of clusters) {
    const p = published(c);
    if (p.length) pages.push(...p);
    else if (c.stage === 'active') catalog.push({ id: c.id, href: `/reference/#${c.id}`, name: c.name });
  }
  return { pages, catalog };
}

export interface Crumb { label: string; href: string }
export function breadcrumbs(ref: PageRef): Crumb[] {
  const crumbs: Crumb[] = [
    { label: 'ホーム', href: '/' },
    { label: '基本概念・診断基準', href: '/reference/' },
  ];
  const overview = ref.cluster.pages.find((p) => p.segment === null);
  if (ref.page.segment !== null && overview) crumbs.push({ label: ref.cluster.name, href: pagePath({ cluster: ref.cluster, page: overview }) });
  crumbs.push({ label: ref.page.title, href: pagePath(ref) });
  return crumbs;
}

/** 目録の整合性（テスト・ビルドで使う）。問題の一覧を返す */
export function catalogProblems(clusters: ReferenceCluster[] = REFERENCE_CLUSTERS): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  const paths = new Set<string>();
  const slugRe = /^[a-z][a-z0-9-]*$/;
  const clusterIds = new Set<string>();
  for (const c of clusters) {
    if (!slugRe.test(c.id)) out.push(`cluster id ${c.id}`);
    if (clusterIds.has(c.id)) out.push(`duplicate cluster ${c.id}`);
    clusterIds.add(c.id);
    const roots = c.pages.filter((p) => p.segment === null);
    if (roots.length !== 1) out.push(`${c.id}: exactly one root page required (found ${roots.length})`);
    const setKeys = new Set(c.criteria_sets.map((s) => s.key));
    const labels = new Set<string>();
    for (const s of c.criteria_sets) {
      if (!slugRe.test(s.key)) out.push(`${c.id}: set key ${s.key}`);
      if (s.predecessor && !setKeys.has(s.predecessor)) out.push(`${c.id}: ${s.key} predecessor ${s.predecessor} missing`);
      if (s.predecessor) {
        const p = c.criteria_sets.find((x) => x.key === s.predecessor);
        if (p && (p.family !== s.family || p.year > s.year)) out.push(`${c.id}: ${s.key} predecessor must be an older edition of the same family`);
      }
      if (c.criteria_sets.filter((x) => x.predecessor && x.predecessor === s.key).length > 1) out.push(`${c.id}: ${s.key} has more than one successor`);
      for (const l of s.edition_labels) { if (labels.has(l)) out.push(`${c.id}: edition label ${l} used twice`); labels.add(l); }
    }
    for (const p of c.pages) {
      if (!slugRe.test(p.id)) out.push(`page id ${p.id}`);
      if (ids.has(p.id)) out.push(`duplicate page id ${p.id}`);
      ids.add(p.id);
      if (p.segment !== null && !slugRe.test(p.segment)) out.push(`${p.id}: segment ${p.segment}`);
      const path = pagePath({ cluster: c, page: p });
      if (paths.has(path)) out.push(`duplicate path ${path}`);
      paths.add(path);
      if (p.type === 'criteria' && c.stage === 'active' && (!p.criteria_set || !setKeys.has(p.criteria_set))) out.push(`${p.id}: criteria page needs a known criteria_set`);
      if (p.criteria_set && !setKeys.has(p.criteria_set)) out.push(`${p.id}: unknown criteria_set ${p.criteria_set}`);
      if (p.type === 'comparison' && c.stage === 'active') {
        if (!p.compares || p.compares.length < 2) out.push(`${p.id}: comparison needs two or more sets`);
        for (const k of p.compares ?? []) if (!setKeys.has(k)) out.push(`${p.id}: unknown compared set ${k}`);
      }
      if (!p.title.trim() || !p.intent.trim()) out.push(`${p.id}: title and intent required`);
    }
    if (c.stage === 'active') for (const s of c.criteria_sets) if (!c.pages.some((p) => p.criteria_set === s.key)) out.push(`${c.id}: set ${s.key} has no page`);
  }
  return out;
}
