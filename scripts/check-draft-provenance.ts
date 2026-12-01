/**
 * AI 下書き（work-clinical/1）の数値の出どころを、原著の抄録と機械的に突き合わせる（人の照合の前の自己検査）。
 *
 *   npx tsx scripts/check-draft-provenance.ts <clinical-evidence.json> <abstracts.json>
 *
 * abstracts.json は { "<pmid>": { "title": "...", "abstract": [{ "label": "Results", "text": "..." }] } }（非公開の作業ファイル。リポジトリに置かない）。
 * 確かめること：
 *   - 効果量・信頼区間の上下限・対象人数が、抄録に数として現れる（計算・丸め・換算した数を下書きに入れない）
 *   - 数値の原文位置（"Abstract / <見出し>"）が、抄録に実在する見出しを指す
 *   - 抄録の英文を長く写していない（連続する8語以上の一致。rights.abstract_reproduced=false の確認）
 * 合格しても内容が正しいことは意味しない。照合と承認は人が行う。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ClinicalEvidence } from '../pipeline/import/work-types.ts';

export interface AbstractRecord { title: string; abstract: { label: string | null; text: string }[] }
export interface ProvenanceIssue { evidence_id: string; rule: 'number-not-in-abstract' | 'unknown-locator' | 'missing-abstract' | 'copied-text'; detail: string }

/** 抄録に現れる数（桁区切り・中点の小数・各種マイナス記号を正規化） */
export function numbersIn(text: string): number[] {
  const t = text.replace(/[−–—]/g, '-').replace(/(\d)·(\d)/g, '$1.$2')
    // 桁区切り：カンマと、細い空白・句読点空白・ノーブレークスペース（例：206 693）。普通の空白は区切りとみなさない
    .replace(/(\d)[,\u00a0\u2008\u2009\u202f](?=\d{3}\b)/g, '$1');
  return [...t.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
}

function present(n: number, pool: number[]): boolean {
  return pool.some((p) => Math.abs(p - n) < 1e-9 || Math.abs(Math.abs(p) - Math.abs(n)) < 1e-9);
}

const words = (s: string) => s.toLowerCase().match(/[a-z][a-z-]*/g) ?? [];

export function checkProvenance(entries: ClinicalEvidence[], abstracts: Record<string, AbstractRecord>, minCopiedWords = 8): ProvenanceIssue[] {
  const issues: ProvenanceIssue[] = [];
  for (const e of entries) {
    const add = (rule: ProvenanceIssue['rule'], detail: string) => issues.push({ evidence_id: e.evidence_id, rule, detail });
    const a = e.identifiers.pmid ? abstracts[e.identifiers.pmid] : undefined;
    if (!a) { add('missing-abstract', `no abstract for PMID ${e.identifiers.pmid ?? '—'}`); continue; }
    const text = [a.title, ...a.abstract.map((p) => p.text)].join(' ');
    const pool = numbersIn(text);
    if (e.population.sample_size != null && !present(e.population.sample_size, pool)) add('number-not-in-abstract', `sample_size ${e.population.sample_size}`);
    const labels = new Set(a.abstract.map((p) => p.label).filter((x): x is string => !!x));
    for (const m of e.metrics) {
      for (const [k, v] of [['estimate', m.estimate], ['ci_low', m.ci95?.[0]], ['ci_high', m.ci95?.[1]]] as const) {
        if (v != null && !present(v, pool)) add('number-not-in-abstract', `${m.label}: ${k} ${v}`);
      }
      const loc = m.source_locator.match(/^Abstract(?:\s*\/\s*(.+))?$/);
      if (!loc) add('unknown-locator', `${m.label}: ${m.source_locator}`);
      else if (loc[1] && !labels.has(loc[1].trim())) add('unknown-locator', `${m.label}: no section "${loc[1].trim()}" (sections: ${[...labels].join(', ') || 'none'})`);
    }
    // 抄録の英文の連続一致（日本語の下書きに英文を長く写していないか）
    const src = words(text);
    const grams = new Set<string>();
    for (let i = 0; i + minCopiedWords <= src.length; i++) grams.add(src.slice(i, i + minCopiedWords).join(' '));
    const prose = [e.research_question, e.scientific_importance, e.interpretation, e.applicability_to_older_adults, e.practice_boundary, ...e.bias_and_limitations, e.pico.population, e.pico.intervention, e.pico.comparator].join(' ');
    const w = words(prose);
    for (let i = 0; i + minCopiedWords <= w.length; i++) {
      const g = w.slice(i, i + minCopiedWords).join(' ');
      if (grams.has(g)) { add('copied-text', g); break; }
    }
  }
  return issues;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const [draftFile, abstractFile] = process.argv.slice(2);
  if (!draftFile || !abstractFile) {
    console.error('usage: npx tsx scripts/check-draft-provenance.ts <clinical-evidence.json> <abstracts.json>');
    process.exit(2);
  }
  const entries = JSON.parse(readFileSync(draftFile, 'utf8')) as ClinicalEvidence[];
  const abstracts = JSON.parse(readFileSync(abstractFile, 'utf8')) as Record<string, AbstractRecord>;
  const issues = checkProvenance(entries, abstracts);
  for (const i of issues) console.log(`[${i.rule}] ${i.evidence_id}: ${i.detail}`);
  console.log(`${entries.length} draft(s), ${entries.reduce((n, e) => n + e.metrics.length, 0)} metric(s), ${issues.length} issue(s)`);
  if (issues.length) process.exitCode = 1;
}
