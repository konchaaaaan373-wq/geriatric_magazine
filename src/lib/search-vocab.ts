/**
 * 検索の同義語・略語（日本語・英語・略語を同じ語として扱う）。U03。
 *
 * - 医学的な主張ではなく、検索のための語の対応。公開版で訳題（AI 下書き）を出さない間も、
 *   日本語の語で英語の原題の研究を引けるようにする
 * - 英語は語幹で書いてよい（部分一致で探すため。例：hospitali → hospitalized / hospitalisation）
 * - 部分一致で誤って当たりやすい短い英語（start、fall 単独など）は入れない
 * - 略語は大文字で書く（ADL・MCI など）。大文字だけの語は前後が英数字でないときだけ当てる（deadline の adl に当てない。src/lib/search.ts）
 */
export const SYNONYM_GROUPS: readonly (readonly string[])[] = [
  // 老年医学の基本概念・評価
  ['フレイル', '虚弱', 'frailty', 'frail'],
  ['プレフレイル', 'pre-frailty', 'prefrailty', 'prefrail'],
  ['サルコペニア', '筋減少症', 'sarcopenia'],
  ['高齢者総合機能評価', '総合機能評価', '高齢者機能評価', 'CGA', 'comprehensive geriatric assessment', 'geriatric assessment'],
  ['日常生活動作', 'ADL', 'activities of daily living'],
  ['手段的日常生活動作', 'IADL', 'instrumental activities of daily living'],
  ['内在的能力', 'intrinsic capacity'],
  // 2026-12-11 にトップから引けるようにした領域（目次は準備中）
  ['ICOPE', 'integrated care for older people'],
  ['Geriatric 5Ms', '5Ms'],
  ['アドバンス・ケア・プランニング', 'ACP', '人生会議', 'advance care planning'],
  ['尿失禁', 'urinary incontinence'],
  ['便秘', 'constipation'],
  ['難聴', 'hearing loss', 'hearing impairment'],
  ['視力低下', '視覚障害', 'vision impairment', 'visual impairment'],
  ['社会的フレイル', 'social frailty'],
  ['移動能力', '移動障害', 'mobility'],
  ['身体機能', 'physical function', 'functional capacity'],
  ['機能低下', 'functional decline'],
  ['低栄養', '栄養障害', 'malnutrition', 'undernutrition'],
  ['嚥下障害', '摂食嚥下', '嚥下', 'dysphagia', 'swallowing'],
  ['口腔', 'oral health'],
  // 低栄養・嚥下・口腔機能の基準と評価（Reference の4クラスタ。別の基準どうしは同じ語にしない）
  ['GLIM基準', 'GLIM', 'Global Leadership Initiative on Malnutrition'],
  ['簡易栄養状態評価表', 'MNA-SF', 'MNA', 'Mini Nutritional Assessment'],
  ['嚥下調整食', 'texture-modified', 'dysphagia diet'],
  ['とろみ', 'thickened liquid', 'thickened fluid'],
  ['誤嚥性肺炎', 'aspiration pneumonia'],
  ['嚥下造影', 'videofluoro'],
  ['嚥下内視鏡', 'FEES', 'fiberoptic endoscopic evaluation of swallowing'],
  ['オーラルフレイル', 'oral frailty'],
  ['口腔機能低下症', 'oral hypofunction'],
  ['筋肉量', '骨格筋量', 'muscle mass'],
  ['握力', 'grip strength', 'handgrip'],
  ['歩行速度', 'gait speed', 'walking speed'],
  // 評価法の略語と正式名（2026-12-23：題が正式名だけのページを略語で引けるようにする）
  ['CFS', 'Clinical Frailty Scale', '臨床虚弱尺度'],
  ['Frailty Index', 'FI'],
  ['TUG', 'Timed Up and Go', 'Timed Up & Go'],
  ['VF', '嚥下造影検査'],
  ['VE', '嚥下内視鏡検査'],
  ['転倒', 'falls', 'fall risk'],
  ['骨折', 'fracture'],
  ['骨粗鬆症', 'osteoporosis'],
  ['せん妄', 'delirium'],
  ['認知症', 'dementia'],
  ['軽度認知障害', 'MCI', 'mild cognitive impairment'],
  ['認知機能障害', '認知機能低下', 'cognitive impairment', 'cognitively impaired', 'cognitive decline'],
  ['抑うつ', 'うつ病', 'depression', 'depressive'],
  ['孤独', 'loneliness'],
  ['社会的孤立', 'social isolation'],
  ['多疾患併存', 'マルチモビディティ', '多病', 'multimorbidity', 'multi-morbidity', 'multimorbid'],
  // 薬
  ['ポリファーマシー', '多剤併用', '多剤服用', 'polypharmacy'],
  ['過剰多剤併用', 'hyperpolypharmacy'],
  ['減処方', 'デプリスクライビング', '処方の削減', '減薬', 'deprescribing', 'deprescribe'],
  ['不適切処方', '潜在的不適切薬', '不適切な薬', 'potentially inappropriate medication', 'inappropriate medication', 'inappropriate prescri'],
  ['服薬レビュー', '処方の見直し', '薬剤レビュー', 'medication review'],
  ['薬物有害事象', '薬物有害反応', '副作用', 'adverse drug reaction', 'adverse drug event'],
  ['薬剤師', 'pharmacist'],
  ['降圧薬', '降圧治療', 'antihypertensive'],
  ['高血圧', '血圧', 'hypertensi', 'blood pressure'],
  ['糖尿病', 'diabetes', 'diabetic'],
  ['心不全', 'heart failure'],
  // 介入
  ['運動', '運動療法', 'トレーニング', 'exercise', 'training'],
  ['身体活動', 'physical activity'],
  ['リハビリテーション', 'リハビリ', 'rehabilitation'],
  ['多要素介入', '多因子介入', 'multicomponent', 'multifactorial', 'multimodal'],
  ['教育', 'education', 'educational'],
  // 場面
  ['入院', '入院患者', 'hospitali', 'inpatient', 'admitted to hospital', 'hospital admission'],
  ['救急', '救急外来', 'emergency department'],
  ['在宅', '自宅', 'home-based', 'at home', 'home care'],
  ['地域在住', '地域', 'community-dwelling', 'community dwelling'],
  ['介護施設', '長期療養施設', '高齢者施設', 'long-term care', 'nursing home', 'care home'],
  ['プライマリケア', '一次医療', '診療所', 'primary care', 'general practice'],
  ['がん', '癌', '悪性腫瘍', 'cancer', 'oncology'],
  ['化学療法', '抗がん剤', 'chemotherapy'],
  // 意思決定・ケア
  ['アドバンス・ケア・プランニング', '人生会議', 'ACP', 'advance care planning'],
  ['緩和ケア', 'palliative care', 'palliative'],
  // 研究デザイン・指標
  ['ランダム化比較試験', '無作為化比較試験', '無作為化試験', 'ランダム化試験', 'RCT', 'randomized', 'randomised'],
  ['システマティックレビュー', '系統的レビュー', 'systematic review'],
  ['メタアナリシス', 'メタ解析', 'meta-analysis', 'meta analysis'],
  ['ガイドライン', '診療ガイドライン', 'guideline'],
  ['有病率', 'prevalence'],
  ['死亡', '死亡率', 'mortality'],
];

export type SynonymGroups = readonly (readonly string[])[];
