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
  criteria: '診断基準',
  comparison: '比較',
  screening: 'スクリーニング',
  measurement: '評価方法',
  assessment: '評価尺度',
  history: '変遷',
};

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
}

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
  criteria_sets: [
    { key: 'awgs-2014', family: 'awgs', label: 'AWGS 2014', year: 2014, issuer: 'アジアサルコペニアワーキンググループ', issuer_en: 'Asian Working Group for Sarcopenia', region: 'asia', predecessor: null, edition_labels: ['AWGS 2014'] },
    { key: 'awgs-2019', family: 'awgs', label: 'AWGS 2019', year: 2019, issuer: 'アジアサルコペニアワーキンググループ', issuer_en: 'Asian Working Group for Sarcopenia', region: 'asia', predecessor: 'awgs-2014', edition_labels: ['AWGS 2019'], note: '原著の刊行は2020年' },
    { key: 'awgs-2025', family: 'awgs', label: 'AWGS 2025', year: 2025, issuer: 'アジアサルコペニアワーキンググループ', issuer_en: 'Asian Working Group for Sarcopenia', region: 'asia', predecessor: 'awgs-2019', edition_labels: ['AWGS 2025'] },
    { key: 'ewgsop-2010', family: 'ewgsop', label: 'EWGSOP（2010）', year: 2010, issuer: '欧州サルコペニアワーキンググループ', issuer_en: 'European Working Group on Sarcopenia in Older People', region: 'europe', predecessor: null, edition_labels: ['EWGSOP 2010'] },
    { key: 'ewgsop2', family: 'ewgsop', label: 'EWGSOP2', year: 2019, issuer: '欧州サルコペニアワーキンググループ', issuer_en: 'European Working Group on Sarcopenia in Older People', region: 'europe', predecessor: 'ewgsop-2010', edition_labels: ['EWGSOP2', 'EWGSOP2 訂正版'], note: '2018年オンライン公開。訂正文あり' },
  ],
  pages: [
    { id: 'sarcopenia', type: 'overview', segment: null, title: 'サルコペニアとは', intent: 'サルコペニアの定義・概念・診断基準の全体像', priority: 1 },
    { id: 'sarcopenia-awgs-2025', type: 'criteria', segment: 'awgs-2025', title: 'AWGS 2025診断基準', intent: 'サルコペニア AWGS 2025 診断基準・カットオフ・測定条件', criteria_set: 'awgs-2025', priority: 1 },
    { id: 'sarcopenia-awgs-2019', type: 'criteria', segment: 'awgs-2019', title: 'AWGS 2019診断基準', intent: 'サルコペニア AWGS 2019 診断基準・症例発見・カットオフ', criteria_set: 'awgs-2019', priority: 1 },
    { id: 'sarcopenia-awgs-2014', type: 'criteria', segment: 'awgs-2014', title: 'AWGS 2014診断基準', intent: 'サルコペニア AWGS 2014 診断基準（過去の研究の解釈）', criteria_set: 'awgs-2014', priority: 2 },
    { id: 'sarcopenia-awgs-comparison', type: 'comparison', segment: 'awgs-2025-2019-2014', title: 'AWGS 2025・2019・2014の比較', intent: 'AWGS 新旧基準の違い・変更点', compares: ['awgs-2025', 'awgs-2019', 'awgs-2014'], priority: 1 },
    { id: 'sarcopenia-ewgsop2', type: 'criteria', segment: 'ewgsop2', title: 'EWGSOP2診断基準', intent: 'サルコペニア EWGSOP2 診断基準・重症度', criteria_set: 'ewgsop2', priority: 2 },
    { id: 'sarcopenia-ewgsop-2010', type: 'criteria', segment: 'ewgsop-2010', title: 'EWGSOP（2010）診断基準', intent: 'EWGSOP 初版の定義（過去の研究の解釈）', criteria_set: 'ewgsop-2010', priority: 3 },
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
  criteria_sets: [
    { key: 'fried-2001', family: 'fried', label: 'Friedの表現型モデル（CHS基準）', year: 2001, issuer: 'Cardiovascular Health Study の研究者', issuer_en: 'Cardiovascular Health Study investigators', region: 'north_america', predecessor: null, edition_labels: ['Fried 2001'] },
    // 旧版（改訂前の日本版CHS基準）は、原典で版と年を確かめてから基準セットとして足し、predecessor でつなぐ
    { key: 'j-chs-2020', family: 'j-chs', label: '改訂日本版CHS基準（J-CHS 2020）', year: 2020, issuer: '国立長寿医療研究センターの研究者', issuer_en: 'National Center for Geriatrics and Gerontology investigators', region: 'japan', predecessor: null, edition_labels: ['J-CHS 2020'] },
    { key: 'kihon-checklist', family: 'kihon-checklist', label: '基本チェックリスト', year: 2016, issuer: '厚生労働省（尺度）／妥当性研究の研究者', issuer_en: 'Ministry of Health, Labour and Welfare (instrument)', region: 'japan', predecessor: null, edition_labels: ['基本チェックリスト（Satake 2016）'], note: '年は妥当性研究の刊行年。尺度自体の制定年ではない' },
  ],
  pages: [
    { id: 'frailty', type: 'overview', segment: null, title: 'フレイルとは', intent: 'フレイルの定義・概念・評価法の全体像', priority: 1 },
    { id: 'frailty-j-chs-2020', type: 'criteria', segment: 'j-chs-2020', title: '改訂日本版CHS基準（J-CHS 2020）', intent: 'フレイル 診断基準 J-CHS 5項目と判定', criteria_set: 'j-chs-2020', priority: 1 },
    { id: 'frailty-fried-phenotype', type: 'criteria', segment: 'fried-phenotype', title: 'Friedの表現型モデル（CHS基準）', intent: 'フレイル 表現型 Fried 5項目', criteria_set: 'fried-2001', priority: 2 },
    { id: 'frailty-frailty-index', type: 'assessment', segment: 'frailty-index', title: 'Frailty Index（欠損累積モデル）', intent: 'Frailty Index の考え方と作成手順', priority: 2 },
    { id: 'frailty-clinical-frailty-scale', type: 'assessment', segment: 'clinical-frailty-scale', title: 'Clinical Frailty Scale（CFS）', intent: 'CFS の用途・段階・使用条件', priority: 2 },
    { id: 'frailty-kihon-checklist', type: 'assessment', segment: 'kihon-checklist', title: '基本チェックリストによるフレイル評価', intent: '基本チェックリスト フレイル 判定', criteria_set: 'kihon-checklist', priority: 2 },
    { id: 'frailty-assessment-comparison', type: 'comparison', segment: 'assessment-comparison', title: 'フレイル評価法の比較', intent: '表現型モデル・欠損累積・CFS・基本チェックリストの違いと選び方', compares: ['j-chs-2020', 'fried-2001', 'kihon-checklist'], priority: 1 },
    { id: 'frailty-domains', type: 'overview', segment: 'physical-social-cognitive', title: '身体的・社会的・認知的フレイル', intent: '社会的フレイル・認知的フレイルの定義', priority: 3 },
  ],
};

/** 目次のみ（ページ制作前）。展開の順序と検索意図の設計を残す */
const planned = (id: string, name: string, name_en: string, scope: string, topic_ids: string[], pages: [string, ReferencePageType, string | null, string, string][]): ReferenceCluster => ({
  id, name, name_en, scope, topic_ids, stage: 'planned', criteria_sets: [],
  pages: pages.map(([pid, type, segment, title, intent]) => ({ id: pid, type, segment, title, intent, priority: 3 })),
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
    { id: 'specimen-criteria-2', type: 'criteria', segment: 'criteria-2', title: '表示見本：模式基準 第2版', intent: '表示確認', criteria_set: 'specimen-a-2', priority: 1 },
    { id: 'specimen-criteria-1', type: 'criteria', segment: 'criteria-1', title: '表示見本：模式基準 第1版', intent: '表示確認', criteria_set: 'specimen-a-1', priority: 2 },
    { id: 'specimen-comparison', type: 'comparison', segment: 'comparison', title: '表示見本：第2版と第1版の比較', intent: '表示確認', compares: ['specimen-a-2', 'specimen-a-1'], priority: 1 },
  ],
};

export const REFERENCE_CLUSTERS: ReferenceCluster[] = [
  ...(process.env['DESIGN_SPECIMEN'] === 'true' ? [SPECIMEN_CLUSTER] : []),
  SARCOPENIA,
  FRAILTY,
  planned('malnutrition', '低栄養', 'Malnutrition', 'スクリーニングと診断の区別、GLIM基準、栄養評価', ['nutrition'], [
    ['malnutrition', 'overview', null, '高齢者の低栄養とは', '低栄養の定義・スクリーニングと診断の違い'],
    ['malnutrition-glim', 'criteria', 'glim', 'GLIM基準（低栄養の診断）', 'GLIM基準 表現型・病因・重症度'],
    ['malnutrition-screening', 'screening', 'screening', '低栄養のスクリーニング', 'MNA-SF などの用途と限界'],
  ]),
  planned('dysphagia', '嚥下障害', 'Dysphagia', '嚥下スクリーニング・評価法の用途差、嚥下調整食の分類', ['dysphagia'], [
    ['dysphagia', 'overview', null, '高齢者の嚥下障害とは', '摂食嚥下障害の定義と評価の流れ'],
    ['dysphagia-screening', 'screening', 'screening', '嚥下スクリーニングと評価法', 'RSST・水飲み試験・EAT-10 などの用途差'],
    ['dysphagia-diet-classification', 'comparison', 'diet-classification', '嚥下調整食の分類の比較', '学会分類と IDDSI の違い（単純な換算を避ける）'],
  ]),
  planned('oral-function', '口腔機能', 'Oral function', 'オーラルフレイルと口腔機能低下症の概念・評価・診断の違い', ['oral'], [
    ['oral-function', 'overview', null, 'オーラルフレイルと口腔機能低下症', '概念・評価・診断・対象の違い'],
  ]),
  planned('cga', '高齢者総合機能評価（CGA）', 'Comprehensive geriatric assessment', '定義・構成領域・実施の形・代表的な尺度', ['cga'], [
    ['cga', 'overview', null, '高齢者総合機能評価（CGA）とは', 'CGA の定義・構成・実施方法'],
    ['cga-adl-iadl', 'assessment', 'adl-iadl', 'ADL・IADLの評価尺度', 'Barthel Index・Lawton IADL などの用途と権利'],
  ]),
  planned('physical-function', '身体機能', 'Physical performance', 'SPPB・TUG・歩行速度・握力・椅子立ち上がりの測定条件と用途別の閾値', ['frailty'], [
    ['physical-function', 'measurement', null, '身体機能の測定方法', 'SPPB・TUG・歩行速度・握力の測定条件'],
  ]),
  planned('dementia', '認知症・MCI', 'Dementia and MCI', '診断の枠組みと評価尺度の用途差', ['dementia'], [
    ['dementia', 'overview', null, '認知症と軽度認知障害（MCI）の診断の枠組み', '診断基準・分類・評価尺度の用途'],
  ]),
  planned('delirium', 'せん妄', 'Delirium', '定義・症例発見・評価尺度・鑑別', ['delirium'], [
    ['delirium', 'overview', null, 'せん妄とは', '定義・症例発見・評価'],
    ['delirium-assessment', 'assessment', 'assessment', 'せん妄の評価尺度（CAM・4AT など）', '尺度の用途・適用状況・権利'],
  ]),
  planned('medication', '薬剤・ポリファーマシー', 'Medication and polypharmacy', 'PIM の基準（Beers・STOPP/START・国内指針）の版・対象・違い', ['polypharmacy'], [
    ['medication', 'overview', null, '高齢者の薬物療法とポリファーマシー', 'ポリファーマシーの定義と評価の考え方'],
    ['medication-pim-criteria', 'comparison', 'pim-criteria', '高齢者の不適切処方の基準の比較', 'Beers・STOPP/START・国内指針の版と対象'],
  ]),
  planned('osteoporosis', '骨粗鬆症', 'Osteoporosis', '診断・骨折リスク評価・治療適応の区別', ['osteoporosis'], [
    ['osteoporosis', 'criteria', null, '骨粗鬆症の診断基準', '原発性骨粗鬆症の診断基準と骨折リスク評価'],
  ]),
  planned('falls', '転倒', 'Falls', '転倒リスク評価・予防・ガイドライン', ['falls'], [
    ['falls', 'overview', null, '高齢者の転倒リスク評価', 'リスク評価の方法と予防のガイドライン'],
  ]),
  // バックログ R18（2026-12-01 の照合で目録の抜けとして見つかった）
  planned('pressure-injury', '褥瘡', 'Pressure injury', '定義・発生リスクの評価・重症度の分類の区別', ['pressure-injury'], [
    ['pressure-injury', 'overview', null, '褥瘡とは', '褥瘡の定義・発生要因・評価の流れ'],
    ['pressure-injury-assessment', 'assessment', 'assessment', '褥瘡のリスク評価と重症度の分類', 'リスク評価の尺度と重症度の分類の用途・版'],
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
