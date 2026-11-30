/**
 * 論説の企画（ADR-0013）。題名と論じる対象だけを置く（医学的主張を含まない）。
 * 本文は非公開の下書き（perspective-draft/1）から取り込み、人の承認を経たものだけを公開する。
 * Expert Opinion として公開するには、実在の執筆者の署名と承認が必要（DB が強制）。
 */
export interface PerspectivePlan { id: string; title: string; format: 'critical_review' | 'editorial' | 'expert_opinion' | 'hot_topic'; reference_pages: string[]; questions: string[] }

export const PERSPECTIVE_PLANS: PerspectivePlan[] = [
  {
    id: 'awgs-2025-critical-review',
    title: 'AWGS 2025をどう読むか：新基準の妥当性と課題',
    format: 'critical_review',
    reference_pages: ['sarcopenia-awgs-2025', 'sarcopenia-awgs-2019', 'sarcopenia-awgs-comparison'],
    // 論点（問いの形。答え・評価はここに書かない）
    questions: [
      '新基準の優れた点と問題点は何か',
      '2019年基準からの変更は学術的に妥当か',
      '診断該当率と再分類にどのような影響があるか',
      '対象年齢の拡張はどのような意義を持つか',
      'DXA・BIA と筋量の補正法にどのような課題があるか',
      '診断基準と予後予測の関係をどう考えるか',
      '日本人高齢者への外的妥当性はあるか',
      '臨床実践と疫学研究にどのような影響があるか',
      '今後どのような検証研究が必要か',
    ],
  },
];
