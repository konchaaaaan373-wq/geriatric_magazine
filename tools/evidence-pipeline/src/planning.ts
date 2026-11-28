import { validWindow } from "./util.ts";
export interface SuccessfulCheckpoint {
  successful_through: string;
  query_hash: string;
}
/** Caller supplies the completed provider calendar-date cutoff, never a publication-date watermark. */
export function planWindow(
  start: string,
  through: string,
  queryHash: string,
  previous?: SuccessfulCheckpoint,
  overlapDays = 7,
) {
  validWindow({ from: start, to: through });
  if (!Number.isInteger(overlapDays) || overlapDays < 1 || overlapDays > 365)
    throw new Error("Overlap must be 1..365 days");
  let from = start;
  if (previous?.query_hash === queryHash) {
    validWindow({ from: start, to: previous.successful_through });
    const d = new Date(previous.successful_through + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() - overlapDays + 1);
    from = [start, d.toISOString().slice(0, 10)].sort().at(-1)!;
  }
  if (from > through)
    throw new Error("Requested cutoff precedes checkpoint overlap");
  return { from, to: through };
}
