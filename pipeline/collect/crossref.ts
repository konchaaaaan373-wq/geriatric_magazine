import { MetadataHttp } from "./http.ts";
import {
  asArray,
  asObject,
  cleanTitle,
  doi,
  emptyRecord,
  partialDate,
  text,
  validWindow,
} from "./util.ts";
import type { DateWindow, IntegrityEvent, MetadataRecord, PageResult } from "./types.ts";
function kindOf(t: string): IntegrityEvent["kind"] {
  return /retract|withdraw/i.test(t)
    ? "retraction"
    : /correct|errat/i.test(t)
      ? "correction"
      : /concern/i.test(t)
        ? "expression_of_concern"
        : "update";
}
export function normalizeCrossref(input: unknown, now: string): MetadataRecord {
  const o = asObject(input),
    id = doi(o.DOI);
  if (!id) throw new Error("Invalid DOI in Crossref response");
  const r = emptyRecord("crossref", id, now, "https://doi.org/" + id);
  r.identifiers.doi = id;
  r.title_original = cleanTitle(asArray(o.title)[0]);
  if (!r.title_original) throw new Error("Missing Crossref title");
  r.journal = text(asArray(o["container-title"])[0]) || null;
  for (const field of [
    "published-online",
    "published-print",
    "published",
    "issued",
  ]) {
    const d = asObject(o[field]),
      parts = asArray(asArray(d["date-parts"])[0]);
    const parsed = partialDate(parts, JSON.stringify(parts));
    if (parsed) {
      r.publication_date = parsed;
      break;
    }
  }
  r.languages = text(o.language) ? [text(o.language)] : [];
  r.publication_types = text(o.type) ? [text(o.type)] : [];
  r.sources[0]!.created_date = text(asObject(o.created)["date-time"]) || null;
  r.sources[0]!.indexed_date = text(asObject(o.indexed)["date-time"]) || null;
  r.sources[0]!.modified_date =
    text(asObject(o.deposited)["date-time"]) || null;
  r.content_access.license_hint =
    text(asObject(asArray(o.license)[0]).URL) || null;
  for (const update of asArray(o["update-to"])) {
    const u = asObject(update),
      t = text(u.type),
      target = doi(u.DOI);
    const kind = kindOf(t);
    r.integrity_events.push({
      kind,
      status: "candidate",
      target: target ? { doi: target } : {},
      notice: r.identifiers.doi ? { doi: r.identifiers.doi } : {}, // update-to はこの記録自身が通知
      evidence_url: r.sources[0]!.url,
      relation: "Crossref update-to: " + t,
    });
  }
  // updated-by は元の論文側に付く（この記録が対象、相手が通知）
  for (const update of asArray(o["updated-by"])) {
    const u = asObject(update),
      t = text(u.type),
      notice = doi(u.DOI);
    r.integrity_events.push({
      kind: kindOf(t),
      status: "candidate",
      target: r.identifiers.doi ? { doi: r.identifiers.doi } : {},
      notice: notice ? { doi: notice } : {},
      evidence_url: r.sources[0]!.url,
      relation: "Crossref updated-by: " + t,
    });
  }
  for (const [type, items] of Object.entries(asObject(o.relation))) {
    if (!/retract|correct|update|concern/i.test(type)) continue;
    for (const item of asArray(items)) {
      const other = doi(asObject(item).id);
      // "is-…-by" / "…-by" はこの記録が対象で相手が通知。それ以外は相手が対象でこの記録が通知
      const affectedSelf = /-by$/i.test(type);
      const self = r.identifiers.doi ? { doi: r.identifiers.doi } : {};
      const otherId = other ? { doi: other } : {};
      r.integrity_events.push({
        kind: /retract/i.test(type)
          ? "retraction"
          : /concern/i.test(type)
            ? "expression_of_concern"
            : /correct/i.test(type)
              ? "correction"
              : "update",
        status: "candidate",
        target: affectedSelf ? self : otherId,
        notice: affectedSelf ? otherId : self,
        evidence_url: r.sources[0]!.url,
        relation: "Crossref relation: " + type,
      });
    }
  }
  return r;
}
export class Crossref {
  private readonly http: MetadataHttp;
  private readonly now: () => string;
  constructor(
    http: MetadataHttp,
    now: () => string = () => new Date().toISOString(),
  ) {
    this.http = http;
    this.now = now;
  }
  async lookup(value: string): Promise<MetadataRecord> {
    const id = doi(value);
    if (!id) throw new Error("Invalid DOI");
    const u = new URL(
      "https://api.crossref.org/works/" + encodeURIComponent(id),
    );
    const o = asObject(await this.http.json("crossref", u));
    if (o.status !== "ok") throw new Error("Crossref lookup failed");
    const r = normalizeCrossref(o.message, this.now());
    if (r.identifiers.doi !== id)
      throw new Error(
        "Crossref returned a different DOI; resolve alias manually",
      );
    return r;
  }
  async collect(
    query: string,
    w: DateWindow,
    options: { rows?: number; maxPages?: number; issn?: string } = {},
  ): Promise<PageResult> {
    validWindow(w);
    const rows = options.rows ?? 100;
    if (!Number.isInteger(rows) || rows < 1 || rows > 1000)
      throw new Error("Crossref rows must be 1..1000");
    let cursor = "*",
      pages = 0,
      total: number | null = null;
    const records: MetadataRecord[] = [],
      seen = new Set<string>();
    const filter =
      "type:journal-article,from-index-date:" +
      w.from +
      ",until-index-date:" +
      w.to +
      (options.issn ? ",issn:" + options.issn : "");
    for (;;) {
      if (pages >= (options.maxPages ?? 100))
        throw new Error("Crossref page budget reached before completion");
      const u = new URL("https://api.crossref.org/works");
      for (const [k, v] of Object.entries({
        filter,
        query,
        rows: String(rows),
        cursor,
      }))
        u.searchParams.set(k, v);
      const o = asObject(await this.http.json("crossref", u)),
        m = asObject(o.message);
      pages++;
      if (
        o.status !== "ok" ||
        !Number.isInteger(m["total-results"]) ||
        !Array.isArray(m.items)
      )
        throw new Error("Invalid Crossref result");
      if (total === null) total = Number(m["total-results"]);
      for (const item of m.items) {
        const r = normalizeCrossref(item, this.now());
        if (seen.has(r.record_id))
          throw new Error("Crossref duplicate across cursor pages");
        seen.add(r.record_id);
        records.push(r);
      }
      if (records.length >= total) {
        if (records.length !== total) throw new Error("Crossref count drift");
        break;
      }
      if (!m.items.length)
        throw new Error("Crossref ended before advertised count");
      const next = text(m["next-cursor"]);
      if (!next) throw new Error("Missing Crossref next cursor");
      cursor = next;
    }
    return {
      source: "crossref",
      records,
      advertised_count: total ?? 0,
      retrieved_count: records.length,
      complete: true,
      query: "query=" + query + ";filter=" + filter,
      query_translation: null,
      checked_at: this.now(),
      pages,
    };
  }
}
