/**
 * 正本DB → 公開用スナップショット（JSON）。
 * - public：人の承認済みで公開中の版だけ。未承認の記事・要約・訳題・内部情報を含めない。
 * - preview：認証付き試作環境向け。未承認を含むが、状態を必ず付ける。除外・保管は含めない。
 * 選別ロジックは純関数 selectForChannel に集約し、DBなしで検証できるようにする。
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Db } from './db.ts';
import { sha256 } from './hash.ts';
import { identifierUrl, type IdType } from './ids.ts';
import type { PartialDate } from './dates.ts';
import type { EditorialStatus } from './types.ts';
import {
  SNAPSHOT_SCHEMA_VERSION, snapshotHashBody,
  type AssetView, type Channel, type ConceptView, type CriterionView, type EvidenceView, type InternalView, type Snapshot, type TopicView,
} from './snapshot-types.ts';

/** DBから読み出した、チャネル選別前のモデル */
export interface AssetModel {
  asset_id: string;
  asset_kind: AssetView['asset_kind'];
  audience: AssetView['audience'];
  slug: string;
  topic_id: string | null;
  primary_evidence_id: string | null;
  /** 基準ページ（reference_page）の概念 */
  concept_id?: string | null;
  editorial_status: EditorialStatus;
  hold_reason: string | null;
  current: VersionModel | null;
  live: VersionModel | null; // 公開中かつ承認が有効な版（live_assets ビュー）
}
export interface VersionModel {
  version_no: number;
  title: string;
  dek: string | null;
  body: { sections: AssetView['sections']; extra: Record<string, unknown> };
  evidence_ids: string[];
  created_by_kind: 'human' | 'ai';
  created_at: string;
}
export interface FullModel {
  evidence: Omit<EvidenceView, 'summary' | 'related_articles' | 'title_ja'>[];
  translations: Record<string, { text: string; status: 'ai_draft' | 'human_draft' | 'verified' | 'official' }>;
  /** 情報源ごとの書誌の公開（再配布）可否。allowed / conditional のみ true。未登録は false。 */
  metadataPublishable: Record<string, boolean>;
  topics: { topic_id: string; name_ja: string; name_en: string | null; sort_order: number }[];
  assets: AssetModel[];
  /** 基本概念と全基準行（チャネル選別前） */
  concepts?: (Omit<ConceptView, 'page' | 'criteria'> & { criteria: CriterionView[] })[];
  internal: InternalView;
}

const EXCLUDED: EditorialStatus[] = ['excluded', 'archived', 'candidate'];

function toAssetView(a: AssetModel, v: VersionModel, approved: boolean): AssetView {
  return {
    asset_id: a.asset_id,
    asset_kind: a.asset_kind,
    audience: a.audience,
    slug: a.slug,
    topic_id: a.topic_id,
    title: v.title,
    dek: v.dek,
    sections: v.body.sections,
    extra: v.body.extra ?? {},
    evidence_ids: v.evidence_ids,
    editorial_status: approved ? 'published' : a.editorial_status,
    human_approved: approved,
    version_no: v.version_no,
    created_by_kind: v.created_by_kind,
    updated_at: v.created_at,
    hold_reason: approved ? null : a.hold_reason,
  };
}

/** チャネルに応じて資産の表示版を決める。public は live のみ。 */
export function pickAssetView(a: AssetModel, channel: Channel): AssetView | null {
  if (channel === 'public') return a.live ? toAssetView(a, a.live, true) : null;
  if (EXCLUDED.includes(a.editorial_status) || !a.current) return null;
  return toAssetView(a, a.current, false);
}

/** 公開版の原文位置：人が照合した位置と https の出典 URL だけ（AI の抽出メモ・確認範囲の注記は除く） */
export function publicLocator(l: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!l) return null;
  const out: Record<string, unknown> = {};
  if (typeof l['section'] === 'string' && l['section'].trim()) out['section'] = l['section'];
  if (typeof l['source_url'] === 'string' && /^https:\/\//.test(l['source_url'])) out['source_url'] = l['source_url'];
  return Object.keys(out).length ? out : null;
}

export function selectForChannel(model: FullModel, channel: Channel, generatedAt = new Date().toISOString()): Snapshot {
  const views = new Map<string, AssetView>();
  for (const a of model.assets) {
    const v = pickAssetView(a, channel);
    if (v) views.set(a.asset_id, v);
  }
  const summaries = new Map<string, AssetView>();
  for (const a of model.assets) {
    const v = views.get(a.asset_id);
    if (v && a.asset_kind === 'evidence_summary' && a.primary_evidence_id) summaries.set(a.primary_evidence_id, v);
  }
  const articles = [...views.values()].filter((v) => v.asset_kind === 'article');

  const evidence: EvidenceView[] = [];
  for (const e of model.evidence) {
    const summary = summaries.get(e.evidence_id) ?? null;
    if (channel === 'public' && (!summary || e.retracted || e.notice_open)) continue; // 公開は承認済み要約があり、訂正・撤回の裁定待ちでない研究だけ
    if (channel === 'public' && !model.metadataPublishable[e.source_id]) continue; // 情報源が書誌の公開を認めていない
    const designVerified = e.fields['study_design']?.human_verified === true;
    const tr = model.translations[e.evidence_id];
    evidence.push({
      ...e,
      // public では人が確認した訳題だけを出す
      // 研究デザインも、public では人が照合した場合だけ出す（fields と同じ基準）
      design: channel === 'public' && !designVerified ? null : e.design,
      title_ja: tr && (channel === 'preview' || tr.status === 'verified' || tr.status === 'official') ? tr : null,
      // public では人の検証済みの値だけを出す
      fields: channel === 'public' ? Object.fromEntries(Object.entries(e.fields).filter(([, f]) => f.human_verified)) : e.fields,
      // public では人の検証済みの値だけを出す。原文位置は人が照合した位置（section）と出典 URL だけにし、抽出時の AI メモ（note）は出さない
      outcomes: channel === 'public' ? e.outcomes.filter((o) => o.human_verified).map((o) => ({ ...o, locator: publicLocator(o.locator) })) : e.outcomes,
      summary,
      related_articles: articles.filter((a) => a.evidence_ids.includes(e.evidence_id)).map((a) => a.asset_id),
    });
  }
  const evidenceIds = new Set(evidence.map((e) => e.evidence_id));
  // 記事が参照する根拠のうち、このチャネルに存在するものだけを残す（リンク切れ防止）
  for (const a of articles) a.evidence_ids = a.evidence_ids.filter((id) => evidenceIds.has(id));

  const topics: TopicView[] = model.topics
    .map((t) => {
      const page = [...views.values()].find((v) => v.asset_kind === 'topic_page' && v.topic_id === t.topic_id) ?? null;
      return {
        ...t,
        page,
        evidence_ids: evidence.filter((e) => e.topics.includes(t.topic_id)).map((e) => e.evidence_id),
        article_ids: articles.filter((a) => a.topic_id === t.topic_id).map((a) => a.asset_id),
      };
    })
    .sort((a, b) => a.sort_order - b.sort_order);

  evidence.sort((a, b) => (b.pub_date?.iso ?? '').localeCompare(a.pub_date?.iso ?? '') || a.evidence_id.localeCompare(b.evidence_id));
  const concepts = selectConcepts(model, views, channel);
  const body = { evidence, topics, articles, concepts, internal: channel === 'preview' ? model.internal : null };
  return {
    meta: {
      schema_version: SNAPSHOT_SCHEMA_VERSION,
      channel,
      generated_at: generatedAt,
      content_hash: sha256(snapshotHashBody(body)),
      counts: { evidence: evidence.length, topics: topics.length, articles: articles.length },
    },
    ...body,
  };
}

/**
 * 基本概念の選別（ADR-0012）。
 * - public：公開中の基準ページがあり、全基準行が人の照合済みの「記載あり」で境界が揃っている概念だけ。1行でも欠ければ概念ごと出さない
 * - preview：基準ページの下書き（除外・保管は除く）か基準行がある概念。未照合の行も状態つきで出す
 */
export function selectConcepts(model: FullModel, views: Map<string, AssetView>, channel: Channel): ConceptView[] {
  const out: ConceptView[] = [];
  for (const c of model.concepts ?? []) {
    const asset = model.assets.find((a) => a.asset_kind === 'reference_page' && a.concept_id === c.concept_id && a.audience === 'professional');
    const page = asset ? views.get(asset.asset_id) ?? null : null;
    if (channel === 'public') {
      if (!page?.human_approved || c.criteria.length === 0) continue;
      const ok = c.criteria.every((k) => k.human_verified && k.data_status === 'reported'
        && (k.threshold_kind === 'categorical' || (k.comparator != null && k.value != null && k.unit != null)));
      if (!ok) continue;
    } else if (!page && c.criteria.length === 0) continue;
    out.push({ ...c, page, criteria: c.criteria });
  }
  return out.sort((a, b) => a.sort_order - b.sort_order || a.concept_id.localeCompare(b.concept_id));
}

// ------------------------------------------------------------------
// DB 読み出し
// ------------------------------------------------------------------
const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : d == null ? null : String(d));
const dateOnly = (d: unknown) => (d instanceof Date ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : d == null ? null : String(d).slice(0, 10));
const partial = (d: unknown, p: unknown): PartialDate | null => {
  const s = dateOnly(d);
  return s && p ? { iso: s, precision: p as PartialDate['precision'] } : null;
};

export async function loadModel(db: Db): Promise<FullModel> {
  const recs = await db.query(`
    SELECT r.*, rv.retrieved_at, rv.content_hash, rv.source_id,
      COALESCE((SELECT json_agg(json_build_object('type', i.id_type, 'value', i.value_normalized) ORDER BY i.id_type) FROM identifiers i WHERE i.evidence_id = r.evidence_id), '[]') AS ids,
      COALESCE((SELECT array_agg(t.topic_id ORDER BY t.topic_id) FROM record_topics t WHERE t.evidence_id = r.evidence_id), '{}') AS topics,
      (SELECT EXISTS (SELECT 1 FROM retracted_evidence x WHERE x.evidence_id = r.evidence_id)) AS retracted,
      (SELECT EXISTS (SELECT 1 FROM evidence_with_open_notice x WHERE x.evidence_id = r.evidence_id)) AS notice_open
    FROM records r
    JOIN LATERAL (SELECT * FROM record_versions v WHERE v.evidence_id = r.evidence_id AND v.is_current ORDER BY v.version_id DESC LIMIT 1) rv ON true
    ORDER BY r.evidence_id`);
  const fields = await db.query(`SELECT * FROM study_fields`);
  const outcomes = await db.query(`SELECT * FROM outcomes ORDER BY outcome_id`);
  const assessments = await db.query(`SELECT * FROM assessments ORDER BY assessment_id`);
  const integ = await db.query(`SELECT * FROM integrity_events ORDER BY integrity_id`);
  const trs = await db.query(`SELECT * FROM record_translations WHERE field='title' AND language='ja'`);

  const evidence: FullModel['evidence'] = recs.rows.map((r) => {
    const f = fields.rows.filter((x) => x.evidence_id === r.evidence_id);
    const design = f.find((x) => x.field_key === 'study_design');
    return {
      evidence_id: r.evidence_id,
      document_type: r.document_type,
      design: design?.value ?? null,
      title_original: r.title_original,
      journal: r.journal,
      journal_abbr: r.journal_abbr,
      volume: r.volume,
      issue: r.issue,
      pages: r.pages,
      authors: r.authors,
      author_count: r.author_count,
      pub_date: partial(r.pub_date, r.pub_date_precision),
      epub_date: partial(r.epub_date, r.epub_date_precision),
      languages: r.languages,
      publication_types: r.publication_types,
      identifiers: (r.ids as { type: IdType; value: string }[]).map((i) => ({ type: i.type, value: i.value, url: identifierUrl({ type: i.type, normalized: i.value }) })),
      topics: r.topics,
      fields: Object.fromEntries(
        f.map((x) => [x.field_key, { value: x.value, data_status: x.data_status, statement_kind: x.statement_kind, derived_from: x.derived_from, human_verified: x.verified_by != null && x.verified_at != null }]),
      ),
      outcomes: outcomes.rows.filter((o) => o.evidence_id === r.evidence_id).map((o) => ({
        name: o.name, comparison: o.comparison, population: o.population, timepoint: o.timepoint, measure: o.measure,
        value: o.value == null ? null : Number(o.value), ci_low: o.ci_low == null ? null : Number(o.ci_low), ci_high: o.ci_high == null ? null : Number(o.ci_high),
        ci_level: Number(o.ci_level), ci_sided: o.ci_sided, ci_lower_unbounded: o.ci_lower_unbounded, ci_upper_unbounded: o.ci_upper_unbounded, unit: o.unit, absolute_effect: o.absolute_effect, adjusted: o.adjusted, data_status: o.data_status,
        human_verified: o.verified_by != null && o.verified_at != null, locator: o.locator,
      })),
      assessments: assessments.rows.filter((a) => a.evidence_id === r.evidence_id).map((a) => ({ tool: a.tool, tool_version: a.tool_version, judgement: a.judgement, formal_status: a.formal_status })),
      integrity: integ.rows.filter((i) => i.evidence_id === r.evidence_id && i.status !== 'dismissed').map((i) => ({ kind: i.kind, status: i.status, detail: i.detail, detected_at: iso(i.detected_at)! })),
      retracted: r.retracted,
      notice_open: r.notice_open,
      source_id: r.source_id,
      retrieved_at: iso(r.retrieved_at)!,
      record_version_hash: r.content_hash,
    };
  });

  const assetsQ = await db.query(`
    SELECT a.*, l.version_id AS live_version_id FROM editorial_assets a LEFT JOIN live_assets l ON l.asset_id = a.asset_id ORDER BY a.asset_id`);
  const versions = await db.query(`
    SELECT v.*, COALESCE((SELECT array_agg(e.evidence_id ORDER BY e.role, e.evidence_id) FROM asset_version_evidence e WHERE e.version_id = v.version_id), '{}') AS evidence_ids
    FROM asset_versions v`);
  const vmap = new Map(versions.rows.map((v) => [String(v.version_id), v]));
  const toVersion = (id: unknown): VersionModel | null => {
    const v = id == null ? undefined : vmap.get(String(id));
    return v ? { version_no: v.version_no, title: v.title, dek: v.dek, body: v.body, evidence_ids: v.evidence_ids, created_by_kind: v.created_by_kind, created_at: iso(v.created_at)! } : null;
  };
  const assets: AssetModel[] = assetsQ.rows.map((a) => ({
    asset_id: a.asset_id, asset_kind: a.asset_kind, audience: a.audience, slug: a.slug, topic_id: a.topic_id,
    primary_evidence_id: a.primary_evidence_id, concept_id: a.concept_id ?? null, editorial_status: a.editorial_status, hold_reason: a.hold_reason,
    current: toVersion(a.current_version_id), live: toVersion(a.live_version_id),
  }));

  const topics = (await db.query(`SELECT topic_id, name_ja, name_en, sort_order FROM topics ORDER BY sort_order`)).rows;
  const translations = Object.fromEntries(trs.rows.map((t) => [t.evidence_id, { text: t.text, status: t.status }]));

  const runs = await db.query(`SELECT * FROM ingestion_runs ORDER BY run_id DESC LIMIT 50`);
  const internal: InternalView = {
    review_queue: assets.filter((a) => !['published', 'archived'].includes(a.editorial_status)).map((a) => ({
      asset_id: a.asset_id, asset_kind: a.asset_kind, title: a.current?.title ?? '', editorial_status: a.editorial_status,
      version_no: a.current?.version_no ?? 0, hold_reason: a.hold_reason,
    })),
    ingestion_runs: runs.rows.map((r) => ({
      run_id: Number(r.run_id), source_id: r.source_id, status: r.status, started_at: iso(r.started_at)!, finished_at: iso(r.finished_at),
      fetched: r.fetched_count, inserted: r.inserted_count, duplicates: r.duplicate_count, conflicts: r.conflict_count, error_kind: r.error_kind,
    })),
    source_state: (await db.query(`SELECT source_id, last_success_window_end FROM source_state ORDER BY source_id`)).rows.map((s) => ({ source_id: s.source_id, last_success_window_end: iso(s.last_success_window_end) })),
    sources: (await db.query(`
      SELECT s.source_id, s.name, s.source_type, s.country_region, s.priority, s.acquisition_gate, s.enabled,
        (SELECT p.acquire || '/' || p.store || '/' || p.ai_process || '/' || p.publish FROM source_permissions p WHERE p.source_id = s.source_id AND p.data_kind = 'metadata') AS metadata_permission
      FROM sources s ORDER BY s.priority, s.source_id`)).rows,
    integrity_events: integ.rows.map((i) => ({ integrity_id: Number(i.integrity_id), evidence_id: i.evidence_id, kind: i.kind, status: i.status, detected_via: i.detected_via, detected_at: iso(i.detected_at)! })),
    identity_conflicts: Number((await db.query(`SELECT count(*) AS n FROM identity_conflicts WHERE status='open'`)).rows[0].n),
    ai_runs: (await db.query(`SELECT ai_run_id, provider, purpose, status, note FROM ai_runs ORDER BY ai_run_id`)).rows.map((r) => ({ ...r, ai_run_id: Number(r.ai_run_id) })),
    quality: await loadQuality(db),
  };
  const perms = await db.query<{ source_id: string; publish: string }>(`SELECT source_id, publish FROM source_permissions WHERE data_kind = 'metadata'`);
  const metadataPublishable = Object.fromEntries(perms.rows.map((p) => [p.source_id, p.publish === 'allowed' || p.publish === 'conditional']));
  const concepts = await loadConcepts(db, evidence);
  return { evidence, translations, metadataPublishable, topics, assets, concepts, internal };
}

async function loadQuality(db: Db): Promise<NonNullable<InternalView['quality']>> {
  const q = (await db.query(`
    SELECT
      (SELECT count(*) FROM review_issues WHERE status='open' AND severity='blocking')::int AS blocking_open,
      (SELECT count(*) FROM review_issues WHERE status='open' AND severity='advisory')::int AS advisory_open,
      (SELECT count(*) FROM review_issues WHERE status<>'open')::int AS closed,
      (SELECT count(*) FROM record_rights WHERE status<>'pending')::int AS rights_decided,
      (SELECT count(*) FROM record_rights WHERE status='pending')::int AS rights_pending,
      (SELECT count(*) FROM reviewers WHERE active)::int AS reviewers_active,
      (SELECT count(*) FROM reviewer_credentials c JOIN reviewers u USING (reviewer_id) WHERE u.active)::int AS with_passphrase,
      (SELECT count(*) FROM verification_events)::int AS verifications,
      (SELECT count(*) FROM review_events WHERE action='approve')::int AS approvals,
      (SELECT max(finished_at) FROM ingestion_runs WHERE status='succeeded') AS last_ingestion`)).rows[0];
  const roles = (await db.query<{ role: string; n: number }>(`SELECT r AS role, count(*)::int AS n FROM reviewers, unnest(roles) r WHERE active GROUP BY r ORDER BY r`)).rows;
  return {
    issues: { blocking_open: q.blocking_open, advisory_open: q.advisory_open, closed: q.closed },
    rights: { decided: q.rights_decided, pending: q.rights_pending },
    reviewers: { active: q.reviewers_active, with_passphrase: q.with_passphrase, by_role: Object.fromEntries(roles.map((r) => [r.role, r.n])) },
    verifications: q.verifications, approvals: q.approvals, last_ingestion: iso(q.last_ingestion),
  };
}

async function loadConcepts(db: Db, evidence: FullModel['evidence']): Promise<NonNullable<FullModel['concepts']>> {
  const cs = await db.query(`SELECT * FROM concepts ORDER BY sort_order, concept_id`);
  if (!cs.rowCount) return [];
  const crit = await db.query(`SELECT * FROM concept_criteria ORDER BY sort_order, criterion_id`);
  const byId = new Map(evidence.map((e) => [e.evidence_id, e]));
  const source = (id: string): CriterionView['source'] => {
    const e = byId.get(id);
    const ids = e?.identifiers ?? [];
    return {
      evidence_id: id, title: e?.title_original ?? id, document_type: e?.document_type ?? 'other', identifiers: ids,
      url: ids.find((i) => i.type === 'url')?.value ?? ids.find((i) => i.url)?.url ?? null,
    };
  };
  return cs.rows.map((c) => ({
    concept_id: c.concept_id, name_ja: c.name_ja, name_en: c.name_en, taxonomy: c.taxonomy, topic_id: c.topic_id, aliases: c.aliases, sort_order: c.sort_order,
    criteria: crit.rows.filter((k) => k.concept_id === c.concept_id).map((k) => ({
      criterion_key: k.criterion_key, edition: k.edition, role: k.role, component: k.component, population: k.population, age: k.age, sex: k.sex,
      method: k.method, normalization: k.normalization, threshold_kind: k.threshold_kind, comparator: k.comparator,
      value: k.value == null ? null : Number(k.value), unit: k.unit, note: k.note, locator_section: (k.locator as { section?: string } | null)?.section ?? null,
      data_status: k.data_status, human_verified: k.verified_by != null && k.verified_at != null, check_scope: k.check_scope, source: source(k.evidence_id),
    })),
  }));
}

export const SNAPSHOT_DIR = new URL('../data/snapshots/', import.meta.url).pathname;

/** スナップショットを書き出し、前回と内容が同じかを返す（同じなら再デプロイ不要）。 */
export async function writeSnapshot(db: Db, channel: Channel, dir = SNAPSHOT_DIR): Promise<{ changed: boolean; snapshot: Snapshot; path: string }> {
  const model = await loadModel(db);
  const snap = selectForChannel(model, channel);
  const out = join(dir, channel);
  await mkdir(out, { recursive: true });
  const path = join(out, 'snapshot.json');
  let prevHash: string | null = null;
  try {
    prevHash = (JSON.parse(await readFile(path, 'utf8')) as Snapshot).meta.content_hash;
  } catch {
    /* 初回 */
  }
  const last = await db.query<{ content_hash: string }>(`SELECT content_hash FROM snapshots WHERE channel=$1 ORDER BY snapshot_id DESC LIMIT 1`, [channel]);
  const changed = (last.rows[0]?.content_hash ?? prevHash) !== snap.meta.content_hash;
  await writeFile(path, JSON.stringify(snap, null, 1));
  await db.query(`INSERT INTO snapshots (channel, content_hash, item_counts, changed) VALUES ($1,$2,$3,$4)`, [channel, snap.meta.content_hash, snap.meta.counts, changed]);
  return { changed, snapshot: snap, path };
}
