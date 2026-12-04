/**
 * テーマの挿絵（src/components/ThemeScene.astro）がある場面の一覧と、陽の位置（時刻）。
 * 呼ぶ側が「挿絵があるか」を先に知るために、部品の外に置く（ない場合は ThemeGlyph を使う）。
 * 場面と時刻の意味は docs/design/site-definition.md §6「テーマの場面」の表と揃える。
 */
const ALIAS: Record<string, string> = { malnutrition: 'nutrition', 'oral-function': 'oral' };

/** 陽（x, y, 半径）。高さで時刻を表す */
const SUN: Record<string, readonly [number, number, number]> = {
  frailty: [70, 54, 18],       // 昼
  falls: [172, 120, 15],       // 夕（戸口の向こう）
  nutrition: [152, 64, 15],    // 昼
  dysphagia: [174, 64, 18],    // 昼下がり
  oral: [160, 86, 12],         // 朝（小窓）
  polypharmacy: [64, 106, 15], // 夕
  delirium: [160, 112, 19],    // 夜明け（丘に半分沈む）
  cga: [120, 62, 14],          // 昼
};

/** 場面の名前と陽の位置。場面のないテーマは null */
export function themeScene(topicOrCluster: string): { name: string; sun: readonly [number, number, number] } | null {
  const name = ALIAS[topicOrCluster] ?? topicOrCluster;
  const sun = SUN[name];
  return sun ? { name, sun } : null;
}
