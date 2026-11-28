import { createHash } from "node:crypto";
import type {
  DateWindow,
  PartialDate,
  MetadataRecord,
  SourceId,
} from "./types.ts";
export function asObject(v: unknown): Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}
export function asArray(v: unknown): unknown[] {
  return v === undefined || v === null ? [] : Array.isArray(v) ? v : [v];
}
export function text(v: unknown): string {
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (Array.isArray(v)) return v.map(text).join(" ");
  const o = asObject(v);
  return Object.entries(o)
    .filter(([k]) => !k.startsWith("@_"))
    .map(([, v]) => text(v))
    .join(" ")
    .trim();
}
export function cleanTitle(v: unknown): string {
  const entities: Record<string, string> = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " ",
  };
  return text(v)
    .replace(
      /&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,
      (_m: string, n: string) => {
        if (n.startsWith("#")) {
          const code =
            n[1]?.toLowerCase() === "x"
              ? parseInt(n.slice(2), 16)
              : parseInt(n.slice(1), 10);
          return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
        }
        return entities[n.toLowerCase()] ?? "";
      },
    )
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
export function doi(v: unknown): string | null {
  let s = text(v)
    .trim()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")
    .replace(/^doi:\s*/i, "");
  try {
    s = decodeURIComponent(s);
  } catch {
    /* preserve literal DOI if not URI encoded */
  }
  return /^10\.\d{4,9}\/\S+$/i.test(s) ? s.toLowerCase() : null;
}
export function numericId(v: unknown): string | null {
  const s = text(v);
  return /^\d+$/.test(s) ? s : null;
}
export function pmcid(v: unknown): string | null {
  const s = text(v).toUpperCase();
  return /^PMC\d+$/.test(s) ? s : null;
}
export function partialDate(
  parts: unknown[],
  raw: string,
  providerDay = false,
): PartialDate | null {
  const year = Number(parts[0]);
  if (!Number.isInteger(year) || year < 1600 || year > 2200) return null;
  let value = String(year),
    precision: PartialDate["precision"] = "year";
  if (
    parts.length > 1 &&
    Number.isInteger(Number(parts[1])) &&
    Number(parts[1]) >= 1 &&
    Number(parts[1]) <= 12
  ) {
    value += "-" + String(parts[1]).padStart(2, "0");
    precision = "month";
    if (
      parts.length > 2 &&
      Number.isInteger(Number(parts[2])) &&
      Number(parts[2]) >= 1 &&
      Number(parts[2]) <= 31
    ) {
      const day = value + "-" + String(parts[2]).padStart(2, "0");
      if (new Date(day + "T00:00:00Z").toISOString().slice(0, 10) === day) {
        value = day;
        precision = providerDay ? "provider_day" : "day";
      }
    }
  }
  return { value, precision, raw };
}
export function isoDate(s: unknown, providerDay = false): PartialDate | null {
  const raw = text(s);
  if (!/^\d{4}(?:-\d{2})?(?:-\d{2})?$/.test(raw)) return null;
  return partialDate(raw.split("-"), raw, providerDay);
}
export function validWindow(w: DateWindow): void {
  for (const s of [w.from, w.to])
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(s) ||
      new Date(s + "T00:00:00Z").toISOString().slice(0, 10) !== s
    )
      throw new Error("Invalid date window");
  if (w.from > w.to) throw new Error("Reversed date window");
}
export function splitWindow(w: DateWindow): [DateWindow, DateWindow] {
  validWindow(w);
  if (w.from === w.to)
    throw new Error("Cannot split a single date below provider cap");
  const a = Date.parse(w.from + "T00:00:00Z"),
    b = Date.parse(w.to + "T00:00:00Z");
  const mid = a + Math.floor((b - a) / 86400000 / 2) * 86400000;
  return [
    { from: w.from, to: new Date(mid).toISOString().slice(0, 10) },
    { from: new Date(mid + 86400000).toISOString().slice(0, 10), to: w.to },
  ];
}
export function stable(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
  if (value !== null && typeof value === "object")
    return (
      "{" +
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => JSON.stringify(k) + ":" + stable(v))
        .join(",") +
      "}"
    );
  return JSON.stringify(value) ?? "null";
}
export function digest(value: unknown): string {
  return createHash("sha256").update(stable(value)).digest("hex");
}
export function emptyRecord(
  source: SourceId,
  id: string,
  now: string,
  url: string,
): MetadataRecord {
  return {
    schema_version: "work-metadata/1",
    record_id: source + ":" + id,
    aliases: [],
    identifiers: { doi: null, pmid: null, pmcid: null },
    title_original: "",
    journal: null,
    publication_date: null,
    languages: [],
    publication_types: [],
    study_countries: [],
    sources: [
      {
        provider: source,
        provider_id: id,
        url,
        retrieved_at: now,
        created_date: null,
        indexed_date: null,
        modified_date: null,
      },
    ],
    integrity_events: [],
    content_access: {
      abstract_stored: false,
      full_text_stored: false,
      ai_content_permission: "not_assessed",
      license_hint: null,
      oa_hint: null,
    },
    editorial_state: "candidate",
  };
}
