import { XMLParser, XMLValidator } from "fast-xml-parser";
import { MetadataHttp } from "./http.ts";
import {
  asArray,
  asObject,
  cleanTitle,
  doi,
  emptyRecord,
  numericId,
  partialDate,
  pmcid,
  splitWindow,
  text,
  validWindow,
} from "./util.ts";
import type {
  DateWindow,
  IntegrityEvent,
  MetadataRecord,
  PageResult,
  PartialDate,
} from "./types.ts";

interface Element {
  name: string;
  attrs: Record<string, unknown>;
  children: (Element | string)[];
}
function convert(items: unknown): (Element | string)[] {
  const out: (Element | string)[] = [];
  for (const item of asArray(items)) {
    const o = asObject(item);
    if ("#text" in o) {
      out.push(text(o["#text"]));
      continue;
    }
    for (const [name, children] of Object.entries(o)) {
      if (name === ":@" || name.startsWith("?") || name.startsWith("!"))
        continue;
      out.push({ name, attrs: asObject(o[":@"]), children: convert(children) });
    }
  }
  return out;
}
function kids(e: Element | undefined, name: string): Element[] {
  return (e?.children ?? []).filter(
    (n): n is Element => typeof n !== "string" && n.name === name,
  );
}
function child(e: Element | undefined, ...path: string[]): Element | undefined {
  for (const name of path) e = kids(e, name)[0];
  return e;
}
function content(e: Element | undefined): string {
  return (e?.children ?? [])
    .map((n) => (typeof n === "string" ? n : content(n)))
    .join("")
    .trim();
}
function date(e: Element | undefined): PartialDate | null {
  const y = content(child(e, "Year"));
  if (!y) {
    const raw = content(child(e, "MedlineDate"));
    return partialDate([raw.match(/\b\d{4}\b/)?.[0]], raw);
  }
  const rawMonth = content(child(e, "Month"));
  const monthNames = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const m = /^\d+$/.test(rawMonth)
    ? rawMonth
    : rawMonth
      ? String(monthNames.indexOf(rawMonth.slice(0, 3)) + 1)
      : "";
  const d = content(child(e, "Day"));
  return partialDate(
    [y, ...(m ? [m] : []), ...(d && m ? [d] : [])],
    [y, rawMonth, d].filter(Boolean).join(" "),
  );
}
export function parsePubmed(xml: string, now: string): MetadataRecord[] {
  if (/<!ENTITY/i.test(xml))
    throw new Error("XML entity declarations are not accepted");
  const validation = XMLValidator.validate(xml);
  if (validation !== true) throw new Error("Invalid PubMed XML");
  const parser = new XMLParser({
    preserveOrder: true,
    ignoreAttributes: false,
    parseTagValue: false,
    trimValues: false,
    processEntities: false,
    ignoreDeclaration: true,
  });
  const tree = convert(parser.parse(xml));
  const set = tree.find(
    (x): x is Element => typeof x !== "string" && x.name === "PubmedArticleSet",
  );
  if (!set) throw new Error("Missing PubmedArticleSet");
  const records: MetadataRecord[] = [];
  for (const article of [
    ...kids(set, "PubmedArticle"),
    ...kids(set, "PubmedBookArticle"),
  ]) {
    const citation = child(
      article,
      article.name === "PubmedBookArticle" ? "BookDocument" : "MedlineCitation",
    );
    const data = child(
      article,
      article.name === "PubmedBookArticle" ? "PubmedBookData" : "PubmedData",
    );
    const item = child(citation, "Article") ?? citation;
    const id = numericId(content(child(citation, "PMID")));
    if (!id) throw new Error("Missing PMID in returned citation");
    const record = emptyRecord(
      "pubmed",
      id,
      now,
      "https://pubmed.ncbi.nlm.nih.gov/" + id + "/",
    );
    record.identifiers.pmid = id;
    for (const a of kids(child(data, "ArticleIdList"), "ArticleId")) {
      const type = text(a.attrs["@_IdType"]);
      if (type === "doi") record.identifiers.doi = doi(content(a));
      if (type === "pmc") record.identifiers.pmcid = pmcid(content(a));
    }
    if (!record.identifiers.doi) {
      const loc = kids(item, "ELocationID").find(
        (x) => x.attrs["@_EIdType"] === "doi",
      );
      record.identifiers.doi = doi(content(loc));
    }
    record.title_original = cleanTitle(
      content(child(item, "ArticleTitle")) ||
        content(child(citation, "Book", "BookTitle")),
    );
    if (!record.title_original) throw new Error("Missing PubMed title");
    record.journal =
      content(child(item, "Journal", "Title")) ||
      content(child(citation, "Book", "BookTitle")) ||
      null;
    const electronic = kids(item, "ArticleDate").find(
      (x) => x.attrs["@_DateType"] === "Electronic",
    );
    record.publication_date =
      date(electronic) ??
      date(child(item, "Journal", "JournalIssue", "PubDate")) ??
      date(child(citation, "Book", "PubDate"));
    record.languages = kids(item, "Language").map(content).filter(Boolean);
    record.publication_types = kids(
      child(item, "PublicationTypeList"),
      "PublicationType",
    ).map(content);
    record.sources[0]!.modified_date =
      date(child(citation, "DateRevised"))?.value ?? null;
    for (const h of kids(child(data, "History"), "PubMedPubDate")) {
      if (h.attrs["@_PubStatus"] === "entrez")
        record.sources[0]!.indexed_date = date(h)?.value ?? null;
    }
    const url = record.sources[0]!.url;
    if (
      record.publication_types.some((t) => /retracted publication/i.test(t))
    ) {
      record.integrity_events.push({
        kind: "retraction",
        status: "candidate",
        target: { pmid: id },
        evidence_url: url,
        relation: "PubMed publication type: Retracted Publication",
      });
    }
    for (const c of kids(
      child(citation, "CommentsCorrectionsList"),
      "CommentsCorrections",
    )) {
      const relation = text(c.attrs["@_RefType"]);
      const targetId = numericId(content(child(c, "PMID")));
      let kind: IntegrityEvent["kind"] | null = null;
      if (/^Retraction(?:In|Of)$/.test(relation)) kind = "retraction";
      else if (/^Erratum(?:In|For)$/.test(relation)) kind = "correction";
      else if (/^ExpressionOfConcern(?:In|For)$/.test(relation))
        kind = "expression_of_concern";
      else if (/^Update(?:In|Of)$/.test(relation)) kind = "update";
      if (!kind) continue;
      // In = this record is affected; Of/For = this notice affects the target record.
      const target = /In$/.test(relation)
        ? { pmid: id }
        : targetId
          ? { pmid: targetId }
          : {};
      // In の場合は相手（訂正文・撤回通知）が通知、Of/For の場合はこの記録自身が通知
      const notice = /In$/.test(relation)
        ? targetId
          ? { pmid: targetId }
          : {}
        : { pmid: id };
      record.integrity_events.push({
        kind,
        status: "candidate",
        target,
        notice,
        evidence_url: url,
        relation,
      });
    }
    // Protected Abstract/OtherAbstract and publisher text are deliberately not persisted.
    records.push(record);
  }
  return records;
}
interface ESearch {
  esearchresult?: {
    count?: string;
    idlist?: string[];
    querytranslation?: string;
    errorlist?: unknown;
  };
  error?: string;
}
export type PubmedDateMode = "created" | "modified" | "both";
export function pubmedWindow(
  query: string,
  window: DateWindow,
  mode: PubmedDateMode,
): string {
  validWindow(window);
  const field = (tag: string) =>
    '("' +
    window.from.replaceAll("-", "/") +
    '"[' +
    tag +
    '] : "' +
    window.to.replaceAll("-", "/") +
    '"[' +
    tag +
    "])";
  return (
    "(" +
    query +
    ") AND " +
    (mode === "both"
      ? "(" + field("crdt") + " OR " + field("lr") + ")"
      : field(mode === "created" ? "crdt" : "lr"))
  );
}
export class AbstractPermissionError extends Error {
  constructor() {
    super(
      "PubMed EFetch XML includes abstracts; abstract acquisition permission is required before fetching (source_permissions DB-PUBMED/abstract)",
    );
  }
}
/**
 * EFetch の応答には抄録が含まれる。保存しなくても「取得」には当たるため、
 * 抄録の取得許可（source_permissions の DB-PUBMED / abstract の acquire）が確認されるまで EFetch を送らない。
 * 検索（ESearch、件数と PMID のみ）は許可の対象外。
 */
export interface PubmedOptions {
  now?: () => string;
  abstractAcquisitionPermitted?: boolean;
}
export class Pubmed {
  private readonly http: MetadataHttp;
  private readonly now: () => string;
  private readonly abstractAcquisitionPermitted: boolean;
  constructor(
    http: MetadataHttp,
    options: PubmedOptions | (() => string) = {},
  ) {
    const o = typeof options === "function" ? { now: options } : options;
    this.http = http;
    this.now = o.now ?? (() => new Date().toISOString());
    this.abstractAcquisitionPermitted = o.abstractAcquisitionPermitted ?? false;
  }
  private params(path: string, values: Record<string, string>): URL {
    const u = new URL("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/" + path);
    for (const [k, v] of Object.entries({
      db: "pubmed",
      tool: "GeriatricsMagazine",
      ...values,
    }))
      u.searchParams.set(k, v);
    return u;
  }
  async count(
    query: string,
    window: DateWindow,
    mode: PubmedDateMode = "created",
  ): Promise<{ count: number; query: string; translation: string | null }> {
    const q = pubmedWindow(query, window, mode);
    const r = await this.http.json<ESearch>(
      "pubmed",
      this.params("esearch.fcgi", { term: q, retmode: "json", retmax: "0" }),
    );
    const e = r.esearchresult;
    if (r.error || !e || e.errorlist || !/^\d+$/.test(e.count ?? ""))
      throw new Error("PubMed search rejected or malformed");
    return {
      count: Number(e.count),
      query: q,
      translation: e.querytranslation ?? null,
    };
  }
  async fetchIds(
    ids: string[],
    batchSize = 100,
  ): Promise<{ records: MetadataRecord[]; pages: number }> {
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 200)
      throw new Error("PubMed batch size must be 1..200");
    if (ids.some((id) => !numericId(id))) throw new Error("Invalid PMID");
    if (!this.abstractAcquisitionPermitted) throw new AbstractPermissionError();
    const wanted = [...new Set(ids)],
      records: MetadataRecord[] = [];
    let pages = 0;
    for (let i = 0; i < wanted.length; i += batchSize) {
      const part = wanted.slice(i, i + batchSize);
      const xml = await this.http.text(
        "pubmed",
        this.params("efetch.fcgi", { id: part.join(","), retmode: "xml" }),
      );
      const page = parsePubmed(xml, this.now());
      pages++;
      const returned = new Set(page.map((x) => x.identifiers.pmid));
      if (
        part.some((id) => !returned.has(id)) ||
        page.some((r) => !part.includes(r.identifiers.pmid!))
      )
        throw new Error("Incomplete or unexpected PubMed batch");
      records.push(...page);
    }
    return { records, pages };
  }
  async collect(
    query: string,
    window: DateWindow,
    options: { dateMode?: PubmedDateMode; batchSize?: number } = {},
  ): Promise<PageResult> {
    if (!this.abstractAcquisitionPermitted) throw new AbstractPermissionError(); // 検索も始めない
    const ids = new Set<string>();
    let searchPages = 0,
      rootCount = 0,
      translation: string | null = null;
    const mode = options.dateMode ?? "both";
    const visit = async (w: DateWindow, isRoot = false): Promise<void> => {
      const q = pubmedWindow(query, w, mode);
      const r = await this.http.json<ESearch>(
        "pubmed",
        this.params("esearch.fcgi", {
          term: q,
          retmode: "json",
          retmax: "10000",
          sort: "pub_date",
        }),
      );
      searchPages++;
      const e = r.esearchresult;
      if (
        r.error ||
        !e ||
        e.errorlist ||
        !/^\d+$/.test(e.count ?? "") ||
        !Array.isArray(e.idlist)
      )
        throw new Error("PubMed search rejected or malformed");
      const total = Number(e.count);
      if (isRoot) {
        rootCount = total;
        translation = e.querytranslation ?? null;
      }
      if (total > 10000) {
        const [a, b] = splitWindow(w);
        await visit(a);
        await visit(b);
        return;
      }
      if (e.idlist.length !== total || e.idlist.some((id) => !numericId(id)))
        throw new Error("PubMed ID set incomplete");
      for (const id of e.idlist) ids.add(id);
    };
    await visit(window, true);
    if (ids.size !== rootCount)
      throw new Error(
        "PubMed count drift across date partitions; retry window",
      );
    const fetched = await this.fetchIds([...ids], options.batchSize ?? 100);
    return {
      source: "pubmed",
      records: fetched.records,
      advertised_count: rootCount,
      retrieved_count: fetched.records.length,
      complete: true,
      query: pubmedWindow(query, window, mode),
      query_translation: translation,
      checked_at: this.now(),
      pages: searchPages + fetched.pages,
    };
  }
}
