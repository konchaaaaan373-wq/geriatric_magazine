import type { Metric } from '../import/work-types.ts';
import { metricToOutcome } from '../import/work-clinical.ts';
import { formatInterval } from '../../src/lib/labels.ts';

/** 共通の片側/両側CI表示を使う。独自指標名や信頼区間のない数値は補完しない。 */
export function formatMetric(m: Metric): string {
  const interval = formatInterval(metricToOutcome(m));
  return `${m.measure} ${m.estimate}${m.unit ? ` ${m.unit}` : ''}${interval ? `（${interval}）` : ''}`;
}
