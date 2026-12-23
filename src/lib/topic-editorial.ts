/**
 * 編集初版の解説（医療・介護職向け）を、テーマのページに結ぶ対応。
 * 解説の領域（theme）が一つのテーマに当たるものは領域で、せん妄と認知症が同じ領域にあるものは記事ごとに決める。
 * 対応するテーマのページがない領域（認知症・地域ケア・睡眠と感覚）は結ばない。
 */
const THEME_TOPIC: Readonly<Record<string, string>> = {
  frailty: 'frailty',
  sarcopenia: 'frailty',
  function: 'cga',
  falls: 'falls',
  medication: 'polypharmacy',
  nutrition: 'nutrition',
  // 口腔の3本は基本概念・基準のページ。解説は嚥下の2本だけ
  'oral-swallowing': 'dysphagia',
};
const SLUG_TOPIC: Readonly<Record<string, string>> = {
  'hypoactive-delirium': 'delirium',
  'delirium-and-dementia': 'delirium',
  'delirium-multicomponent-care': 'delirium',
};
export const topicForEditorial = (a: { slug: string; theme: string }): string | null => SLUG_TOPIC[a.slug] ?? THEME_TOPIC[a.theme] ?? null;
