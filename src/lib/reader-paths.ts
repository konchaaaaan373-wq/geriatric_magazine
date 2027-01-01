import type { EditorialPage } from '../../pipeline/editorial-publication';
import { editorialForSlug, scaleIndexPath } from './editorial';
import { SCALES, SCALE_CASE, SCALE_GROUPS, SCALE_INDEX_NAME } from './scale-index';
import { measureTools } from './measure-tools';
import { toolPages } from './tool-pages';

// 読み終えた人が次に進む道（確認用のビルドだけ。ADR-0021 追補）。
// 問いは行き先を選ぶための言葉で、医学的な主張や、結果に応じた診療の指示は書かない。
// 行き先の書き方：解説の slug ／ '#id'＝尺度・基準の一覧の該当箇所 ／ 'tool:id'＝計算ツール

/** context は、見出しから明らかなので画面には出さず、読み上げにだけ入れる言葉。 */
export interface OnwardItem { ask?: string; context?: string; label: string; href: string }
type Step = readonly [ask: string, to: string];

export const NEXT: Readonly<Record<string, readonly Step[]>> = {
  // フレイル
  frailty: [['5項目で判定する', 'frailty-j-chs-2020'], ['該当数から区分をみる', 'tool:j-chs-2020'], ['評価法を目的から選ぶ', 'frailty-assessment-choice'], ['身体以外の面をみる', 'frailty-domains'], ['4つの評価法を見比べる', '#frailty']],
  'frailty-j-chs-2020': [['もとになった基準との違い', 'fried-phenotype'], ['間をあけて判定し直す', 'prefrailty-over-time'], ['普段の状態を残す', 'clinical-frailty-scale'], ['質問票で困りごとを拾う', 'kihon-checklist'], ['ほかの評価法も考える', 'frailty-assessment-choice'], ['歩いた距離と秒数から速さを出す', 'tool:gait-speed']],
  'fried-phenotype': [['日本の基準で判定する', 'frailty-j-chs-2020'], ['質問票で困りごとを拾う', 'kihon-checklist'], ['普段の状態を残す', 'clinical-frailty-scale'], ['生活上の障害と分ける', 'frailty-and-disability'], ['欠損を数える方法と比べる', 'frailty-index'], ['ほかの評価法も考える', 'frailty-assessment-choice']],
  'frailty-index': [['判定の5項目と比べる', 'fried-phenotype'], ['臨床判断の尺度と比べる', 'clinical-frailty-scale'], ['評価法を目的から選ぶ', 'frailty-assessment-choice'], ['ほかの評価法を見比べる', '#frailty']],
  'clinical-frailty-scale': [['入院前の様子を聞く', 'functional-baseline'], ['生活上の障害と分ける', 'frailty-and-disability'], ['今の手助けを記録する', 'barthel-index'], ['欠損を数える方法と比べる', 'frailty-index'], ['質問票で困りごとを拾う', 'kihon-checklist'], ['身体面を5項目で判定する', 'frailty-j-chs-2020'], ['ほかの評価法も考える', 'frailty-assessment-choice']],
  'kihon-checklist': [['身体面を5項目で判定する', 'frailty-j-chs-2020'], ['論文のフレイルを読む', 'fried-phenotype'], ['普段の状態を残す', 'clinical-frailty-scale'], ['栄養のおそれを拾う', 'mna-sf-scope'], ['外出や交流の目標につなぐ', 'social-participation-goals'], ['ほかの評価法も考える', 'frailty-assessment-choice']],
  'frailty-domains': [['25項目の質問票を使う', 'kihon-checklist'], ['人との関わりをみる', 'social-participation-goals'], ['評価法を目的から選ぶ', 'frailty-assessment-choice'], ['ほかの評価法を見比べる', '#frailty']],
  'prefrailty-over-time': [['5項目の測り方をそろえる', 'frailty-j-chs-2020'], ['5項目を確認したあとで区分をみる', 'tool:j-chs-2020'], ['生活の変化もみる', 'frailty-and-disability'], ['J-CHSの要点に戻る', '#j-chs']],
  'frailty-and-disability': [['生活の動作を確かめる', 'basic-adl'], ['普段の状態を残す', 'clinical-frailty-scale'], ['欠損を数える方法を知る', 'frailty-index'], ['CFSとBarthelを分ける', '#pairs']],
  'frailty-assessment-choice': [['9つの尺度を目的から引く', '#purposes'], ['身体面を5項目で判定する', 'frailty-j-chs-2020'], ['該当数から区分をみる', 'tool:j-chs-2020'], ['身体以外の面をみる', 'frailty-domains'], ['フレイルの定義に戻る', 'frailty'], ['取り違えを避ける', '#pairs']],
  // サルコペニア
  sarcopenia: [['診断の基準値を引く', 'sarcopenia-awgs-2025'], ['測定値を基準値と比べる', 'tool:awgs-2025'], ['握力の測り方をそろえる', 'sarcopenia-grip'], ['肥満を伴うときの考え方', 'sarcopenic-obesity'], ['アジアと欧州を見比べる', '#sarcopenia']],
  'sarcopenia-awgs-2025': [['定義から読む', 'sarcopenia'], ['50〜64歳をどう扱うか', 'sarcopenia-midlife'], ['歩行速度の位置づけ', 'sarcopenia-body-performance'], ['2019年版の「可能性」', 'sarcopenia-possible'], ['肥満を伴うときの考え方', 'sarcopenic-obesity'], ['欧州の基準と比べる', 'sarcopenia-ewgsop2'], ['栄養も評価する', 'glim-diagnosis']],
  'sarcopenia-ewgsop2': [['アジアの基準と比べる', 'sarcopenia-awgs-2025'], ['定義から読む', 'sarcopenia'], ['握力の測り方をそろえる', 'sarcopenia-grip'], ['筋量をDXAで測る', 'sarcopenia-dxa'], ['歩行速度の位置づけ', 'sarcopenia-body-performance'], ['歩行の測り方を比べる', 'gait-speed-vs-tug'], ['歩いた距離と秒数から速さを出す', 'tool:gait-speed']],
  'awgs-2019-to-2025': [['最新版の値を引く', 'sarcopenia-awgs-2025'], ['測定値を2025年版と比べる', 'tool:awgs-2025'], ['2019年版の「可能性」', 'sarcopenia-possible'], ['加わった年齢層', 'sarcopenia-midlife'], ['欧州の基準も見比べる', '#sarcopenia']],
  'sarcopenia-possible': [['版ごとの変化をたどる', 'awgs-2019-to-2025'], ['最新版の値を引く', 'sarcopenia-awgs-2025'], ['握力の測り方をそろえる', 'sarcopenia-grip'], ['AWGSの要点を引く', '#awgs']],
  'sarcopenia-grip': [['測った値を基準値と比べる', 'tool:awgs-2025'], ['基準値の表を引く', 'sarcopenia-awgs-2025'], ['筋量も測る', 'sarcopenia-bia'], ['アジアと欧州を見比べる', '#sarcopenia']],
  'sarcopenia-dxa': [['BIAの値と比べるとき', 'sarcopenia-bia'], ['基準値の表を引く', 'sarcopenia-awgs-2025'], ['握力と筋量の値がそろったら比べる', 'tool:awgs-2025'], ['AWGSの要点を引く', '#awgs']],
  'sarcopenia-bia': [['DXAの値と比べるとき', 'sarcopenia-dxa'], ['基準値の表を引く', 'sarcopenia-awgs-2025'], ['握力と筋量の値がそろったら比べる', 'tool:awgs-2025'], ['AWGSの要点を引く', '#awgs']],
  'sarcopenia-body-performance': [['診断の組み立てを確かめる', 'sarcopenia-awgs-2025'], ['歩行の測り方を比べる', 'gait-speed-vs-tug'], ['版ごとの扱いをたどる', 'awgs-2019-to-2025'], ['欧州での扱いをみる', 'sarcopenia-ewgsop2'], ['歩いた距離と秒数から速さを出す', 'tool:gait-speed']],
  'sarcopenia-midlife': [['50〜64歳の値を引く', 'sarcopenia-awgs-2025'], ['年齢・握力・筋量がそろったら比べる', 'tool:awgs-2025'], ['版ごとの変化をたどる', 'awgs-2019-to-2025'], ['AWGSの要点を引く', '#awgs']],
  'sarcopenic-obesity': [['筋力と筋量の基準を引く', 'sarcopenia-awgs-2025'], ['体組成をDXAで測る', 'sarcopenia-dxa'], ['BMIだけで見ない理由', 'low-bmi-and-malnutrition'], ['アジアと欧州を見比べる', '#sarcopenia']],
  // 栄養
  'malnutrition-overview': [['スクリーニングと診断を分ける', 'nutrition-screening-vs-diagnosis'], ['診断の条件を確かめる', 'glim-diagnosis'], ['体重減少の経過を聞く', 'involuntary-weight-loss'], ['水分も別にみる', 'nutrition-and-hydration'], ['血液検査の値を読む', 'albumin-and-nutrition'], ['2つの道具の役割を見比べる', '#nutrition']],
  'glim-diagnosis': [['スクリーニングと診断を分ける', 'nutrition-screening-vs-diagnosis'], ['BMIだけで見ない理由', 'low-bmi-and-malnutrition'], ['体重減少の経過を聞く', 'involuntary-weight-loss'], ['食事量と吸収を分ける', 'low-intake-or-assimilation'], ['MNA-SFで拾う', 'mna-sf-scope'], ['筋量の低下も評価する', 'sarcopenia-awgs-2025'], ['体重の変化の割合とBMIを出す', 'tool:weight-change']],
  'nutrition-screening-vs-diagnosis': [['拾うときに使う', 'mna-sf-scope'], ['診断するときに使う', 'glim-diagnosis'], ['体重減少の経過を聞く', 'involuntary-weight-loss'], ['MNA-SFとGLIMを取り違えない', '#pairs'], ['GNRIの値が合わないとき', 'gnri-two-answers']],
  'mna-sf-scope': [['診断につなぐ', 'glim-diagnosis'], ['スクリーニングと診断を分ける', 'nutrition-screening-vs-diagnosis'], ['体重減少の経過を聞く', 'involuntary-weight-loss'], ['BMIだけで見ない理由', 'low-bmi-and-malnutrition'], ['生活全体の質問票を使う', 'kihon-checklist'], ['食事の準備から見直す', 'food-access-and-intake']],
  'involuntary-weight-loss': [['食事量と吸収を分ける', 'low-intake-or-assimilation'], ['低栄養の診断につなぐ', 'glim-diagnosis'], ['食事の準備から見直す', 'food-access-and-intake'], ['栄養の尺度を見比べる', '#nutrition'], ['測った2つの体重から割合を出す', 'tool:weight-change'], ['クレアチニンも下がったとき', 'creatinine-falls-belt-loosens']],
  'low-bmi-and-malnutrition': [['診断の条件を確かめる', 'glim-diagnosis'], ['筋量との関係をみる', 'sarcopenic-obesity'], ['血液検査の値を読む', 'albumin-and-nutrition'], ['GLIMの要点を引く', '#glim'], ['BMIと体重の変化を並べて出す', 'tool:weight-change']],
  'albumin-and-nutrition': [['診断の条件を確かめる', 'glim-diagnosis'], ['BMIだけで見ない理由', 'low-bmi-and-malnutrition'], ['低栄養の全体像に戻る', 'malnutrition-overview'], ['GLIMの要点を引く', '#glim'], ['GNRIが低いままのとき', 'gnri-low-after-eating-again']],
  'low-intake-or-assimilation': [['食事の準備から見直す', 'food-access-and-intake'], ['食べる様子を観察する', 'eating-observation'], ['診断の条件を確かめる', 'glim-diagnosis'], ['GLIMの要点を引く', '#glim'], ['食事が戻った後の値を読む', 'gnri-low-after-eating-again']],
  'nutrition-and-hydration': [['低栄養の全体像に戻る', 'malnutrition-overview'], ['食べる様子を観察する', 'eating-observation'], ['とろみや形態の表し方', 'iddsi-texture'], ['栄養の尺度を見比べる', '#nutrition']],
  'food-access-and-intake': [['買い物や調理の変化をみる', 'instrumental-adl'], ['在宅の支援先を整理する', 'community-support-map'], ['栄養のおそれを拾う', 'mna-sf-scope'], ['MNA-SFの要点を引く', '#mna-sf']],
  // CGA・生活機能
  'cga-overview': [['短い評価の後に深める', 'cga-screening-depth'], ['生活の動作を確かめる', 'basic-adl'], ['暮らしの支えを聞く', 'cga-social-context'], ['本人の目標につなぐ', 'functional-goals'], ['研究の転帰を読む', 'alive-at-home-outcome'], ['WHOの枠組みと比べる', 'icope-overview'], ['9つの尺度を目的から引く', '#purposes']],
  'barthel-index': [['ADLの範囲を確かめる', 'basic-adl'], ['買い物や服薬もみる', 'instrumental-adl'], ['「できる」と「している」を分ける', 'capacity-vs-performance'], ['入院前の様子を聞く', 'functional-baseline'], ['評価全体に位置づける', 'cga-overview'], ['急な病気の前の状態を残す', 'clinical-frailty-scale']],
  'basic-adl': [['点で記録する', 'barthel-index'], ['買い物や服薬もみる', 'instrumental-adl'], ['「できる」と「している」を分ける', 'capacity-vs-performance'], ['Barthelの要点を引く', '#barthel']],
  'instrumental-adl': [['基本の動作に戻る', 'basic-adl'], ['服薬のつまずきをみる', 'taking-medications-daily'], ['認知機能の変化を聞く', 'cognition-informant-history'], ['評価全体に位置づける', 'cga-overview'], ['Barthelで見えない範囲', '#barthel']],
  'capacity-vs-performance': [['点で記録する', 'barthel-index'], ['入院前の様子を聞く', 'functional-baseline'], ['本人の目標につなぐ', 'functional-goals'], ['CFSとBarthelを分ける', '#pairs']],
  'alive-at-home-outcome': [['評価の中身を知る', 'cga-overview'], ['短い評価の後に深める', 'cga-screening-depth'], ['退院後の連絡先をそろえる', 'home-transition-first-contact']],
  'cga-screening-depth': [['評価全体に位置づける', 'cga-overview'], ['暮らしの支えを聞く', 'cga-social-context'], ['時間をおいて見直す', 'cga-reassessment'], ['研究の転帰を読む', 'alive-at-home-outcome'], ['9つの尺度を目的から引く', '#purposes']],
  'cga-social-context': [['家族の負担を確かめる', 'unpaid-carer-capacity'], ['在宅の支援先を整理する', 'community-support-map'], ['社会参加の目標につなぐ', 'social-participation-goals'], ['評価全体に位置づける', 'cga-overview']],
  'functional-baseline': [['普段の状態を残す', 'clinical-frailty-scale'], ['今の手助けを記録する', 'barthel-index'], ['「できる」と「している」を分ける', 'capacity-vs-performance'], ['入院の例で順に見る', '#case']],
  'functional-goals': [['社会参加の目標を扱う', 'social-participation-goals'], ['選択肢を一緒に比べる', 'shared-decision-making'], ['時間をおいて見直す', 'cga-reassessment'], ['生活の動作を確かめる', 'basic-adl'], ['持っている力に目を向ける', 'intrinsic-capacity'], ['評価全体に位置づける', 'cga-overview']],
  'cga-reassessment': [['入院前の様子に戻る', 'functional-baseline'], ['本人の目標を見直す', 'functional-goals'], ['フレイルを続けてみる', 'prefrailty-over-time'], ['評価の全体像に戻る', 'cga-overview'], ['入院の例で時点を分ける', '#case']],
  // 転倒・骨折
  'falls-overview': [['転倒歴を聞く', 'falls-history'], ['リスクを分ける', 'falls-risk-stratification'], ['歩き方を測る', 'gait-speed-vs-tug'], ['薬を確認する', 'sedating-medication-and-falls'], ['家の中を確かめる', 'home-fall-hazards']],
  'falls-history': [['リスクを分ける', 'falls-risk-stratification'], ['立ち上がり時の症状を聞く', 'orthostatic-symptoms-and-falls'], ['転倒への不安を聞く', 'concerns-about-falling'], ['転んだ後に振り返る', 'post-fall-review']],
  'falls-risk-stratification': [['転倒歴を聞く', 'falls-history'], ['歩き方を測る', 'gait-speed-vs-tug'], ['骨折のリスクもみる', 'fall-risk-and-fracture-risk'], ['評価の全体像に戻る', 'falls-overview']],
  'gait-speed-vs-tug': [['リスク評価に使う', 'falls-risk-stratification'], ['フレイルの判定に使う', 'frailty-j-chs-2020'], ['サルコペニアでの位置づけ', 'sarcopenia-body-performance'], ['歩行速度を使う尺度を引く', '#j-chs'], ['歩行速度だけを出す（TUGは別）', 'tool:gait-speed']],
  'orthostatic-symptoms-and-falls': [['薬を確認する', 'sedating-medication-and-falls'], ['転倒歴を聞く', 'falls-history'], ['副作用の時系列をとる', 'medication-adverse-event-timeline'], ['転倒のリスクを分ける', 'falls-risk-stratification']],
  'concerns-about-falling': [['外出や交流の目標につなぐ', 'social-participation-goals'], ['家の中を確かめる', 'home-fall-hazards'], ['歩き方を測る', 'gait-speed-vs-tug'], ['転倒のリスクを分ける', 'falls-risk-stratification']],
  'home-fall-hazards': [['見えにくさを確かめる', 'vision-and-mobility'], ['在宅の支援先を整理する', 'community-support-map'], ['転倒への不安を聞く', 'concerns-about-falling'], ['転倒歴や歩行も合わせてリスクを分ける', 'falls-risk-stratification']],
  'fall-risk-and-fracture-risk': [['骨折後の体制を知る', 'fracture-liaison-service'], ['転倒のリスクを分ける', 'falls-risk-stratification'], ['筋力と筋量をみる', 'sarcopenia']],
  'fracture-liaison-service': [['骨折と転倒を両方みる', 'fall-risk-and-fracture-risk'], ['転んだ後に振り返る', 'post-fall-review'], ['退院後の連絡先をそろえる', 'home-transition-first-contact'], ['転倒のリスクを分ける', 'falls-risk-stratification']],
  'post-fall-review': [['転倒歴として残す', 'falls-history'], ['薬を確認する', 'sedating-medication-and-falls'], ['家の中を確かめる', 'home-fall-hazards'], ['再び骨折しないための体制', 'fracture-liaison-service'], ['転倒のリスクを分ける', 'falls-risk-stratification']],
  // 認知・せん妄
  'delirium-overview': [['静かなせん妄に気付く', 'hypoactive-delirium'], ['4ATの使う場面', 'delirium-4at'], ['認知症と聞き分ける', 'delirium-and-dementia'], ['予防を組み立てる', 'delirium-multicomponent-care']],
  'hypoactive-delirium': [['4ATの使う場面', 'delirium-4at'], ['認知症と聞き分ける', 'delirium-and-dementia'], ['普段を知る人に聞く', 'cognition-informant-history']],
  'delirium-and-dementia': [['普段を知る人に聞く', 'cognition-informant-history'], ['背景を確かめる', 'cognition-reversible-contributors'], ['静かなせん妄に気付く', 'hypoactive-delirium'], ['せん妄の全体像に戻る', 'delirium-overview']],
  'delirium-4at': [['せん妄の全体像に戻る', 'delirium-overview'], ['静かなせん妄に気付く', 'hypoactive-delirium'], ['検査の点を読む条件', 'cognitive-screen-context'], ['予防を組み立てる', 'delirium-multicomponent-care']],
  'delirium-multicomponent-care': [['眼鏡と補聴器を確かめる', 'sensory-aids-in-acute-care'], ['夜の環境を整える', 'sleep-environment-in-care'], ['せん妄に気付く', 'delirium-overview'], ['薬の変更を確かめる', 'medication-reconciliation']],
  'mci-overview': [['検査の点を読む条件', 'cognitive-screen-context'], ['背景を確かめる', 'cognition-reversible-contributors'], ['暮らしの変化をみる', 'instrumental-adl'], ['普段を知る人に聞く', 'cognition-informant-history']],
  'cognition-informant-history': [['検査の点を読む条件', 'cognitive-screen-context'], ['せん妄と聞き分ける', 'delirium-and-dementia'], ['暮らしの変化をみる', 'instrumental-adl'], ['介護する人の困りごとを聞く', 'dementia-carer-support'], ['軽度認知障害を知る', 'mci-overview']],
  'cognitive-screen-context': [['背景を確かめる', 'cognition-reversible-contributors'], ['聞こえを確かめる', 'hearing-loss-consultation'], ['軽度認知障害を知る', 'mci-overview']],
  'cognition-reversible-contributors': [['薬の影響を時系列でみる', 'medication-adverse-event-timeline'], ['眠りを聞く', 'sleep-restfulness'], ['せん妄と聞き分ける', 'delirium-and-dementia'], ['検査の点を読む条件', 'cognitive-screen-context'], ['せん妄に気付く', 'delirium-overview']],
  'dementia-carer-support': [['介護を前提にする前に聞く', 'unpaid-carer-capacity'], ['在宅の支援先を整理する', 'community-support-map'], ['これからのことを話し合う', 'acp-overview']],
  // 口腔・嚥下
  'dysphagia-overview': [['スクリーニングから精査へ', 'swallowing-screening'], ['むせない誤嚥を知る', 'silent-aspiration'], ['検査の違いをみる', 'vfss-and-fees'], ['食卓で観察する', 'eating-observation']],
  'oral-frailty': [['口腔機能低下症と分ける', 'oral-hypofunction'], ['衛生と機能を一緒にみる', 'oral-hygiene-and-function'], ['フレイル全体に戻る', 'frailty']],
  'oral-hypofunction': [['オーラルフレイルと分ける', 'oral-frailty'], ['衛生と機能を一緒にみる', 'oral-hygiene-and-function'], ['嚥下の過程に戻る', 'dysphagia-overview']],
  'swallowing-screening': [['検査の違いをみる', 'vfss-and-fees'], ['むせない誤嚥を知る', 'silent-aspiration'], ['食卓で観察する', 'eating-observation']],
  'vfss-and-fees': [['精査につなぐ手前をみる', 'swallowing-screening'], ['むせない誤嚥を知る', 'silent-aspiration'], ['国内の食形態の分類', 'jsdr-texture-2021']],
  'silent-aspiration': [['検査の違いをみる', 'vfss-and-fees'], ['スクリーニングから精査へ', 'swallowing-screening'], ['食卓で観察する', 'eating-observation']],
  'jsdr-texture-2021': [['国際的な分類と比べる', 'iddsi-texture'], ['食卓で観察する', 'eating-observation'], ['検査の違いをみる', 'vfss-and-fees']],
  'iddsi-texture': [['国内の分類と比べる', 'jsdr-texture-2021'], ['水分も別にみる', 'nutrition-and-hydration'], ['嚥下の過程に戻る', 'dysphagia-overview']],
  'eating-observation': [['スクリーニングから精査へ', 'swallowing-screening'], ['食事量の低下を分ける', 'low-intake-or-assimilation'], ['食形態の表し方をそろえる', 'jsdr-texture-2021'], ['口の中もみる', 'oral-hygiene-and-function']],
  'oral-hygiene-and-function': [['口腔機能を測る', 'oral-hypofunction'], ['オーラルフレイルを知る', 'oral-frailty'], ['嚥下の過程に戻る', 'dysphagia-overview']],
  // 薬
  'polypharmacy-overview': [['処方を見直す基準を読み分ける', 'comparing-beers-stopp'], ['薬剤を突き合わせる', 'medication-reconciliation'], ['服薬の負担をみる', 'multimorbidity-treatment-burden'], ['減薬を相談する', 'deprescribing-conversation'], ['腎機能の数字を見分ける', 'egfr-and-ccr-two-numbers']],
  'pim-beers-2023': [['STOPP/STARTと読み分ける', 'comparing-beers-stopp'], ['もう一つの基準を引く', 'stopp-start-v3'], ['減薬を相談する', 'deprescribing-conversation'], ['眠気と転倒をみる', 'sedating-medication-and-falls']],
  'stopp-start-v3': [['Beers基準と読み分ける', 'comparing-beers-stopp'], ['もう一つの基準を引く', 'pim-beers-2023'], ['減薬を相談する', 'deprescribing-conversation'], ['処方の連鎖をみる', 'medication-cascade']],
  'comparing-beers-stopp': [['Beers基準を引く', 'pim-beers-2023'], ['STOPP/STARTを引く', 'stopp-start-v3'], ['減薬を相談する', 'deprescribing-conversation'], ['多剤の問題に戻る', 'polypharmacy-overview']],
  'medication-reconciliation': [['退院時の一覧で伝える', 'medication-list-at-discharge'], ['飲めていない理由をみる', 'taking-medications-daily'], ['多剤の問題に戻る', 'polypharmacy-overview'], ['腎機能の数字が2つあるとき', 'egfr-and-ccr-two-numbers']],
  'multimorbidity-treatment-burden': [['選択肢を一緒に比べる', 'shared-decision-making'], ['飲めていない理由をみる', 'taking-medications-daily'], ['減薬を相談する', 'deprescribing-conversation'], ['多剤の問題に戻る', 'polypharmacy-overview']],
  'medication-adverse-event-timeline': [['処方の連鎖をみる', 'medication-cascade'], ['薬剤を突き合わせる', 'medication-reconciliation'], ['立ち上がり時の症状を聞く', 'orthostatic-symptoms-and-falls'], ['処方を見直す基準を引く', 'stopp-start-v3']],
  'medication-cascade': [['副作用の時系列をとる', 'medication-adverse-event-timeline'], ['処方を見直す基準を引く', 'stopp-start-v3'], ['減薬を相談する', 'deprescribing-conversation']],
  'deprescribing-conversation': [['選択肢を一緒に比べる', 'shared-decision-making'], ['服薬の負担をみる', 'multimorbidity-treatment-burden'], ['変更の理由を伝える', 'medication-list-at-discharge'], ['処方を見直す基準を読み分ける', 'comparing-beers-stopp']],
  'sedating-medication-and-falls': [['Beers基準を引く', 'pim-beers-2023'], ['転倒の評価に戻る', 'falls-overview'], ['眠りを聞く', 'sleep-restfulness'], ['減薬を相談する', 'deprescribing-conversation']],
  'taking-medications-daily': [['服薬の負担をみる', 'multimorbidity-treatment-burden'], ['説明の渡し方を工夫する', 'sensory-communication-materials'], ['暮らしの変化をみる', 'instrumental-adl'], ['多剤の問題に戻る', 'polypharmacy-overview']],
  'medication-list-at-discharge': [['薬剤を突き合わせる', 'medication-reconciliation'], ['退院後の連絡先をそろえる', 'home-transition-first-contact'], ['飲めていない理由をみる', 'taking-medications-daily'], ['多剤の問題に戻る', 'polypharmacy-overview'], ['退院後の腎機能の値を読む', 'creatinine-falls-belt-loosens']],
  // 睡眠・感覚
  'sleep-restfulness': [['床にいる時間と分ける', 'sleep-time-in-bed'], ['昼寝も一緒にみる', 'napping-and-night-sleep'], ['入院や入所の環境をみる', 'sleep-environment-in-care']],
  'sleep-time-in-bed': [['休養感もみる', 'sleep-restfulness'], ['昼寝も一緒にみる', 'napping-and-night-sleep'], ['入院や入所の環境をみる', 'sleep-environment-in-care']],
  'napping-and-night-sleep': [['休養感もみる', 'sleep-restfulness'], ['床にいる時間と分ける', 'sleep-time-in-bed'], ['眠気を来しうる薬をみる', 'sedating-medication-and-falls']],
  'sleep-environment-in-care': [['せん妄の予防とつなぐ', 'delirium-multicomponent-care'], ['床にいる時間と分ける', 'sleep-time-in-bed'], ['眼鏡と補聴器を確かめる', 'sensory-aids-in-acute-care'], ['せん妄に気付く', 'delirium-overview']],
  'hearing-loss-consultation': [['説明の渡し方を工夫する', 'sensory-communication-materials'], ['入院時に補聴器を確かめる', 'sensory-aids-in-acute-care'], ['認知機能の検査を読む条件', 'cognitive-screen-context']],
  'sensory-aids-in-acute-care': [['せん妄の予防とつなぐ', 'delirium-multicomponent-care'], ['診察や面談を工夫する', 'hearing-loss-consultation'], ['移動の場面で確かめる', 'vision-and-mobility'], ['せん妄に気付く', 'delirium-overview']],
  'vision-and-mobility': [['家の中を確かめる', 'home-fall-hazards'], ['説明の渡し方を工夫する', 'sensory-communication-materials'], ['転倒の評価につなぐ', 'falls-overview']],
  'sensory-communication-materials': [['診察や面談を工夫する', 'hearing-loss-consultation'], ['見えにくさと移動をみる', 'vision-and-mobility'], ['選択肢を一緒に比べる', 'shared-decision-making']],
  // 在宅・意思決定
  'icope-overview': [['内在的能力を知る', 'intrinsic-capacity'], ['高齢者総合機能評価と比べる', 'cga-overview'], ['在宅の支援先を整理する', 'community-support-map']],
  'intrinsic-capacity': [['ICOPEの組み立てをみる', 'icope-overview'], ['フレイルと障害を分ける', 'frailty-and-disability'], ['「できる」と「している」を分ける', 'capacity-vs-performance']],
  'acp-overview': [['選択肢を一緒に比べる', 'shared-decision-making'], ['話し合いを記録する', 'acp-recording'], ['時間をおいて見直す', 'acp-revisiting'], ['支援全体の組み立てをみる', 'icope-overview']],
  'acp-revisiting': [['話し合いを記録する', 'acp-recording'], ['話し合う内容に戻る', 'acp-overview'], ['本人の目標を見直す', 'functional-goals']],
  'acp-recording': [['時間をおいて見直す', 'acp-revisiting'], ['選択肢を一緒に比べる', 'shared-decision-making'], ['退院後の連絡先をそろえる', 'home-transition-first-contact'], ['話し合う内容に戻る', 'acp-overview']],
  'shared-decision-making': [['話し合う内容を知る', 'acp-overview'], ['本人の目標につなぐ', 'functional-goals'], ['減薬を相談する', 'deprescribing-conversation']],
  'home-transition-first-contact': [['変更した薬を伝える', 'medication-list-at-discharge'], ['在宅の支援先を整理する', 'community-support-map'], ['家族の負担を確かめる', 'unpaid-carer-capacity'], ['支援全体の組み立てをみる', 'icope-overview']],
  'community-support-map': [['家族の負担を確かめる', 'unpaid-carer-capacity'], ['社会参加の目標につなぐ', 'social-participation-goals'], ['暮らしの支えを聞く', 'cga-social-context'], ['支援全体の組み立てをみる', 'icope-overview']],
  'unpaid-carer-capacity': [['認知症の人を支える家族に聞く', 'dementia-carer-support'], ['在宅の支援先を整理する', 'community-support-map'], ['暮らしの支えを聞く', 'cga-social-context'], ['支援全体の組み立てをみる', 'icope-overview']],
  'social-participation-goals': [['本人の目標につなぐ', 'functional-goals'], ['転倒への不安を聞く', 'concerns-about-falling'], ['フレイルの社会面をみる', 'frailty-domains']],
  // 腎機能・栄養の読み物（公開は保留）
  'egfr-and-ccr-two-numbers': [['クレアチニンが下がったとき', 'creatinine-falls-belt-loosens'], ['eGFRを補正あり・なしで出す', 'tool:egfr-cr'], ['CCrを別に出す', 'tool:ccr-cockcroft-gault'], ['使っている薬をそろえる', 'medication-reconciliation'], ['処方を見直す基準の前提', 'pim-beers-2023']],
  'creatinine-falls-belt-loosens': [['腎機能の数字が2つあるとき', 'egfr-and-ccr-two-numbers'], ['前後のeGFRを並べて出す', 'tool:egfr-cr'], ['体重減少の経過を聞く', 'involuntary-weight-loss'], ['筋力と筋量の基準を引く', 'sarcopenia-awgs-2025']],
  'gnri-low-after-eating-again': [['同じ人で値が2つ出たとき', 'gnri-two-answers'], ['Lorentz式でGNRIを出す', 'tool:gnri-lorentz'], ['アルブミンの値を読む', 'albumin-and-nutrition'], ['低栄養の診断の条件をみる', 'glim-diagnosis']],
  'gnri-two-answers': [['食事が戻っても低いとき', 'gnri-low-after-eating-again'], ['Lorentz式の値を確かめる', 'tool:gnri-lorentz'], ['拾った後に何を調べるか', 'nutrition-screening-vs-diagnosis'], ['低栄養の診断の条件をみる', 'glim-diagnosis']],
};

/** 概要の版がまだない領域の入口から。 */
export const HUB_NEXT: Readonly<Record<string, readonly Step[]>> = {
  dementia: [['検査の点を読む条件', 'cognitive-screen-context'], ['普段を知る人に聞く', 'cognition-informant-history'], ['せん妄と聞き分ける', 'delirium-and-dementia'], ['介護する人の困りごとを聞く', 'dementia-carer-support']],
  'physical-function': [['歩き方を測る', 'gait-speed-vs-tug'], ['歩行速度の位置づけ', 'sarcopenia-body-performance'], ['歩いた距離と秒数から速さを出す', 'tool:gait-speed'], ['握力と筋量を基準値と比べる', 'tool:awgs-2025'], ['測定値を使う尺度を引く', '#purposes']],
};

/** 計算の結果のすぐ下。どの結果でも同じ道を出す（結果に応じた指示にしない。入力も渡さない）。anchor は基準の解説の中の位置。 */
export const TOOL_NEXT: Readonly<Record<string, { read: { ask: string; anchor: string; label: string }; steps: readonly Step[] }>> = {
  'j-chs-2020': {
    read: { ask: '判定で迷うとき', anchor: 'edge-cases', label: 'J-CHS 2020の解説' },
    steps: [['間をあけて判定し直す', 'prefrailty-over-time'], ['ほかの尺度と役割を分ける', '#j-chs']],
  },
  'awgs-2025': {
    read: { ask: '判定で迷うとき', anchor: 'edge-cases', label: 'AWGS 2025の解説' },
    steps: [['握力の測り方をそろえる', 'sarcopenia-grip'], ['欧州の基準と役割を分ける', '#awgs']],
  },
};

// 解説の領域（/articles/#…）と、基準の領域（/reference/#…）・一覧の目的（#…）との対応。対応がなければ何も出さない
export const THEMES: Readonly<Record<string, { name: string; clusters: readonly string[]; group?: string; tool?: string }>> = {
  frailty: { name: 'フレイル', clusters: ['frailty'], group: 'frailty', tool: 'j-chs-2020' },
  sarcopenia: { name: 'サルコペニア', clusters: ['sarcopenia', 'physical-function'], group: 'sarcopenia', tool: 'awgs-2025' },
  function: { name: 'CGA・生活機能', clusters: ['cga'], group: 'adl' },
  falls: { name: '転倒・骨折', clusters: ['falls'] },
  nutrition: { name: '低栄養', clusters: ['malnutrition'], group: 'nutrition' },
  'oral-swallowing': { name: '口腔・嚥下', clusters: ['dysphagia', 'oral-function'] },
  medication: { name: '薬剤', clusters: ['medication'] },
  cognition: { name: '認知・せん妄', clusters: ['delirium', 'dementia'] },
  'sleep-senses': { name: '睡眠・感覚', clusters: [] },
  'community-care': { name: '在宅・意思決定', clusters: ['h-other-reference'] },
};
export const TOPIC_THEMES: Readonly<Record<string, readonly string[]>> = {
  cga: ['function'], frailty: ['frailty', 'sarcopenia'], polypharmacy: ['medication'], nutrition: ['nutrition'],
  dysphagia: ['oral-swallowing'], oral: ['oral-swallowing'], falls: ['falls'], delirium: ['cognition'],
};
const CLUSTER_NAME: Readonly<Record<string, string>> = {
  frailty: 'フレイル', sarcopenia: 'サルコペニア', 'physical-function': '身体機能', cga: 'CGA', falls: '転倒', malnutrition: '低栄養',
  dysphagia: '摂食嚥下', 'oral-function': '口腔機能', medication: '薬剤', delirium: 'せん妄', dementia: '認知症・MCI', 'h-other-reference': 'ICOPE・ACP',
};
/** 一覧の各領域の終わりから直接進む、代表の解説を1件ずつ。キーは基準の領域か、尺度の一覧の目的。 */
export const FEATURED: Readonly<Record<string, string>> = {
  frailty: 'frailty-and-disability', nutrition: 'involuntary-weight-loss', malnutrition: 'involuntary-weight-loss', sarcopenia: 'sarcopenia-body-performance', adl: 'capacity-vs-performance',
  'physical-function': 'gait-speed-vs-tug', cga: 'basic-adl', falls: 'falls-history', dysphagia: 'silent-aspiration', 'oral-function': 'eating-observation',
  medication: 'deprescribing-conversation', delirium: 'hypoactive-delirium', dementia: 'cognitive-screen-context', 'h-other-reference': 'shared-decision-making',
};
export const themeForCluster = (cluster: string): string | undefined => Object.keys(THEMES).find((t) => THEMES[t]!.clusters.includes(cluster));

const PARTS: Readonly<Record<string, string>> = { case: SCALE_CASE.title, purposes: '目的別', pairs: '取り違えやすい組合せ' };
/** 一覧の中の位置の名前。知らない位置なら undefined（テストで確かめる）。 */
export const scalePart = (id: string): string | undefined =>
  PARTS[id] ?? SCALE_GROUPS.find((g) => g.id === id)?.name ?? SCALES.find((s) => s.id === id)?.abbr;

const toolItem = (id: string): Omit<OnwardItem, 'ask'>[] => {
  const tool = [...toolPages(), ...measureTools()].find((t) => t.id === id);
  return tool ? [{ label: `${tool.name}（計算ツール）`, href: tool.path }] : [];
};
/** 行き先の名前と URL。確認用のビルドでなければ空。 */
const resolve = (steps: readonly Step[]): OnwardItem[] => !scaleIndexPath ? [] : steps.flatMap(([ask, to]): OnwardItem[] => {
  if (to.startsWith('#')) return [{ ask, label: `${SCALE_INDEX_NAME}（${scalePart(to.slice(1))!}）`, href: `${scaleIndexPath}${to}` }];
  if (to.startsWith('tool:')) return toolItem(to.slice(5)).map((x) => ({ ask, ...x }));
  const page = editorialForSlug(to);
  return page ? [{ ask, label: page.article.title, href: page.path }] : [];
});

export const articleOnward = (slug: string): OnwardItem[] => resolve(NEXT[slug] ?? []);
export const hubOnward = (cluster: string): OnwardItem[] => resolve(HUB_NEXT[cluster] ?? []);

export const featured = (id: string): OnwardItem[] => (FEATURED[id] ? resolve([['あわせて読む', FEATURED[id]!]]) : []);

const referenceExits = (theme: string): OnwardItem[] => THEMES[theme]!.clusters.map((c) => ({ label: `${CLUSTER_NAME[c]!}の基準`, href: `/reference/#${c}` }));
const readingExit = (theme: string): OnwardItem => ({ label: `${THEMES[theme]!.name}の解説`, href: `/articles/#${theme}` });
const scaleExit = (theme: string): OnwardItem[] => {
  const group = THEMES[theme]!.group;
  return group ? [{ label: `${scalePart(group)!}の尺度を比べる`, href: `${scaleIndexPath!}#${group}` }] : [];
};
/** 一覧の出口から直接開くツールの名前。「計算ツール」を繰り返さず、何ができるかで書く。 */
const TOOL_ACTION: Readonly<Record<string, string>> = { 'j-chs-2020': 'J-CHS 2020で判定する', 'awgs-2025': 'AWGS 2025で判定する', 'gait-speed': '歩行速度を計算する' };
const toolAction = (id: string): OnwardItem[] => toolItem(id).map((x) => ({ label: TOOL_ACTION[id]!, href: x.href }));
const toolExit = (theme: string): OnwardItem[] => (THEMES[theme]!.tool ? toolAction(THEMES[theme]!.tool!) : []);
/** トップ：一覧のほかに直接開くのは、基準の判定をするツールだけ。 */
export const homeToolExits = (): OnwardItem[] => (scaleIndexPath ? ['j-chs-2020', 'awgs-2025'].flatMap(toolAction) : []);
/** 尺度の一覧の終わり：ツールの一覧へ。 */
export const toolListItem = (): OnwardItem[] => (scaleIndexPath ? [{ ask: '測った値や該当数がそろったら', label: '計算ツール一覧', href: '/tools/' }] : []);
/** 領域の出口。from は今いる場所で、同じ一覧へは戻さない。 */
export function themeExits(theme: string | undefined, from: 'article' | 'criteria' | 'articles' | 'reference' | 'scales' | 'hub', cluster?: string): OnwardItem[] {
  if (!scaleIndexPath || !theme || !THEMES[theme]) return [];
  // 解説の末尾では、基準へは領域の見出しではなく NEXT の個別の記事で送る。基準の記事からは、同じ領域のほかの基準も引ける
  if (from === 'article') return [readingExit(theme)];
  if (from === 'criteria') return [...referenceExits(theme), readingExit(theme)];
  // 一覧の中では、すぐ上に領域の名前があるので短くする
  const short = (items: OnwardItem[], label: string): OnwardItem[] => items.map((x) => ({ context: `${x.label}：`, label, href: x.href }));
  const reading = short([readingExit(theme)], '解説一覧');
  const scales = short(scaleExit(theme), '尺度を比べる');
  // 身体機能はサルコペニアと同じ領域だが、同じ判定を二度出さず、そこで測る歩行速度へつなぐ。入口のページ（hub）では、すぐ上の行にあるので出さない
  const tool = from === 'hub' ? [] : cluster === 'physical-function' ? toolAction('gait-speed') : toolExit(theme);
  if (from === 'articles') return [...referenceExits(theme), ...scales, ...tool];
  if (from === 'reference' || from === 'hub') return [...reading, ...scales, ...tool];
  return [...reading, ...tool];
}
export const topicExits = (topic: string): OnwardItem[] => (TOPIC_THEMES[topic] ?? []).flatMap((t) => (scaleIndexPath ? [readingExit(t), ...scaleExit(t), ...toolExit(t)] : []));

export function toolOnward(id: string, reference: EditorialPage): OnwardItem[] {
  const next = TOOL_NEXT[id];
  if (!scaleIndexPath || !next) return [];
  return [
    { ask: next.read.ask, label: next.read.label, href: `${reference.path}#${next.read.anchor}` },
    { ask: 'この判定の根拠', label: '出典', href: '#sources' },
    ...resolve(next.steps),
  ];
}
/** ツールの一覧から：使う前に読む解説と、尺度の選び方。 */
export const toolsOnward = (): OnwardItem[] => !scaleIndexPath ? [] : [
  ...toolPages().map((t) => ({ ask: `${t.name}の前に`, label: t.reference.article.title, href: t.reference.path })),
  ...resolve([['どの尺度を使うか決める', '#purposes']]),
];
/** 測定値から計算するツール：関連する解説と、ツールの一覧の行。 */
export const measureOnward = (id: string): OnwardItem[] => resolve(measureTools().find((t) => t.id === id)?.next ?? []);
export const measuresOnward = (): OnwardItem[] => measureTools().map((t) => ({ ask: t.theme, label: t.name, href: t.path }));
/** 探しものが見つからないときの入口（検索・404 など）。 */
export const startItems = (): OnwardItem[] => !scaleIndexPath ? [] : [
  { ask: '略称や目的から', label: SCALE_INDEX_NAME, href: scaleIndexPath },
  { ask: '領域から', label: '基本概念・基準', href: '/reference/' },
  { ask: '一つの問いから', label: '解説一覧', href: '/articles/' },
  { ask: '測定値や該当数から', label: '計算ツール', href: '/tools/' },
];
/** トップ：略称を知らない人のための、一覧の途中への入口。 */
export const homeOnward = (): OnwardItem[] => !scaleIndexPath ? [] : [
  { label: `例で選ぶ：${scalePart('case')!}`, href: `${scaleIndexPath}#case` },
  { label: `尺度の${scalePart('pairs')!}`, href: `${scaleIndexPath}#pairs` },
];
