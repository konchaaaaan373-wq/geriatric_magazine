/**
 * 1つの概念に版別の基準をまとめた受け渡し（work-reference/1）を、クラスタ目録（catalog.ts）のページに分ける（ADR-0013）。
 *
 * - 医学的な文章を新たに書かない。段落・年表・基準行は、元の項目IDのまま移すだけ（複製しない）。
 * - 基準行は edition の表記から基準セットを引き、その基準ページへ移す（setForEdition）。引けない行は概要ページに残し、警告する。
 * - 節は割付表（plan.sections）に従って移す。割付のない節は概要ページに残す。
 * - 基準ページ・比較ページの冒頭（definition）は、目録の書誌情報（基準名・発行主体・年）だけから作る定型文にする。
 *   医学的な主張を含まず、原典（基準行の出典）の書誌で人が確かめられる。照合・承認が済むまで公開されないのは他の項目と同じ。
 * - 中身のないページ（割付も基準行もない）は作らない。
 *
 * 入力も出力も非公開ファイル。出力は通常の import:reference でそのまま取り込める。
 */
import type { ReferenceBundle, ReferencePage, ReferenceParagraph } from './types.ts';
import { clusterById, criteriaSet, pageForSet, setForEdition, type CatalogPage, type ReferenceCluster } from './catalog.ts';

export interface SplitPlan {
  /** 受け渡しのページID → クラスタID（例 { "sarcopenia": "sarcopenia" }） */
  clusters: Record<string, string>;
  /** 節ID → 移す先のページID（目録の page.id） */
  sections?: Record<string, string>;
  /** 年表の移し先（既定：クラスタに history ページがあればそこ、なければ概要） */
  timeline?: Record<string, string>;
  /**
   * 版をまたいで同じ測定項目を比較表で横に並べるための対応付けの提案（align_key）。
   * 構成要素・測定法・補正の表記がどれかに一致し、align_key がまだない基準行に付ける。
   * 提案は基準行の内容になるため、人の項目照合（concept_item_checks）の対象になる。
   */
  align?: { key: string; component: string[]; method?: string[]; normalization?: string[] }[];
}

export interface SplitResult { bundle: ReferenceBundle; warnings: string[]; moves: { item: string; from: string; to: string }[] }

const taxonomyFor = (p: CatalogPage): ReferencePage['taxonomy'] =>
  p.type === 'criteria' ? 'diagnostic_criteria' : p.type === 'assessment' || p.type === 'measurement' || p.type === 'screening' ? 'assessment' : 'concept';

function leadFor(cluster: ReferenceCluster, page: CatalogPage, citeKeys: string[]): ReferenceParagraph | null {
  if (citeKeys.length === 0) return null;
  const citations = citeKeys.map((source_id) => ({ source_id, locator: '書誌情報（基準名・発行主体・年）' }));
  if (page.criteria_set) {
    const s = criteriaSet(cluster, page.criteria_set)!;
    return { id: `${page.id}-lead`, text: `${s.label}（${s.issuer}、${s.year}年）の基準を、構成要素・対象・境界値・測定条件ごとに、原典の該当箇所とあわせて示す。`, citations };
  }
  if (page.type === 'comparison' && page.compares) {
    const labels = page.compares.map((k) => criteriaSet(cluster, k)?.label ?? k);
    return { id: `${page.id}-lead`, text: `${labels.join('・')}の基準を、それぞれの基準ページに示した値から並べて比較する。`, citations };
  }
  return null;
}

function dekFor(cluster: ReferenceCluster, page: CatalogPage): string {
  if (page.criteria_set) return `${criteriaSet(cluster, page.criteria_set)!.label}の構成要素・対象・境界値・測定条件と、新旧の版との関係。`;
  if (page.type === 'comparison' && page.compares) return `${page.compares.map((k) => criteriaSet(cluster, k)?.label ?? k).join('・')}の違いを、版ごとの基準ページの値から並べて示す。`;
  return `${page.title}。`;
}

export function splitReferenceBundle(b: ReferenceBundle, plan: SplitPlan): SplitResult {
  const warnings: string[] = [];
  const moves: SplitResult['moves'] = [];
  const out = new Map<string, ReferencePage>();
  const order: string[] = [];

  const ensure = (cluster: ReferenceCluster, page: CatalogPage): ReferencePage => {
    let p = out.get(page.id);
    if (!p) {
      p = { id: page.id, title: page.title, dek: dekFor(cluster, page), taxonomy: taxonomyFor(page), definition: null as unknown as ReferenceParagraph, sections: [], timeline: [], criteria: [], review_questions: [], related: [] };
      out.set(page.id, p);
      order.push(page.id);
    }
    return p;
  };

  for (const src of b.pages) {
    const clusterId = plan.clusters[src.id];
    if (!clusterId) { warnings.push(`page ${src.id}: no cluster in plan; kept as is`); out.set(src.id, src); order.push(src.id); continue; }
    const cluster = clusterById(clusterId);
    if (!cluster) throw new Error(`unknown cluster ${clusterId}`);
    const root = cluster.pages.find((p) => p.segment === null)!;
    const findTarget = (id: string | undefined, what: string): CatalogPage => {
      if (!id) return root;
      const t = cluster.pages.find((p) => p.id === id);
      if (!t) throw new Error(`${what}: target page ${id} is not in cluster ${cluster.id}`);
      return t;
    };

    // 概要ページ：定義・関連リンク・監修の問い（版名を含む問いは該当の基準ページへ）
    const overview = ensure(cluster, root);
    overview.definition = src.definition;
    overview.dek = src.dek;
    overview.taxonomy = src.taxonomy;
    overview.related = src.related;

    for (const s of src.sections) {
      const t = findTarget(plan.sections?.[s.id], `section ${s.id}`);
      ensure(cluster, t).sections.push(s);
      if (t.id !== root.id) moves.push({ item: s.id, from: src.id, to: t.id });
    }

    const history = cluster.pages.find((p) => p.type === 'history');
    for (const [n, t] of src.timeline.entries()) {
      const key = `${src.id}-timeline-${n + 1}`;
      const target = findTarget(plan.timeline?.[key] ?? history?.id, `timeline ${key}`);
      ensure(cluster, target).timeline.push(t);
      if (target.id !== root.id) moves.push({ item: key, from: src.id, to: target.id });
    }

    for (const c0 of src.criteria) {
      const rule = c0.align_key ? undefined : plan.align?.find((a) => a.component.includes(c0.component)
        && (!a.method || a.method.includes(c0.method)) && (!a.normalization || a.normalization.includes(c0.normalization)));
      const c = rule ? { ...c0, align_key: rule.key } : c0;
      if (rule) moves.push({ item: c.id, from: 'align', to: rule.key });
      const set = setForEdition(cluster, c.edition);
      const page = set ? pageForSet(cluster, set.key) : undefined;
      if (!page) { warnings.push(`criterion ${c.id}: edition "${c.edition}" has no criteria page; kept on ${root.id}`); overview.criteria.push(c); continue; }
      ensure(cluster, page).criteria.push(c);
      moves.push({ item: c.id, from: src.id, to: page.id });
    }

    for (const q of src.review_questions) {
      const set = cluster.criteria_sets.find((s) => q.includes(s.label));
      const page = set ? pageForSet(cluster, set.key) : undefined;
      (page && out.has(page.id) ? out.get(page.id)! : overview).review_questions.push(q);
    }

    // 比較ページ：比較する基準ページのどれかに基準行があれば作る（表は公開中の基準ページから導出するため、行は持たない）
    for (const cp of cluster.pages.filter((p) => p.type === 'comparison' && p.compares)) {
      const keys = new Set<string>();
      for (const k of cp.compares!) {
        const page = pageForSet(cluster, k);
        for (const c of (page && out.get(page.id)?.criteria) ?? []) keys.add(c.source_id);
      }
      if (keys.size > 0 || out.has(cp.id)) {
        const p = ensure(cluster, cp);
        if (!p.definition) p.definition = leadFor(cluster, cp, [...keys].sort())!;
      }
    }
  }

  // 冒頭の段落がまだないページ（基準ページ）は、書誌情報だけの定型文を作る
  for (const id of order) {
    const p = out.get(id)!;
    if (p.definition) continue;
    let ref: { cluster: ReferenceCluster; page: CatalogPage } | undefined;
    for (const c of Object.values(plan.clusters)) {
      const cl = clusterById(c);
      const pg = cl?.pages.find((x) => x.id === id);
      if (cl && pg) { ref = { cluster: cl, page: pg }; break; }
    }
    const keys = [...new Set(p.criteria.map((c) => c.source_id))].sort();
    const lead = ref ? leadFor(ref.cluster, ref.page, keys) : null;
    if (lead) { p.definition = lead; continue; }
    const first = p.sections.find((s) => s.paragraphs.length > 0);
    if (first) { p.definition = first.paragraphs.shift()!; moves.push({ item: p.definition.id, from: first.id, to: `${id}:definition` }); continue; }
    if (p.criteria.length > 0 || p.timeline.length > 0) throw new Error(`page ${id}: has items but no opening paragraph could be made`);
    warnings.push(`page ${id}: nothing to show; dropped`);
    out.delete(id);
  }

  const pages = order.filter((id) => out.has(id)).map((id) => out.get(id)!);
  for (const p of pages) p.sections = p.sections.filter((s) => s.paragraphs.length > 0);
  return { bundle: { ...b, pages }, warnings, moves };
}
