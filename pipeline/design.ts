/**
 * 取得元の出版種別から研究デザインの「暫定ラベル」を作る（規則による派生、原文未照合）。
 * 研究デザインを強さの単純な順位として扱わない。
 */
export type DesignCode =
  | 'guideline' | 'consensus' | 'network_meta_analysis' | 'systematic_review_meta_analysis' | 'systematic_review'
  | 'umbrella_review' | 'rct' | 'cluster_rct' | 'secondary_analysis_rct' | 'observational' | 'other';

export interface DesignValue {
  code: DesignCode;
  label_ja: string;
  basis: string;
}

export const DESIGN_LABELS: Record<DesignCode, string> = {
  guideline: '診療ガイドライン',
  consensus: 'コンセンサス・声明',
  network_meta_analysis: 'ネットワークメタアナリシス',
  systematic_review_meta_analysis: 'システマティックレビュー・メタアナリシス',
  systematic_review: 'システマティックレビュー',
  umbrella_review: 'アンブレラレビュー',
  rct: 'ランダム化比較試験',
  cluster_rct: 'クラスターランダム化試験',
  secondary_analysis_rct: 'ランダム化試験の二次解析',
  observational: '観察研究',
  other: 'その他',
};

export function designFromPublicationTypes(pubtypes: string[], title = ''): DesignValue | null {
  const has = (t: string) => pubtypes.includes(t);
  const t = title.toLowerCase();
  let code: DesignCode | null = null;
  if (has('Practice Guideline') || has('Guideline')) code = has('Consensus Statement') ? 'consensus' : 'guideline';
  else if (has('Consensus Statement')) code = 'consensus';
  else if (has('Network Meta-Analysis')) code = 'network_meta_analysis';
  else if (has('Meta-Analysis')) code = 'systematic_review_meta_analysis';
  else if (has('Systematic Review')) code = t.includes('umbrella review') ? 'umbrella_review' : 'systematic_review';
  else if (has('Randomized Controlled Trial')) code = t.includes('secondary analysis') ? 'secondary_analysis_rct' : t.includes('cluster') ? 'cluster_rct' : 'rct';
  else if (has('Observational Study')) code = 'observational';
  if (!code) return null;
  return { code, label_ja: DESIGN_LABELS[code], basis: 'PubMed publication type（原文未照合）' };
}
