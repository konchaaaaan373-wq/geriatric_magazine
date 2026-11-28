import { MetadataHttp } from "./http.ts";
import {
  asArray,
  asObject,
  cleanTitle,
  doi,
  emptyRecord,
  isoDate,
  numericId,
  pmcid,
  text,
  validWindow,
} from "./util.ts";
import type { DateWindow, MetadataRecord, PageResult } from "./types.ts";
export function normalizeEuropePmc(
  input: unknown,
  now: string,
): MetadataRecord {
  const o = asObject(input),
    id = text(o.id),
    source = text(o.source);
  if (!id || !source) throw new Error("Europe PMC record has no identity");
  const r = emptyRecord(
    "europepmc",
    source + ":" + id,
    now,
    "https://europepmc.org/article/" +
      encodeURIComponent(source) +
      "/" +
      encodeURIComponent(id),
  );
  r.identifiers = {
    pmid: source === "MED" ? numericId(id) : numericId(o.pmid),
    doi: doi(o.doi),
    pmcid: pmcid(o.pmcid),
  };
  r.title_original = cleanTitle(o.title);
  if (!r.title_original) throw new Error("Missing Europe PMC title");
  r.journal =
    text(o.journalTitle) ||
    text(asObject(asObject(o.journalInfo).journal).title) ||
    null;
  r.publication_date =
    isoDate(o.firstPublicationDate, true) ?? isoDate(o.pubYear);
  r.languages = asArray(o.language).map(text).filter(Boolean);
  r.publication_types = asArray(asObject(o.pubTypeList).pubType ?? o.pubType)
    .map(text)
    .filter(Boolean);
  r.sources[0]!.created_date = text(o.dateOfCreation) || null;
  r.sources[0]!.indexed_date = text(o.firstIndexDate) || null;
  r.sources[0]!.modified_date = text(o.dateOfRevision) || null;
  r.content_access.oa_hint =
    o.isOpenAccess === "Y" ? true : o.isOpenAccess === "N" ? false : null;
  r.content_access.license_hint = text(o.license) || null;
  if (
    r.publication_types.some((x) => /retracted publication/i.test(x)) ||
    o.isRetracted === "Y"
  ) {
    r.integrity_events.push({
      kind: "retraction",
      status: "candidate",
      target: r.identifiers.pmid
        ? { pmid: r.identifiers.pmid }
        : { doi: r.identifiers.doi },
      evidence_url: r.sources[0]!.url,
      relation: "Europe PMC retraction indicator",
    });
  }
  return r;
}
export function europePmcWindow(
  query: string,
  w: DateWindow,
  mode: "created" | "modified" | "both",
): string {
  validWindow(w);
  const range = "[" + w.from + " TO " + w.to + "]";
  const date =
    mode === "created"
      ? "FIRST_IDATE:" + range
      : mode === "modified"
        ? "UPDATE_DATE:" + range
        : "(FIRST_IDATE:" + range + " OR UPDATE_DATE:" + range + ")";
  return "(" + query + ") AND " + date;
}
export class EuropePmc {
  private readonly http: MetadataHttp;
  private readonly now: () => string;
  constructor(
    http: MetadataHttp,
    now: () => string = () => new Date().toISOString(),
  ) {
    this.http = http;
    this.now = now;
  }
  private url(
    query: string,
    size: number,
    cursor: string,
    resultType = "core",
  ): URL {
    const u = new URL(
      "https://www.ebi.ac.uk/europepmc/webservices/rest/search",
    );
    // Use documented cursor pagination. An unsupported `sort=FIRST_IDATE asc`
    // caused HTTP 503 in the real API; date filtering is already in the query.
    for (const [k, v] of Object.entries({
      query,
      format: "json",
      resultType,
      pageSize: String(size),
      cursorMark: cursor,
    }))
      u.searchParams.set(k, v);
    return u;
  }
  async count(
    query: string,
    w: DateWindow,
    mode: "created" | "modified" | "both" = "created",
  ): Promise<{ count: number; query: string }> {
    const q = europePmcWindow(query, w, mode);
    const o = asObject(
      await this.http.json("europepmc", this.url(q, 1, "*", "idlist")),
    );
    if (!Number.isInteger(o.hitCount) || Number(o.hitCount) < 0)
      throw new Error("Invalid Europe PMC count");
    return { count: Number(o.hitCount), query: q };
  }
  async collect(
    query: string,
    w: DateWindow,
    options: {
      dateMode?: "created" | "modified" | "both";
      pageSize?: number;
      maxPages?: number;
    } = {},
  ): Promise<PageResult> {
    const size = options.pageSize ?? 100;
    if (!Number.isInteger(size) || size < 1 || size > 1000)
      throw new Error("Europe PMC page size must be 1..1000");
    const q = europePmcWindow(query, w, options.dateMode ?? "both");
    let cursor = "*",
      pages = 0,
      total: number | null = null;
    const records: MetadataRecord[] = [],
      seen = new Set<string>(),
      cursors = new Set<string>();
    for (;;) {
      if (pages >= (options.maxPages ?? 100))
        throw new Error("Europe PMC page budget reached before completion");
      if (cursors.has(cursor)) throw new Error("Europe PMC cursor repeated");
      cursors.add(cursor);
      const o = asObject(
        await this.http.json("europepmc", this.url(q, size, cursor)),
      );
      pages++;
      if (!Number.isInteger(o.hitCount) || Number(o.hitCount) < 0)
        throw new Error("Invalid Europe PMC response");
      if (total === null) total = Number(o.hitCount);
      const list = asObject(o.resultList).result;
      if (!Array.isArray(list))
        throw new Error("Missing Europe PMC result list");
      for (const item of list) {
        const r = normalizeEuropePmc(item, this.now());
        if (seen.has(r.record_id))
          throw new Error("Europe PMC returned a duplicate across pages");
        seen.add(r.record_id);
        records.push(r);
      }
      if (records.length >= total) {
        if (records.length !== total) throw new Error("Europe PMC count drift");
        break;
      }
      if (!list.length)
        throw new Error("Europe PMC ended before advertised count");
      const next = text(o.nextCursorMark);
      if (!next || next === cursor)
        throw new Error("Europe PMC cursor did not advance");
      cursor = next;
    }
    return {
      source: "europepmc",
      records,
      advertised_count: total ?? 0,
      retrieved_count: records.length,
      complete: true,
      query: q,
      query_translation: null,
      checked_at: this.now(),
      pages,
    };
  }
}
