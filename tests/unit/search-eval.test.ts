/**
 * 検索評価セットを、リポジトリ内の入力だけから作った試作スナップショット（組み込みDB）で実行する。
 * 公開版と同じく訳題（AI 下書き）を外した条件でも、必ず出るべき研究が出ることを確かめる。
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { fixtureSnapshots } from '../../pipeline/fixture-snapshot.ts';
import { toIndexItem } from '../../src/lib/evidence-index.ts';
import { filterAndSort, type Filters, type IndexItem } from '../../src/lib/search.ts';
import { SYNONYM_GROUPS } from '../../src/lib/search-vocab.ts';
import { SEARCH_EVAL } from '../fixtures/search-eval.ts';

const F: Filters = { q: '', topic: '', design: '', year: '', lang: '', sort: 'new' };
let withTitles: IndexItem[] = [];
let originalOnly: IndexItem[] = [];
let topicNames: Record<string, string> = {};
const pmidOf = new Map<string, string>();

beforeAll(async () => {
  const [snap] = await fixtureSnapshots(['preview']);
  topicNames = Object.fromEntries(snap!.topics.map((t) => [t.topic_id, t.name_ja]));
  for (const e of snap!.evidence) {
    const pmid = e.identifiers.find((i) => i.type === 'pmid')?.value;
    if (pmid) pmidOf.set(e.evidence_id, pmid);
  }
  withTitles = snap!.evidence.map(toIndexItem);
  originalOnly = snap!.evidence.map((e) => toIndexItem({ ...e, title_ja: null }));
}, 60_000);

function run(items: IndexItem[], q: string): string[] {
  return filterAndSort(items, { ...F, q }, undefined, SYNONYM_GROUPS, topicNames).map((it) => pmidOf.get(it.id) ?? it.id);
}

describe('search evaluation set (repository fixture)', () => {
  for (const mode of ['preview (AI titles)', 'public-like (original titles only)'] as const) {
    describe(mode, () => {
      for (const c of SEARCH_EVAL) {
        it(c.q, () => {
          const got = run(mode.startsWith('preview') ? withTitles : originalOnly, c.q);
          expect(c.must.filter((p) => !got.includes(p)), `missing for "${c.q}"`).toEqual([]);
          expect((c.mustNot ?? []).filter((p) => got.includes(p)), `unexpected for "${c.q}"`).toEqual([]);
        });
      }
    });
  }

  it('reports recall over the whole set and a baseline without synonyms', () => {
    const recall = (groups: typeof SYNONYM_GROUPS) => {
      let hit = 0, all = 0;
      for (const c of SEARCH_EVAL) {
        const got = filterAndSort(originalOnly, { ...F, q: c.q }, undefined, groups, {}).map((it) => pmidOf.get(it.id) ?? it.id);
        all += c.must.length;
        hit += c.must.filter((p) => got.includes(p)).length;
      }
      return hit / all;
    };
    const withVocab = recall(SYNONYM_GROUPS);
    const baseline = recall([]);
    console.log(JSON.stringify({ search_eval: { cases: SEARCH_EVAL.length, recall_with_synonyms_original_titles: withVocab, recall_baseline_no_synonyms_no_topics: Number(baseline.toFixed(3)) } }));
    expect(withVocab).toBe(1);
    expect(baseline).toBeLessThan(withVocab);
  });
});
