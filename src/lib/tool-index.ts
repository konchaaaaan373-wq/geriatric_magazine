import { toolPages } from './tool-pages';
import { measureTools } from './measure-tools';

// 計算ツールの一覧（/tools/）の並びと文。確認用のビルドだけで使う（公開版の一覧は ToolCards のまま）。
// 並びは固定。よく使う順や使った履歴では変えない。行き先は各ツールの定義から取る。

/** from＝入れる値、gives＝出るもの（「from から gives」と読む）。 */
export interface IndexRow { id: string; name: string; use: string; from: string; gives: string }
export interface IndexGroup { id: string; name: string; note?: string; rows: readonly IndexRow[] }

export const TOOL_INDEX: readonly IndexGroup[] = [
  {
    id: 'frailty', name: 'フレイル・筋・歩行',
    rows: [
      { id: 'j-chs-2020', name: 'J-CHS 2020', use: 'フレイルの判定', from: '5項目の該当・非該当', gives: '該当数と区分' },
      { id: 'awgs-2025', name: 'AWGS 2025', use: 'サルコペニアの判定', from: '年齢・性別・握力・筋量・体格', gives: '基準値との比較' },
      { id: 'gait-speed', name: '通常歩行速度', use: '普段の歩く速さ', from: '距離・秒数', gives: 'm/秒' },
    ],
  },
  {
    id: 'nutrition', name: '栄養', note: 'GNRIは、BMI 22を使う版とは別の計算',
    rows: [
      { id: 'weight-change', name: '体重減少率・BMI', use: '体重の変化と体格', from: '以前と今の体重・身長', gives: '％、kg/m²' },
      { id: 'gnri-lorentz', name: 'GNRI', use: '栄養リスクの指数・原著のLorentz式', from: '性別・身長・体重・アルブミン', gives: '指数の値' },
    ],
  },
  {
    id: 'kidney', name: '腎機能', note: 'eGFRとCCrは別の指標。置き換えない',
    rows: [
      { id: 'egfr-cr', name: 'eGFRcr', use: '糸球体濾過量・日本人成人', from: '年齢・性別・Cr', gives: 'mL/分/1.73 m²' },
      { id: 'ccr-cockcroft-gault', name: '推算CCr', use: 'Cockcroft-Gault式のクリアランス', from: '年齢・性別・実体重・Cr', gives: 'mL/分' },
    ],
  },
];

export interface IndexLink extends IndexRow { href: string }
/** このビルドにあるツールだけを、固定の順で返す。 */
export const toolIndex = (): (Omit<IndexGroup, 'rows'> & { rows: IndexLink[] })[] => {
  const paths = new Map([...toolPages(), ...measureTools()].map((t) => [t.id as string, t.path]));
  return TOOL_INDEX
    .map((g) => ({ ...g, rows: g.rows.flatMap((r) => (paths.has(r.id) ? [{ ...r, href: paths.get(r.id)! }] : [])) }))
    .filter((g) => g.rows.length > 0);
};
