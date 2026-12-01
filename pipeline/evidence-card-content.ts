/**
 * 書誌カードの中身（ADR-0015）。DB に触れない純粋な関数で、カードの版を作る側（pipeline/evidence-card.ts）と、
 * 公開版に出してよいかを確かめる側（pipeline/snapshot.ts）の両方が同じ計算をする。
 *
 * カードに入れるのは、公開版の研究ページに出す書誌だけ（原題・文書の種類・雑誌・巻号・頁・著者・出版日・言語・出版種別・識別子・テーマ）。
 * 訳題・研究デザイン・項目・結果は、それぞれ人の照合を別に要求しているので入れない。要約・AI の文章は入れない。
 * 承認はこの中身のハッシュに結びつく。書誌が後から変わると、承認済みのカードと一致しなくなり、公開版から外れる（再承認まで）。
 */
import type { PartialDate } from './dates.ts';
import type { EvidenceView, IdentifierView } from './snapshot-types.ts';
import { sha256 } from './hash.ts';

export type CardSource = Pick<EvidenceView,
  'evidence_id' | 'document_type' | 'title_original' | 'journal' | 'journal_abbr' | 'volume' | 'issue' | 'pages' | 'authors' | 'author_count'
  | 'pub_date' | 'epub_date' | 'languages' | 'publication_types' | 'identifiers' | 'topics'>;

export interface EvidenceCard {
  evidence_id: string;
  document_type: string;
  title_original: string;
  journal: string | null;
  journal_abbr: string | null;
  volume: string | null;
  issue: string | null;
  pages: string | null;
  authors: string[];
  author_count: number | null;
  pub_date: PartialDate | null;
  epub_date: PartialDate | null;
  languages: string[];
  publication_types: string[];
  identifiers: Pick<IdentifierView, 'type' | 'value'>[];
  topics: string[];
}

const sorted = (xs: readonly string[]) => [...xs].sort();

export function cardContent(e: CardSource): EvidenceCard {
  return {
    evidence_id: e.evidence_id,
    document_type: e.document_type,
    title_original: e.title_original,
    journal: e.journal ?? null,
    journal_abbr: e.journal_abbr ?? null,
    volume: e.volume ?? null,
    issue: e.issue ?? null,
    pages: e.pages ?? null,
    authors: [...e.authors], // 著者の順序は意味がある
    author_count: e.author_count ?? null,
    pub_date: e.pub_date ?? null,
    epub_date: e.epub_date ?? null,
    languages: sorted(e.languages),
    publication_types: sorted(e.publication_types),
    identifiers: e.identifiers.map((i) => ({ type: i.type, value: i.value })).sort((a, b) => a.type.localeCompare(b.type) || a.value.localeCompare(b.value)),
    topics: sorted(e.topics),
  };
}

export function cardHash(c: EvidenceCard | unknown): string {
  return sha256(c);
}

/** 承認済みのカード（extra.card）が、いまの書誌と同じか */
export function cardMatches(approved: unknown, e: CardSource): boolean {
  return approved != null && typeof approved === 'object' && cardHash(approved) === cardHash(cardContent(e));
}

export const cardAssetId = (evidenceId: string) => `card-${evidenceId}`;

/** カードの承認のチェックリスト（作業台・CLI 共通） */
export const CARD_CHECKLIST: readonly (readonly [string, string])[] = [
  ['bibliography_matches_source', '題・雑誌・巻号・出版日・著者・識別子が、原典（PubMed・出版社のページ）と一致する'],
  ['topics_appropriate', 'テーマの割当が妥当'],
  ['no_notice_at_source', '原典のページで撤回・訂正・懸念表明の告知がないことを確かめた'],
];
