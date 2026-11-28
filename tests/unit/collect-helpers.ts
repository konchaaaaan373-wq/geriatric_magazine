import type { Clock } from "../../pipeline/collect/http.ts";
import { MetadataHttp } from "../../pipeline/collect/http.ts";
import type { SourceId, MetadataRecord } from "../../pipeline/collect/types.ts";
import { emptyRecord } from "../../pipeline/collect/util.ts";
export const NOW = "2026-11-28T01:00:00.000Z";
export class FakeClock implements Clock {
  value = Date.parse(NOW);
  delays: number[] = [];
  now() {
    return this.value;
  }
  async sleep(ms: number) {
    this.delays.push(ms);
    this.value += ms;
  }
}
export function mockHttp(
  source: SourceId,
  fn: (u: URL, n: number) => Response | Promise<Response>,
) {
  let n = 0;
  const calls: URL[] = [],
    clock = new FakeClock();
  const http = new MetadataHttp({
    live: true,
    allowedSources: [source],
    clock,
    retries: 0,
    fetcher: async (u) => {
      calls.push(new URL(u));
      return fn(new URL(u), n++);
    },
  });
  return { http, calls, clock };
}
export const json = (
  v: unknown,
  status = 200,
  headers: Record<string, string> = {},
) =>
  new Response(JSON.stringify(v), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
export function fixture(id = "1"): MetadataRecord {
  const r = emptyRecord(
    "pubmed",
    id,
    NOW,
    "https://pubmed.ncbi.nlm.nih.gov/" + id + "/",
  );
  r.identifiers.pmid = id;
  r.title_original = "SYNTHETIC TEST FIXTURE " + id;
  return r;
}
export function xml(ids: string[], relation = ""): string {
  return (
    '<?xml version="1.0"?><PubmedArticleSet>' +
    ids
      .map(
        (id) =>
          "<PubmedArticle><MedlineCitation><PMID>" +
          id +
          "</PMID><DateRevised><Year>2026</Year><Month>11</Month><Day>27</Day></DateRevised>" +
          "<Article><Journal><JournalIssue><PubDate><Year>2020</Year></PubDate></JournalIssue><Title>Fixture Journal</Title></Journal>" +
          "<ArticleTitle>Effect of <i>exercise</i> &amp; nutrition in adults " +
          id +
          "</ArticleTitle>" +
          "<Abstract><AbstractText>PROTECTED-TEXT-MUST-NOT-PERSIST</AbstractText></Abstract><Language>jpn</Language>" +
          "<PublicationTypeList><PublicationType>Randomized Controlled Trial</PublicationType></PublicationTypeList></Article>" +
          (relation
            ? '<CommentsCorrectionsList><CommentsCorrections RefType="' +
              relation +
              '"><PMID>99</PMID></CommentsCorrections></CommentsCorrectionsList>'
            : "") +
          '</MedlineCitation><PubmedData><ArticleIdList><ArticleId IdType="pubmed">' +
          id +
          '</ArticleId><ArticleId IdType="doi">10.5555/FIXTURE.' +
          id +
          "</ArticleId></ArticleIdList></PubmedData></PubmedArticle>",
      )
      .join("") +
    "</PubmedArticleSet>"
  );
}
