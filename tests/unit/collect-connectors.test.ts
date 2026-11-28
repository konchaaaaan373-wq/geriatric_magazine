import { test } from "vitest";
import assert from "node:assert/strict";
import { AbstractPermissionError, Pubmed, parsePubmed, pubmedWindow } from "../../pipeline/collect/pubmed.ts";
import { EuropePmc, normalizeEuropePmc } from "../../pipeline/collect/europepmc.ts";
import { Crossref, normalizeCrossref } from "../../pipeline/collect/crossref.ts";
import { doi, partialDate, splitWindow } from "../../pipeline/collect/util.ts";
import { mockHttp, json, NOW, xml } from "./collect-helpers.ts";
const w = { from: "2026-11-21", to: "2026-11-27" };
test("PubMed XML preserves inline title order and excludes protected abstract", () => {
  const r = parsePubmed(xml(["1"]), NOW)[0]!;
  assert.equal(r.title_original, "Effect of exercise & nutrition in adults 1");
  assert.equal(r.identifiers.doi, "10.5555/fixture.1");
  assert.equal(r.languages[0], "jpn");
  assert.deepEqual(r.publication_date, {
    value: "2020",
    precision: "year",
    raw: "2020",
  });
  assert.ok(!JSON.stringify(r).includes("PROTECTED-TEXT"));
  assert.equal(r.sources[0]!.modified_date, "2026-11-27");
  assert.deepEqual(r.study_countries, []);
});
test("RetractionIn applies to original, RetractionOf to affected target", () => {
  assert.deepEqual(
    parsePubmed(xml(["1"], "RetractionIn"), NOW)[0]!.integrity_events[0]!
      .target,
    { pmid: "1" },
  );
  assert.deepEqual(
    parsePubmed(xml(["1"], "RetractionOf"), NOW)[0]!.integrity_events[0]!
      .target,
    { pmid: "99" },
  );
});
test("Erratum is not a retraction", () => {
  const e = parsePubmed(xml(["1"], "ErratumFor"), NOW)[0]!.integrity_events[0]!;
  assert.equal(e.kind, "correction");
  assert.equal(e.status, "candidate");
});
test("Malformed or entity-bearing XML fails closed", () => {
  assert.throws(() => parsePubmed("<PubmedArticleSet>", NOW), /Invalid/);
  assert.throws(
    () => parsePubmed('<!DOCTYPE a [<!ENTITY x "boom">]><a/>', NOW),
    /entity/,
  );
});
test("Create/revision windows retain Boolean grouping and accept leap dates", () => {
  const q = pubmedWindow("a OR b", w, "both");
  assert.match(q, /^\(a OR b\) AND/);
  assert.match(q, /\[crdt\]/);
  assert.match(q, /\[lr\]/);
  assert.deepEqual(splitWindow({ from: "2024-02-28", to: "2024-03-01" }), [
    { from: "2024-02-28", to: "2024-02-29" },
    { from: "2024-03-01", to: "2024-03-01" },
  ]);
});
test("PubMed EFetch processes every requested batch", async () => {
  const { http, calls } = mockHttp("pubmed", (u) =>
    u.pathname.endsWith("esearch.fcgi")
      ? json({
          esearchresult: {
            count: "3",
            idlist: ["1", "2", "3"],
            querytranslation: "translated",
          },
        })
      : new Response(xml(u.searchParams.get("id")!.split(","))),
  );
  const r = await new Pubmed(http, { now: () => NOW, abstractAcquisitionPermitted: true }).collect("older", w, {
    batchSize: 2,
  });
  assert.equal(r.records.length, 3);
  assert.equal(r.pages, 3);
  assert.equal(calls.length, 3);
  assert.equal(r.complete, true);
});
test("Missing IDs and provider errors cannot become complete runs", async () => {
  const a = mockHttp("pubmed", () => new Response(xml(["1"])));
  await assert.rejects(
    new Pubmed(a.http, { now: () => NOW, abstractAcquisitionPermitted: true }).fetchIds(["1", "2"]),
    /Incomplete/,
  );
  const b = mockHttp("pubmed", () =>
    json({ esearchresult: { count: "5", idlist: ["1"] } }),
  );
  await assert.rejects(
    new Pubmed(b.http, { now: () => NOW, abstractAcquisitionPermitted: true }).collect("older", w),
    /incomplete/,
  );
});
test("Over-10,000 single-day query raises an explicit cap failure", async () => {
  const { http } = mockHttp("pubmed", () =>
    json({ esearchresult: { count: "10001", idlist: [] } }),
  );
  await assert.rejects(
    new Pubmed(http, { now: () => NOW, abstractAcquisitionPermitted: true }).collect("broad", {
      from: "2026-11-27",
      to: "2026-11-27",
    }),
    /single date/,
  );
});
test("Europe PMC traverses cursor pages and keeps source identities", async () => {
  const { http, calls } = mockHttp("europepmc", (_u, n) =>
    json(
      n === 0
        ? {
            hitCount: 3,
            nextCursorMark: "next",
            resultList: {
              result: [
                { source: "MED", id: "1", title: "Fixture one" },
                { source: "MED", id: "2", title: "Fixture two" },
              ],
            },
          }
        : {
            hitCount: 3,
            nextCursorMark: "end",
            resultList: {
              result: [{ source: "PPR", id: "P1", title: "Fixture preprint" }],
            },
          },
    ),
  );
  const r = await new EuropePmc(http, () => NOW).collect("frailty", w, {
    pageSize: 2,
  });
  assert.equal(r.records.length, 3);
  assert.equal(calls[1]!.searchParams.get("cursorMark"), "next");
  assert.equal(
    calls[0]!.searchParams.has("sort"),
    false,
    "Only documented REST parameters; unsupported sort caused live HTTP 503",
  );
  assert.equal(r.records[2]!.identifiers.pmid, null);
});
test("Europe PMC short or repeated pages fail before a false success", async () => {
  const a = mockHttp("europepmc", () =>
    json({
      hitCount: 3,
      nextCursorMark: "*",
      resultList: { result: [{ source: "MED", id: "1", title: "Fixture" }] },
    }),
  );
  await assert.rejects(
    new EuropePmc(a.http, () => NOW).collect("older", w),
    /did not advance/,
  );
  const b = mockHttp("europepmc", (_u, n) =>
    json({
      hitCount: 3,
      nextCursorMark: "p" + n,
      resultList: { result: [{ source: "MED", id: "1", title: "Fixture" }] },
    }),
  );
  await assert.rejects(
    new EuropePmc(b.http, () => NOW).collect("older", w),
    /duplicate/,
  );
});
test("Europe PMC open-access flag is only a hint, never a publication licence", () => {
  const r = normalizeEuropePmc(
    {
      source: "MED",
      id: "1",
      title: "Fixture",
      isOpenAccess: "Y",
      abstractText: "DO NOT STORE",
      firstPublicationDate: "2020-01-01",
    },
    NOW,
  );
  assert.equal(r.content_access.oa_hint, true);
  assert.equal(r.content_access.ai_content_permission, "not_assessed");
  assert.equal(r.publication_date!.precision, "provider_day");
  assert.ok(!JSON.stringify(r).includes("DO NOT STORE"));
});
const cross = (id: string) => ({
  DOI: "10.5555/" + id,
  title: ["Fixture " + id],
  "container-title": ["Fixture Journal"],
  published: { "date-parts": [[2020]] },
});
test("Crossref carries update-to relations, not protected abstracts", () => {
  const r = normalizeCrossref(
    {
      ...cross("notice"),
      abstract: "DO NOT STORE",
      "update-to": [{ DOI: "10.5555/original", type: "retraction" }],
    },
    NOW,
  );
  assert.equal(r.integrity_events[0]!.target.doi, "10.5555/original");
  assert.equal(r.integrity_events[0]!.kind, "retraction");
  assert.ok(!JSON.stringify(r).includes("DO NOT STORE"));
  assert.equal(r.publication_date!.value, "2020");
});
test("Crossref follows next-cursor even when token stays constant, using record progress", async () => {
  const { http, calls } = mockHttp("crossref", (_u, n) =>
    json({
      status: "ok",
      message: {
        "total-results": 2,
        "next-cursor": "constant-token",
        items: [cross(String(n + 1))],
      },
    }),
  );
  const r = await new Crossref(http, () => NOW).collect("fixture", w, {
    rows: 1,
  });
  assert.equal(r.records.length, 2);
  assert.equal(calls[1]!.searchParams.get("cursor"), "constant-token");
});
test("Crossref page budget and wrong DOI are explicit errors", async () => {
  const a = mockHttp("crossref", () =>
    json({
      status: "ok",
      message: { "total-results": 2, "next-cursor": "n", items: [cross("1")] },
    }),
  );
  await assert.rejects(
    new Crossref(a.http, () => NOW).collect("fixture", w, {
      rows: 1,
      maxPages: 1,
    }),
    /budget/,
  );
  const b = mockHttp("crossref", () =>
    json({ status: "ok", message: cross("other") }),
  );
  await assert.rejects(
    new Crossref(b.http, () => NOW).lookup("10.5555/wanted"),
    /different DOI/,
  );
});
test("DOI normalization and partial dates do not invent precision", () => {
  assert.equal(doi("https://doi.org/10.5555%2FTEST"), "10.5555/test");
  assert.equal(doi("not-a-doi"), null);
  assert.deepEqual(partialDate([2020, 2], "2020 Feb"), {
    value: "2020-02",
    precision: "month",
    raw: "2020 Feb",
  });
});
test("PubMed EFetch is not requested until abstract acquisition is permitted (no network call at all)", async () => {
  const { http, calls } = mockHttp("pubmed", () => json({}));
  const p = new Pubmed(http, () => NOW);
  await assert.rejects(p.collect("older", w), AbstractPermissionError);
  await assert.rejects(p.fetchIds(["1"]), AbstractPermissionError);
  assert.equal(calls.length, 0);
});
test("A second correction notice keeps its own identity (PubMed In/Of, Crossref update-to/updated-by/relation)", () => {
  const two =
    '<?xml version="1.0"?><PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>5</PMID><Article><Journal><Title>J</Title></Journal><ArticleTitle>T</ArticleTitle></Article>' +
    '<CommentsCorrectionsList><CommentsCorrections RefType="ErratumIn"><PMID>71</PMID></CommentsCorrections><CommentsCorrections RefType="ErratumIn"><PMID>72</PMID></CommentsCorrections>' +
    '<CommentsCorrections RefType="RetractionOf"><PMID>9</PMID></CommentsCorrections></CommentsCorrectionsList></MedlineCitation></PubmedArticle></PubmedArticleSet>';
  const ev = parsePubmed(two, NOW)[0]!.integrity_events;
  assert.deepEqual(ev.map((e) => [e.relation, e.target.pmid, e.notice?.pmid]), [
    ["ErratumIn", "5", "71"],
    ["ErratumIn", "5", "72"],
    ["RetractionOf", "9", "5"],
  ]);
  const cr = normalizeCrossref(
    {
      DOI: "10.5555/original",
      title: ["Original"],
      type: "journal-article",
      "updated-by": [{ type: "retraction", DOI: "10.5555/notice" }],
      relation: { "is-retracted-by": [{ id: "10.5555/notice2", "id-type": "doi" }] },
    },
    NOW,
  ).integrity_events;
  assert.deepEqual(cr.map((e) => [e.kind, e.target.doi, e.notice?.doi]), [
    ["retraction", "10.5555/original", "10.5555/notice"],
    ["retraction", "10.5555/original", "10.5555/notice2"],
  ]);
});
