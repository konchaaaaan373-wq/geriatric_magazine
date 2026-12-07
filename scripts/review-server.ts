/**
 * 監修作業台（手元専用のサーバ）。公開サイトとは別物で、配信しない（ADR-0010）。
 *
 *   npm run review:serve -- --reviewer <reviewer_id> [--port 4330]
 *
 * - 127.0.0.1 にだけ待ち受ける。Host ヘッダが 127.0.0.1 / localhost 以外の要求は拒否する（DNS リバインディング対策）。
 * - 監修者は起動時に指定し、パスフレーズで本人確認する（ADR-0014）。reviewers に登録済みで有効な人だけ（AI は DB で登録できない）。
 *   操作に必要な役割（照合・医学監修・利用条件・公開・裁定）は DB のトリガが強制し、画面は役割のない操作を出さない。
 * - 変更の操作は POST だけ。起動ごとの CSRF トークンと Origin を確かめる。
 * - 正本DB（DATABASE_URL）に直接書く。承認・公開の最終的な強制は DB トリガが行う。
 */
import { parseSetQuery, renderReviewSet, reviewSet } from '../pipeline/review/review-set.ts';
import { spawnRunner, tailOf, type Runner } from '../pipeline/review/publish-run.ts';
import { publishToPr, type PublishPrResult } from '../pipeline/review/publish-pr.ts';
import { renderPublish } from '../pipeline/review/render-publish.ts';
import { renderMetrics } from '../pipeline/review/render-metrics.ts';
import { recordTiming, reviewMetrics } from '../pipeline/review/metrics.ts';
import { isMainModule } from '../pipeline/is-main.ts';
import '../pipeline/load-env.ts';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { parseArgs } from 'node:util';
import { createPool, type Db } from '../pipeline/db.ts';
import { authenticate, isRole, readPassphrase } from '../pipeline/auth.ts';
import {
  addOutcome, approveAsset, correctOutcome, markOutcomeNotReported, raiseIssue, requestChanges, resolveIssue, reviseParagraph, submitAsset, editArticle, type ArticleEdit,
  syncAutoIssues, unverifyOutcome, verifyField, verifyMany, verifyOutcome, ReviewConflict, type VerifyItem, CHECKLIST, type OutcomePatch,
} from '../pipeline/review/actions.ts';
import { assetDetail, evidenceDetail, reviewQueue, versionDiff } from '../pipeline/review/model.ts';
import { queueOrder, renderAsset, renderDiff, renderError, renderEvidence, renderIntegrity, renderQueue, type PageContext } from '../pipeline/review/render.ts';
import { confirmIntegrity, dismissIntegrity, IntegrityError, listIntegrity, reopenIntegrity, resolveIntegrity } from '../pipeline/integrity.ts';
import type { ReferenceCriterion } from '../pipeline/reference/types.ts';
import { renderConcept } from '../pipeline/review/render-concept.ts';
import { renderCards } from '../pipeline/review/render-cards.ts';
import { approveCards, cardQueue, publishApproved, syncEvidenceCards } from '../pipeline/evidence-card.ts';
import { CARD_CHECKLIST } from '../pipeline/evidence-card-content.ts';
import {
  approveConcept, checkConceptItem, conceptDetail, conceptQueue, decideSourceRights, emergencyUnpublishConcept, publishConcept, requestConceptChanges, verifyConceptItems, reviseConceptText, reviseCriterion, setCriteriaCoverage, submitConcept,
  ConceptConflict, CONCEPT_CHECKLIST, type CriterionPatch,
} from '../pipeline/concept/review.ts';

const MAX_BODY = 64 * 1024;

export interface ReviewServerOptions {
  db: Db; reviewerId: string; passphrase: string; port?: number; host?: string;
  /** 「公開版のデータを更新」で使うコマンドの実行（試験では差し替える） */
  publishRunner?: Runner;
}

function send(res: ServerResponse, status: number, html: string) {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    // no-referrer だとブラウザがフォーム送信の Origin を "null" にし、同一オリジンの送信まで拒否してしまう。外部へは送らない same-origin にする
    'referrer-policy': 'same-origin',
    'x-robots-tag': 'noindex, nofollow',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  });
  res.end(html);
}

function readBody(req: IncomingMessage): Promise<URLSearchParams> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('request too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(new URLSearchParams(Buffer.concat(chunks).toString('utf8'))));
    req.on('error', reject);
  });
}

const safeBack = (b: string | null) => (b && (/^\/(?:evidence|asset|concept)\/[A-Za-z0-9_.-]+$/.test(b) || b === '/integrity' || b === '/cards' || b === '/publish') ? b : '/');
const numOrNull = (v: string | null) => (v == null || v.trim() === '' ? null : Number(v));
const textOrNull = (v: string | null) => (v == null || v.trim() === '' ? null : v.trim());

export async function startReviewServer(opts: ReviewServerOptions): Promise<{ server: Server; url: string; csrf: string }> {
  const { db, reviewerId } = opts;
  const host = opts.host ?? '127.0.0.1';
  let lastPublishRun: PublishPrResult | null = null;
  let publishRunning = false;
  if (!['127.0.0.1', '::1', 'localhost'].includes(host)) throw new Error('the review server only listens on loopback');
  // 本人確認（パスフレーズ）。失敗はロックと監査記録の対象（pipeline/auth.ts）
  const who = await authenticate(db, reviewerId, opts.passphrase, 'workbench');
  const rev = { display_name: who.displayName, roles: who.roles };
  const csrf = randomBytes(24).toString('base64url');
  let allowedHosts: Set<string> = new Set();

  const server = createServer(async (req, res) => {
    const ctx: PageContext = { reviewerId, reviewerName: rev.display_name, roles: rev.roles, csrf, flash: null };
    try {
      if (!allowedHosts.has(req.headers.host ?? '')) return send(res, 421, renderError(ctx, 421, 'この作業台は 127.0.0.1 / localhost からだけ使えます。'));
      // 役割は要求ごとに読み直す（起動後に取り消された役割の操作を出さない。最終的な強制は DB）
      const cur = (await db.query<{ display_name: string; roles: string[]; active: boolean }>(`SELECT display_name, roles, active FROM reviewers WHERE reviewer_id=$1`, [reviewerId])).rows[0];
      if (!cur?.active) return send(res, 403, renderError({ ...ctx, roles: [] }, 403, 'このレビュアーは無効になりました。作業台を終了してください。'));
      ctx.reviewerName = cur.display_name;
      ctx.roles = cur.roles.filter(isRole);
      const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
      const msg = url.searchParams.get('ok');
      const err = url.searchParams.get('err');
      ctx.flash = err ? { kind: 'error', text: err } : msg ? { kind: 'ok', text: msg } : null;

      if (req.method === 'GET') {
        if (url.pathname === '/publish') {
          const live = (await db.query<{ asset_kind: string; n: string }>(`SELECT a.asset_kind, count(*) AS n FROM live_assets l JOIN editorial_assets a USING (asset_id) GROUP BY a.asset_kind ORDER BY a.asset_kind`)).rows.map((r) => ({ asset_kind: r.asset_kind, n: Number(r.n) }));
          const waiting = Number((await db.query(`SELECT count(*) AS n FROM editorial_assets WHERE editorial_status='approved'`)).rows[0].n);
          return send(res, 200, renderPublish(ctx, { live, waiting, last: lastPublishRun, running: publishRunning }));
        }
        if (url.pathname === '/') {
          const cardsWaiting = Number((await db.query(`SELECT count(*) AS n FROM editorial_assets WHERE asset_kind='evidence_card' AND editorial_status IN ('in_review','needs_recheck','approved')`)).rows[0].n);
          return send(res, 200, renderQueue(ctx, { ...(await reviewQueue(db)), concepts: await conceptQueue(db), cardsWaiting }));
        }
        if (url.pathname === '/cards') return send(res, 200, renderCards(ctx, await cardQueue(db)));
        if (url.pathname === '/set') return send(res, 200, renderReviewSet(ctx, await reviewSet(db, parseSetQuery(url))));
        if (url.pathname === '/metrics') return send(res, 200, renderMetrics(ctx, await reviewMetrics(db)));
        if (url.pathname === '/integrity') {
          const all = url.searchParams.get('all') === '1';
          return send(res, 200, renderIntegrity(ctx, await listIntegrity(db, { all }), all));
        }
        let m = url.pathname.match(/^\/evidence\/(GME-\d{6})$/);
        if (m) {
          const d = await evidenceDetail(db, m[1]!);
          if (!d) return send(res, 404, renderError(ctx, 404, '研究が見つかりません。'));
          // 一覧と同じ順番で、次の研究へ（ひとりで続けて処理するため）
          const order = queueOrder((await reviewQueue(db)).evidence).map((e) => e.evidence_id);
          const i = order.indexOf(m[1]!);
          return send(res, 200, renderEvidence(ctx, d, { next: i >= 0 ? order[i + 1] ?? null : order[0] ?? null }));
        }
        m = url.pathname.match(/^\/concept\/([A-Za-z0-9_.-]+)$/);
        if (m) {
          const d = await conceptDetail(db, m[1]!);
          return d ? send(res, 200, renderConcept(ctx, d)) : send(res, 404, renderError(ctx, 404, '基本概念が見つかりません。'));
        }
        m = url.pathname.match(/^\/asset\/([A-Za-z0-9_.-]+)\/diff$/);
        if (m) {
          const n = (k: string) => { const v = Number(url.searchParams.get(k)); return Number.isInteger(v) && v > 0 ? v : undefined; };
          const d = await versionDiff(db, m[1]!, n('from'), n('to'));
          return d ? send(res, 200, renderDiff(ctx, d)) : send(res, 404, renderError(ctx, 404, '記事が見つかりません。'));
        }
        m = url.pathname.match(/^\/asset\/([A-Za-z0-9_.-]+)$/);
        if (m) {
          const d = await assetDetail(db, m[1]!);
          return d ? send(res, 200, renderAsset(ctx, d)) : send(res, 404, renderError(ctx, 404, '記事が見つかりません。'));
        }
        return send(res, 404, renderError(ctx, 404, 'ページが見つかりません。'));
      }

      if (req.method === 'POST' && url.pathname === '/action') {
        const origin = req.headers.origin;
        if (origin && !allowedHosts.has(origin.replace(/^https?:\/\//, ''))) return send(res, 403, renderError(ctx, 403, '別のサイトからの送信は受け付けません。'));
        const f = await readBody(req);
        const token = Buffer.from(f.get('csrf') ?? '');
        const expected = Buffer.from(csrf);
        if (token.length !== expected.length || !timingSafeEqual(token, expected)) return send(res, 403, renderError(ctx, 403, 'フォームの有効期限が切れています。ページを開き直してください。'));
        const back = safeBack(f.get('back'));
        // 照合の所要時間（画面を描いてから記録まで）を、この要求で作られた照合記録に付ける（O02）
        const lastBefore = Number((await db.query(`SELECT COALESCE(max(verification_id),0) AS n FROM verification_events`)).rows[0].n);
        const opened = Number(f.get('opened'));
        const elapsed = Number.isFinite(opened) && opened > 0 ? Date.now() - opened : null;
        const recordElapsed = async () => {
          if (elapsed == null || elapsed < 0 || elapsed > 6 * 3600 * 1000) return;
          await db.query(`UPDATE verification_events SET elapsed_ms=$1 WHERE verification_id > $2 AND reviewer_id=$3 AND elapsed_ms IS NULL`, [elapsed, lastBefore, reviewerId]);
        };
        // anchor：記録の後に開く位置（例：次の未照合の項目）。ID に使える文字だけを通す
        // done：まとめた操作で実際に済んだ項目の数（所要時間を1件あたりに割るため。省略時は選んだ数）
        const go = async (q: 'ok' | 'err', text: string, anchor?: string, done?: number) => {
          if (q === 'ok') {
            await recordElapsed().catch(() => undefined);
            await recordTiming(db, { reviewerId, op: f.get('op') ?? '', form: f, done }).catch(() => undefined);
          }
          const hash = anchor && /^[A-Za-z0-9_.:-]{1,120}$/.test(anchor) ? `#${anchor}` : '';
          res.writeHead(303, { location: `${back}?${q}=${encodeURIComponent(text)}${hash}`, 'cache-control': 'no-store' }); res.end();
        };
        try {
          const op = f.get('op');
          const outcomeId = Number(f.get('outcome_id'));
          const expectedHash = f.get('expected') ?? undefined;
          switch (op) {
            case 'verify_many': {
              const evidenceId = f.get('evidence_id') ?? '';
              const items = f.getAll('item').flatMap((v): VerifyItem[] => {
                const [kind, key, hash] = v.split(':');
                if (kind === 'field' && key && hash) return [{ kind: 'field', evidenceId, fieldKey: key, expectedHash: hash }];
                if (kind === 'outcome' && key && hash) return [{ kind: 'outcome', outcomeId: Number(key), expectedHash: hash }];
                return [];
              });
              if (!items.length) return go('err', '照合する項目・数値を選んでください。');
              const r = await verifyMany(db, reviewerId, items, { locator: textOrNull(f.get('locator')), sourceUrl: textOrNull(f.get('source_url')) });
              const failed = r.failed.map((x) => `${x.item}：${x.error}`).join('／');
              return go(r.failed.length && !r.ok ? 'err' : 'ok', `照合済み ${r.ok} 件${r.failed.length ? `、できなかったもの ${r.failed.length} 件（${failed}）` : ''}。`, undefined, r.ok);
            }
            case 'verify_outcome':
              await verifyOutcome(db, { reviewerId, outcomeId, expectedHash, sourceUrl: textOrNull(f.get('source_url')), locator: textOrNull(f.get('locator')) });
              return go('ok', '照合済みにしました。');
            case 'correct_outcome': {
              const patch: OutcomePatch = {
                value: numOrNull(f.get('value')), ci_low: numOrNull(f.get('ci_low')), ci_high: numOrNull(f.get('ci_high')),
                ci_level: numOrNull(f.get('ci_level')) ?? 0.95, ci_sided: (f.get('ci_sided') ?? 'two_sided'),
                ci_lower_unbounded: f.get('ci_lower_unbounded') === '1', ci_upper_unbounded: f.get('ci_upper_unbounded') === '1',
                unit: textOrNull(f.get('unit')), population: textOrNull(f.get('population')), comparison: textOrNull(f.get('comparison')), timepoint: textOrNull(f.get('timepoint')),
              };
              await correctOutcome(db, { reviewerId, outcomeId, expectedHash, patch, sourceUrl: f.get('source_url') ?? '', locator: f.get('locator') ?? '', note: textOrNull(f.get('note')) });
              return go('ok', '修正して照合済みにしました。');
            }
            case 'add_outcome': {
              const value = numOrNull(f.get('value'));
              if (value == null) throw new Error('値を入力してください。');
              await addOutcome(db, {
                reviewerId, evidenceId: f.get('evidence_id') ?? '', sourceUrl: f.get('source_url') ?? '', locator: f.get('locator') ?? '',
                patch: { name: f.get('name') ?? '', value, measure: textOrNull(f.get('measure')), ci_low: numOrNull(f.get('ci_low')), ci_high: numOrNull(f.get('ci_high')),
                  ci_level: numOrNull(f.get('ci_level')) ?? 0.95, unit: textOrNull(f.get('unit')), population: textOrNull(f.get('population')),
                  comparison: textOrNull(f.get('comparison')), timepoint: textOrNull(f.get('timepoint')) },
              });
              return go('ok', '結果を追加し、照合済みにしました。');
            }
            case 'not_reported_outcome':
              await markOutcomeNotReported(db, { reviewerId, outcomeId, expectedHash, note: f.get('note') ?? '', sourceUrl: textOrNull(f.get('source_url')) });
              return go('ok', '報告なしとして記録しました。');
            case 'unverify_outcome':
              await unverifyOutcome(db, { reviewerId, outcomeId, expectedHash, note: f.get('note') ?? '' });
              return go('ok', '照合を取り消しました。');
            case 'verify_field':
            case 'correct_field': {
              let value: unknown;
              if (op === 'correct_field') {
                const raw = f.get('value') ?? '';
                if (f.get('json') === '1') {
                  try { value = JSON.parse(raw); } catch { throw new Error('値は JSON として読めませんでした。'); }
                } else value = raw.trim();
              }
              await verifyField(db, { reviewerId, evidenceId: f.get('evidence_id') ?? '', fieldKey: f.get('field_key') ?? '', expectedHash, value, sourceUrl: textOrNull(f.get('source_url')), locator: textOrNull(f.get('locator')) });
              return go('ok', op === 'verify_field' ? '項目を照合済みにしました。' : '項目を修正して照合済みにしました。');
            }
            case 'integrity_confirm': {
              const impacted = await confirmIntegrity(db, Number(f.get('integrity_id')), reviewerId);
              return go('ok', `通知を確認しました。影響する資産（保留のまま）：${impacted.join('、') || 'なし'}`);
            }
            case 'integrity_dismiss':
              await dismissIntegrity(db, Number(f.get('integrity_id')), reviewerId, f.get('reason') ?? '');
              return go('ok', '却下として記録しました。影響する資産は自動では再公開されません。');
            case 'integrity_resolve': {
              const r = await resolveIntegrity(db, Number(f.get('integrity_id')), reviewerId, f.get('reason') ?? '', { keepVerifications: f.get('keep') === '1' });
              return go('ok', `解決として記録しました（残した照合 ${r.keptVerifications} 件）。影響する資産は提出・承認・公開し直してください。`);
            }
            case 'integrity_reopen':
              await reopenIntegrity(db, Number(f.get('integrity_id')), reviewerId, f.get('reason') ?? '');
              return go('ok', '候補に戻しました。影響する資産は再び保留になります。');
            case 'raise_issue':
              await raiseIssue(db, {
                reviewerId, evidenceId: textOrNull(f.get('evidence_id')), assetId: textOrNull(f.get('asset_id')),
                severity: f.get('severity') === 'advisory' ? 'advisory' : 'blocking', summary: f.get('summary') ?? '', detail: textOrNull(f.get('detail')),
                sourceUrl: textOrNull(f.get('source_url')), locator: textOrNull(f.get('locator')),
              });
              return go('ok', '未確認事項を起票しました。');
            case 'resolve_issue':
              await resolveIssue(db, { reviewerId, issueId: Number(f.get('issue_id')), status: f.get('status') === 'wont_fix' ? 'wont_fix' : 'resolved', resolution: f.get('resolution') ?? '' });
              return go('ok', '未確認事項を閉じました。');
            case 'revise_paragraph': {
              const v = await reviseParagraph(db, {
                reviewerId, assetId: f.get('asset_id') ?? '', expectedVersionNo: Number(f.get('version_no')),
                sectionIndex: Number(f.get('s')), blockIndex: Number(f.get('b')), paragraphIndex: Number(f.get('p')), text: f.get('text') ?? '', note: textOrNull(f.get('note')),
              });
              return go('ok', v ? `第${v.versionNo}版として保存しました。承認は失効し、下書きに戻りました。` : '変更はありませんでした。');
            }
            case 'article_edit': {
              const kind = f.get('kind') ?? '';
              const n = (k: string) => Number(f.get(k));
              const dir = f.get('dir') === 'up' ? 'up' : 'down';
              const edit: ArticleEdit | null =
                kind === 'insert_paragraph' ? { kind, s: n('s'), b: n('b'), after: n('after'), text: f.get('text') ?? '' }
                : kind === 'delete_paragraph' ? { kind, s: n('s'), b: n('b'), p: n('p') }
                : kind === 'move_paragraph' ? { kind, s: n('s'), b: n('b'), p: n('p'), dir }
                : kind === 'edit_heading' ? { kind, s: n('s'), heading: f.get('heading') ?? '' }
                : kind === 'insert_section' ? { kind, after: n('after'), heading: f.get('heading') ?? '', text: f.get('text') ?? '' }
                : kind === 'delete_section' ? { kind, s: n('s') }
                : kind === 'move_section' ? { kind, s: n('s'), dir }
                : kind === 'edit_title' ? { kind, title: f.get('title') ?? '', dek: textOrNull(f.get('dek')) }
                : null;
              if (!edit) throw new Error('編集の種類が不明です。');
              if ((kind === 'delete_paragraph' || kind === 'delete_section') && !textOrNull(f.get('note'))) throw new Error('削除の理由を入力してください。');
              const v = await editArticle(db, { reviewerId, assetId: f.get('asset_id') ?? '', expectedVersionNo: n('version_no'), edit, note: textOrNull(f.get('note')) });
              return go('ok', v ? `第${v.versionNo}版として保存しました。承認は失効し、下書きに戻りました。` : '変更はありませんでした。');
            }
            case 'submit': {
              const r = await submitAsset(db, { actorId: reviewerId, assetId: f.get('asset_id') ?? '' });
              return go('ok', `監修に提出しました。自動照合の未確認事項 ${r.open} 件（重大 ${r.blocking}）。`);
            }
            case 'approve': {
              const checklist = Object.fromEntries(CHECKLIST.map(([k]) => [k, f.get(k) === '1']));
              const assetId = f.get('asset_id') ?? '';
              // 未提出の版は、提出（自動照合の更新）を行ってから承認する（本人ひとりの運用で操作を1回減らす）
              const st = (await db.query<{ editorial_status: string }>(`SELECT editorial_status FROM editorial_assets WHERE asset_id=$1`, [assetId])).rows[0]?.editorial_status;
              if (st && ['draft', 'changes_requested', 'needs_recheck'].includes(st)) {
                const s = await submitAsset(db, { actorId: reviewerId, assetId });
                if (s.blocking) return go('err', `提出しました。自動照合で重大な未確認事項が ${s.blocking} 件見つかったため、承認していません。`);
              }
              await approveAsset(db, { reviewerId, assetId, expectedVersionNo: Number(f.get('version_no')), checklist, note: textOrNull(f.get('note')) });
              // 本人ひとりが承認と公開を担う運用のため、続けて公開できる（DB が承認・通知・役割を確かめる。失敗しても承認は残る）
              if (f.get('publish_now') !== '1') return go('ok', '承認しました。公開は別の操作です。');
              const p = await publishApproved(db, reviewerId, { assetIds: [assetId] });
              return go(p.ok.length ? 'ok' : 'err', p.ok.length ? '承認し、公開しました。サイトへの反映は公開用スナップショットの作成とコミットの後です。' : `承認しましたが、公開できませんでした（${p.failed[0]?.error ?? '不明'}）。`);
            }
            case 'request_changes':
              await requestChanges(db, { reviewerId, assetId: f.get('asset_id') ?? '', note: f.get('note') ?? '' });
              return go('ok', '差し戻しました。');
            case 'cards_sync': {
              const r = await syncEvidenceCards(db, reviewerId);
              return go('ok', `カードを作り直しました（新規 ${r.created.length}・更新 ${r.updated.length}・変更なし ${r.unchanged}・対象外 ${r.skipped.length}）。`);
            }
            case 'cards_approve': {
              const items = f.getAll('card').map((v) => { const [assetId, expectedVersionId] = v.split(':'); return { assetId: assetId ?? '', expectedVersionId: expectedVersionId ?? '' }; });
              if (!items.length) return go('err', 'カードを選んでください。');
              const checklist = Object.fromEntries(CARD_CHECKLIST.map(([k]) => [k, f.get(k) === '1']));
              const r = await approveCards(db, reviewerId, items, checklist);
              if (f.get('publish_now') === '1' && r.ok.length) {
                const p = await publishApproved(db, reviewerId, { kinds: ['evidence_card'], assetIds: r.ok });
                r.failed.push(...p.failed);
                const failedP = r.failed.map((x) => `${x.asset_id}：${x.error}`).join('／');
                return go(r.failed.length && !p.ok.length ? 'err' : 'ok', `承認 ${r.ok.length} 件・公開 ${p.ok.length} 件${r.failed.length ? `、できなかったもの ${r.failed.length} 件（${failedP}）` : ''}。サイトへの反映は公開用スナップショットの作成とコミットの後です。`, undefined, r.ok.length);
              }
              const failed = r.failed.map((x) => `${x.asset_id}：${x.error}`).join('／');
              return go(r.failed.length && !r.ok.length ? 'err' : 'ok', `承認 ${r.ok.length} 件${r.failed.length ? `、できなかったもの ${r.failed.length} 件（${failed}）` : ''}。公開は別の操作です。`, undefined, r.ok.length);
            }
            case 'cards_publish': {
              const assetIds = f.getAll('card').map((v) => v.split(':')[0] ?? '');
              if (!assetIds.length) return go('err', 'カードを選んでください。');
              const r = await publishApproved(db, reviewerId, { kinds: ['evidence_card'], assetIds });
              const failed = r.failed.map((x) => `${x.asset_id}：${x.error}`).join('／');
              return go(r.failed.length && !r.ok.length ? 'err' : 'ok', `公開 ${r.ok.length} 件${r.failed.length ? `、できなかったもの ${r.failed.length} 件（${failed}）` : ''}。サイトへの反映は公開用スナップショットの作成とコミットの後です。`, undefined, r.ok.length);
            }
            case 'sync_auto': {
              const r = await syncAutoIssues(db, f.get('asset_id') ?? '');
              return go('ok', `自動照合を更新しました（未解決 ${r.open} 件、重大 ${r.blocking} 件）。`);
            }
            case 'concept_check': {
              const action = f.get('action');
              if (action !== 'verify' && action !== 'mismatch' && action !== 'not_accessible' && action !== 'unverify') throw new Error('照合の種類が不明です。');
              await checkConceptItem(db, { reviewerId, assetId: f.get('asset_id') ?? '', expectedVersionNo: Number(f.get('version_no')), itemId: f.get('item_id') ?? '', action, locator: textOrNull(f.get('locator')), note: textOrNull(f.get('note')) });
              return go('ok', action === 'verify' ? '照合済みにしました。' : action === 'unverify' ? '照合を取り消しました。' : '記録し、重大な未確認事項を起票しました。');
            }
            case 'concept_check_batch': {
              const assetId = f.get('asset_id') ?? '';
              const only = f.get('only');
              const ids = only ? [only] : f.getAll('item');
              const r = await verifyConceptItems(db, { reviewerId, assetId, expectedVersionNo: Number(f.get('version_no')), items: ids.map((id) => ({ itemId: id, locator: f.get(`loc:${id}`) ?? '' })) });
              // 次の未照合の項目へ。なければ提出・承認へ
              const after = await conceptDetail(db, assetId);
              const next = after?.items.find((i) => !i.verified);
              return go('ok', `${r.verified} 件を照合済みにしました。${next ? `未照合はあと ${after!.items.filter((i) => !i.verified).length} 件です。` : 'すべての項目を照合しました。'}`, next ? `item-${next.id}` : 'approve', r.verified);
            }
            case 'concept_revise_text': {
              const v = await reviseConceptText(db, { reviewerId, assetId: f.get('asset_id') ?? '', expectedVersionNo: Number(f.get('version_no')), itemId: f.get('item_id') ?? '', text: f.get('text') ?? '', locator: textOrNull(f.get('locator')), note: textOrNull(f.get('note')) });
              return go('ok', v ? `第${v.versionNo}版として保存しました。承認は失効し、下書きに戻りました。` : '変更はありませんでした。');
            }
            case 'concept_revise_criterion': {
              const cmp = f.get('comparator');
              const patch: CriterionPatch = {
                edition: f.get('edition') ?? '', component: f.get('component') ?? '', population: f.get('population') ?? '', age: f.get('age') ?? '',
                method: f.get('method') ?? '', normalization: f.get('normalization') ?? '', locator: f.get('locator') ?? '', note: f.get('note') ?? '',
                role: (f.get('role') ?? 'definition') as ReferenceCriterion['role'], sex: (f.get('sex') ?? 'all') as ReferenceCriterion['sex'],
                comparator: cmp ? (cmp as NonNullable<ReferenceCriterion['comparator']>) : null, value: numOrNull(f.get('value')), unit: textOrNull(f.get('unit')),
              };
              const v = await reviseCriterion(db, { reviewerId, assetId: f.get('asset_id') ?? '', expectedVersionNo: Number(f.get('version_no')), itemId: f.get('item_id') ?? '', patch, note: textOrNull(f.get('reason')) });
              return go('ok', v ? `第${v.versionNo}版として保存しました。承認は失効し、下書きに戻りました。` : '変更はありませんでした。');
            }
            case 'concept_rights': {
              const d = f.get('decision');
              if (d !== 'approved_for_summary' && d !== 'rejected' && d !== 'pending') throw new Error('判断の種類が不明です。');
              await decideSourceRights(db, { reviewerId, sourceKey: f.get('source_key') ?? '', decision: d, note: f.get('note') ?? '', expectedDecision: f.get('expected_decision') ?? undefined });
              return go('ok', '原典の利用判断を記録しました。');
            }
            case 'concept_coverage': {
              const cov = f.get('coverage');
              if (cov !== 'complete' && cov !== 'partial') throw new Error('掲載の範囲の指定が不明です。');
              const v = await setCriteriaCoverage(db, { reviewerId, assetId: f.get('asset_id') ?? '', expectedVersionNo: Number(f.get('version_no')), coverage: cov, note: f.get('note') ?? '' });
              return go('ok', v ? `第${v.versionNo}版として保存しました（${cov === 'complete' ? 'すべての構成要素を掲載' : '網羅は未確認'}）。承認は失効し、下書きに戻りました。` : '変更はありませんでした。');
            }
            case 'concept_submit':
              await submitConcept(db, { actorId: reviewerId, assetId: f.get('asset_id') ?? '' });
              return go('ok', '監修に提出しました。');
            case 'concept_approve': {
              const checklist = Object.fromEntries(CONCEPT_CHECKLIST.map(([k]) => [k, f.get(k) === '1']));
              await approveConcept(db, { reviewerId, assetId: f.get('asset_id') ?? '', expectedVersionNo: Number(f.get('version_no')), checklist, note: textOrNull(f.get('note')) });
              return go('ok', '承認しました。「公開版のデータを更新」で、他の承認済みの内容とまとめて公開できます。');
            }
            case 'concept_publish': {
              if (f.get('confirm') !== '1') throw new Error('公開する版と公開先を確認し、チェックを入れてください。');
              const r = await publishConcept(db, { reviewerId, assetId: f.get('asset_id') ?? '', expectedVersionNo: Number(f.get('version_no')) });
              return go('ok', `第${r.versionNo}版の公開を記録しました。公開版のサイトに出すには、端末で npm run snapshot:publish -- --source db → npm run build を行い、スナップショットをコミットしてください。`);
            }
            case 'concept_unpublish':
              await emergencyUnpublishConcept(db, { reviewerId, assetId: f.get('asset_id') ?? '', reason: f.get('reason') ?? '' });
              return go('ok', '公開を止めました。公開版のサイトから外すには、端末で npm run snapshot:publish -- --source db → npm run build を行い、スナップショットをコミットしてください。');
            case 'publish_approved_snapshot':
            case 'publish_snapshot': {
              // 公開担当だけ。DB の役割は要求ごとに読み直している（ctx.roles）
              if (!ctx.roles?.includes('publisher')) throw new Error('公開担当の役割が必要です。');
              if (publishRunning) throw new Error('実行中です。終わるまでお待ちください。');
              publishRunning = true;
              try {
                const run = opts.publishRunner ?? spawnRunner(process.cwd());
                let batch: Awaited<ReturnType<typeof publishApproved>> | undefined;
                lastPublishRun = await publishToPr(run, {
                  ghAvailable: (await run('gh', ['auth', 'status'])).code === 0,
                  ...(f.get('op') === 'publish_approved_snapshot' ? { prepare: async () => {
                    // 既存の一括公開を再利用。未承認の版は選ばず、各版の承認・照合・利用判断を DB が再確認する。
                    batch = await publishApproved(db, reviewerId);
                  } } : {}),
                });
                if (batch) {
                  const failures = batch.failed.map((x) => `${x.asset_id}: ${tailOf(x.error, 1).slice(0, 200)}`).join('、');
                  lastPublishRun.message = `公開処理 ${batch.ok.length} 件・未処理 ${batch.failed.length} 件。${failures ? `未処理：${failures}。` : ''}${lastPublishRun.message}`;
                }
              } finally {
                publishRunning = false;
              }
              return go(lastPublishRun.ok ? 'ok' : 'err', lastPublishRun.message);
            }
            case 'concept_request_changes':
              await requestConceptChanges(db, { reviewerId, assetId: f.get('asset_id') ?? '', note: f.get('note') ?? '' });
              return go('ok', '差し戻しました。');
            default:
              return go('err', '不明な操作です。');
          }
        } catch (e) {
          const text = e instanceof ReviewConflict || e instanceof ConceptConflict || e instanceof IntegrityError ? e.message : (e as Error).message.replace(/^error:\s*/i, '');
          return go('err', text);
        }
      }
      return send(res, 405, renderError(ctx, 405, '使えない操作です。'));
    } catch (e) {
      console.error(e);
      return send(res, 500, renderError(ctx, 500, '処理中にエラーが起きました。端末の表示を確認してください。'));
    }
  });

  await new Promise<void>((resolve) => server.listen(opts.port ?? 4330, host, resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : opts.port ?? 4330;
  allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`]);
  return { server, url: `http://127.0.0.1:${port}/`, csrf };
}

const isMain = isMainModule(import.meta.url);
if (isMain) {
  const { values } = parseArgs({ options: { reviewer: { type: 'string' }, port: { type: 'string', default: '4330' } } });
  if (!values.reviewer) {
    console.error('usage: npm run review:serve -- --reviewer <reviewer_id> [--port 4330]');
    process.exit(2);
  }
  const url = process.env['DATABASE_URL'];
  if (!url) {
    console.error('DATABASE_URL is not set. See .env.example');
    process.exit(2);
  }
  const db = createPool(url);
  const passphrase = await readPassphrase(`${values.reviewer} のパスフレーズ: `);
  const { url: at } = await startReviewServer({ db, reviewerId: values.reviewer, passphrase, port: Number(values.port) });
  console.log(`監修作業台：${at}（Ctrl+C で終了。手元専用、公開しない）`);
  const stop = async () => { await db.end(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
