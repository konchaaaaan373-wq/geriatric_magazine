/**
 * 運用コマンド。
 *   migrate | seed | snapshot <public|preview> | daily [--dry-run] | backup <file> | restore <file>
 *   import-work [dir|--specimen] [--check] [--keep-stale|--remove-stale] … work-clinical/1 の臨床データ下書き、記事下書き、自己検証の指摘を
 *                                           取り込む（未照合・AI下書き）。--check は読み取り専用の確認。取込元から消えた未照合の結果があれば、
 *                                           残す（--keep-stale）か消す（--remove-stale）かを指定するまで取り込まない。
 *                                           既定は Git 管理外の private-work-import/。--specimen は模式データ（試験・CI 用。試験・開発用の名前の DB 以外は拒否）
 *   validate-work [dir|--specimen]        … 取り込まずに検証だけ行う
 *   import-reference <file>               … 基本概念の受け渡し（work-reference/1、非公開ファイル）を AI の版として取り込む（ADR-0012）
 *   import-reference <file> --check       … 取り込む前の確認（読み取り専用）：原典の変更・保留される概念・失効する照合・現在の版との差分
 *   import-perspective <file>             … 論説の下書き（perspective-draft/1、非公開ファイル）を編集部署名の AI の版として取り込む（ADR-0013）
 *   review sign-perspective <asset_id> <reviewer_id> <署名の文言>  … 実在の執筆者本人が現行版に署名する（ADR-0013）
 *   review add-reviewer <id> <表示名> [役割,…] … 実在の人だけを登録する（役割は ADR-0014。既定は役割なし）
 *   review grant|revoke <id> <役割> […]       … 役割を付ける・外す（verifier medical_reviewer rights_reviewer publisher adjudicator）
 *   review set-passphrase <id>                … 本人確認のパスフレーズを設定する（入力は表示しない。GM_REVIEWER_PASSPHRASE でも可）
 *   review list-reviewers
 *   review submit <asset_id>
 *   review approve|request-changes <asset_id> <reviewer_id> [メモ]   … 本人確認のうえ記録する（以下同じ）
 *   review publish <asset_id> <reviewer_id>
 *   review permit-source <source_id> <data_kind> <reviewer_id> <理由> acquire=… store=… ai_process=… publish=…  … 情報源の利用条件を記録する（本人確認・利用条件の役割）
 *   review cards-sync [--dry-run]              … 書誌から書誌カードを作る・書誌が変わったカードを新しい版にする（ADR-0015。承認は作業台の /cards）
 *   review cards-list                          … 確認待ち・承認済み未公開のカード
 *   review publish-approved <reviewer_id> [asset_kind]  … 承認済みで未公開の資産をまとめて公開する（本人確認のうえ。DB が承認と通知を確かめる）
 *   review emergency-unpublish <asset_id> <reviewer_id> <理由>
 *   verify progress|list|metrics …   … 照合の進み具合・一覧・所要時間の実測（読み取り専用。照合は作業台で）
 *   integrity list|show|record|confirm|dismiss|resolve|reopen …  … 訂正・撤回通知の裁定（使い方：npm run integrity）
 */
import { existsSync, mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { config } from './config.ts';
import { createPool } from './db.ts';
import { migrate } from './migrate.ts';
import { EDITORIAL_DRAFTS_FILE, seedAll } from './seed.ts';
import { writeSnapshot } from './snapshot.ts';
import { runDaily } from './daily.ts';
import { addByPmid } from './collect-add.ts';
import { getTopic } from './collect/queries.ts';
import { prepareDrafts } from './drafts-prepare.ts';
import { articleCandidates, formatCandidates } from './article-candidates.ts';
import { cardQueue, publishApproved, syncEvidenceCards } from './evidence-card.ts';
import { parsePermissionArgs, recordSourcePermission } from './permissions.ts';
import { backup, restore, tableCounts } from './backup.ts';
import { emergencyUnpublish, publish, recordReview, submitForReview } from './editorial.ts';
import { importWorkReview } from './import/work-review.ts';
import { checkWorkImport, parseWorkArgs, staleDecisionNeeded } from './import/work-check.ts';
import { checkReferenceFile, importReferenceFile, parseReferenceArgs } from './import/reference.ts';
import { importPerspectiveFile, signPerspective } from './import/perspective.ts';
import { importWorkClinical, isSpecimenTarget, loadWorkImport, PRIVATE_WORK_DIR, SPECIMEN_WORK_DIR, validateWorkImport } from './import/work-clinical.ts';

/** import-work / validate-work の対象フォルダ。既定は Git 管理外の private-work-import/（ADR-0016） */
function workDir(arg: string | undefined): string {
  if (arg === '--specimen') return SPECIMEN_WORK_DIR;
  const dir = arg ? (arg.endsWith('/') ? arg : arg + '/') : PRIVATE_WORK_DIR;
  if (!existsSync(dir + 'clinical-evidence.json')) {
    throw new UsageError(`clinical-evidence.json がありません：${dir}\n実研究の下書きは Git 管理外の private-work-import/ に置くか、フォルダを指定してください（docs/operations/local-canonical-db.md）。試験用の模式データは --specimen。`);
  }
  return dir;
}
import { isUserError, runIntegrityCommand, runVerifyCommand, UsageError } from './cli-review.ts';
import { addReviewer, AuthError, authenticate, grantRoles, readPassphrase, revokeRoles, setPassphrase } from './auth.ts';

const [cmd, sub, ...rest] = process.argv.slice(2);
const db = createPool(config.databaseUrl);

/** レビュアーとして記録する操作の前に本人確認をする（DB の役割の強制とは別に、誰が操作したかを確かめる） */
async function signIn(reviewerId: string | undefined): Promise<string> {
  if (!reviewerId) throw new AuthError('レビュアーIDを指定してください。');
  await authenticate(db, reviewerId, await readPassphrase(`${reviewerId} のパスフレーズ: `), 'cli');
  return reviewerId;
}

try {
  switch (cmd) {
    case 'migrate':
      console.log('applied:', await migrate(db));
      break;
    case 'seed':
      // AI 下書き（訳題・テーマ解説・記事）は非公開の private-work-import/editorial-drafts.json があるときだけ（ADR-0016）
      await seedAll(db, { log: console.log, ...(existsSync(EDITORIAL_DRAFTS_FILE) ? { drafts: EDITORIAL_DRAFTS_FILE } : {}) });
      break;
    case 'snapshot': {
      const ch = sub === 'preview' ? 'preview' : 'public';
      const r = await writeSnapshot(db, ch);
      console.log(JSON.stringify({ channel: ch, changed: r.changed, counts: r.snapshot.meta.counts, path: r.path }));
      break;
    }
    case 'daily': {
      const r = await runDaily(db, new Date(), { dryRun: sub === '--dry-run' || rest.includes('--dry-run') });
      console.log(JSON.stringify(r, null, 1));
      if (r.failed) process.exitCode = 1; // 取得の失敗・公開ゲートの不合格は終了コードで示す
      if (process.env['GITHUB_OUTPUT']) {
        const { appendFile } = await import('node:fs/promises');
        await appendFile(process.env['GITHUB_OUTPUT'], `deploy_needed=${r.deploy_needed}\n`);
      }
      break;
    }
    case 'add-pmid': {
      // npm run add:pmid -- --topic frailty [--topic cga] --live <PMID …>
      const args = [sub, ...rest].filter((x): x is string => !!x);
      const topics: string[] = [];
      const pmids: string[] = [];
      for (let i = 0; i < args.length; i++) {
        if (args[i] === '--topic') topics.push(args[++i] ?? '');
        else if (args[i] !== '--live') pmids.push(args[i]!);
      }
      const r = await addByPmid(db, pmids, { topics, live: args.includes('--live'), actor: 'cli' });
      console.log(JSON.stringify({ ingestion: r.ingestion, cards_created: r.cards.created.length }, null, 1));
      if (r.ingestion.status !== 'succeeded') process.exitCode = 1;
      break;
    }
    case 'find-pmid': {
      // npm run find:pmid -- --topic frailty [--topic cga] [--days 90] [--limit 20] --live（一覧だけ。取り込みは add:pmid）
      const args = [sub, ...rest].filter((x): x is string => !!x);
      const val = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
      const topics = args.flatMap((a, i) => (args[i - 1] === '--topic' ? [getTopic(a)] : []));
      const { findCandidates, formatFindResult } = await import('./collect/find-candidates.ts');
      const { MetadataHttp } = await import('./collect/http.ts');
      const http = new MetadataHttp({ live: args.includes('--live'), allowedSources: ['pubmed'] });
      console.log(formatFindResult(await findCandidates(db, http, { topics, days: val('--days') ? Number(val('--days')) : undefined, limit: val('--limit') ? Number(val('--limit')) : undefined })));
      break;
    }
    case 'article-prepare': {
      // npm run article:prepare -- <出力フォルダ> --topic frailty [--audience clinician|public] [--limit 3] [GME-… …]
      const args = [sub, ...rest].filter((x): x is string => !!x);
      const out = args[0];
      if (!out || out.startsWith('--')) throw new Error('出力フォルダを指定してください（リポジトリの外か private-reference/ の下）');
      const val = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
      const flags = new Set(['--topic', '--audience', '--limit']);
      const evidenceIds = args.slice(1).filter((a, i, xs) => !a.startsWith('--') && !flags.has(xs[i - 1] ?? ''));
      const { prepareArticleInput, writeArticleInput } = await import('./article-prepare.ts');
      const audience = val('--audience');
      if (audience !== undefined && audience !== 'clinician' && audience !== 'public') throw new Error('--audience は clinician か public です');
      const input = await prepareArticleInput(db, { topic: val('--topic') ?? '', ...(audience ? { audience } : {}), evidenceIds, ...(val('--limit') ? { limit: Number(val('--limit')) } : {}) });
      const w = await writeArticleInput(input, out);
      console.log(JSON.stringify({ dir: w.dir, files: w.files, evidence: input.evidence.map((e) => ({ evidence_id: e.evidence_id, pmid: e.pmid, outcomes: e.outcomes.length })) }, null, 1));
      break;
    }
    case 'import-articles': {
      if (!sub) throw new Error('取り込むフォルダを指定してください');
      const { importArticleFolder } = await import('./import/articles.ts');
      console.log(JSON.stringify(await importArticleFolder(db, sub, 'cli'), null, 1));
      break;
    }
    case 'candidates': {
      const i = [sub, ...rest].indexOf('--limit');
      console.log(formatCandidates(await articleCandidates(db, i >= 0 ? Number([sub, ...rest][i + 1]) || 10 : 10)));
      break;
    }
    case 'drafts-check': {
      // npm run drafts:check -- <フォルダ>：取込の形式の検査と、数値が抄録に実在するかの自己検査をまとめて行う（取り込む前に）
      if (!sub) throw new Error('drafts:check <下書きのフォルダ（clinical-evidence.json・curated-metadata.json・abstracts.json）>');
      const dir = sub.endsWith('/') ? sub : `${sub}/`;
      const files = await loadWorkImport(dir);
      const formErrors = validateWorkImport(files);
      const { checkProvenance } = await import('../scripts/check-draft-provenance.ts');
      const abstracts = JSON.parse(await readFile(`${dir}abstracts.json`, 'utf8'));
      const issues = checkProvenance(files.clinical, abstracts);
      for (const e of formErrors) console.log(`[form] ${e}`);
      for (const i of issues) console.log(`[${i.rule}] ${i.evidence_id}: ${i.detail}`);
      console.log(`${files.clinical.length} 件の下書き・効果量 ${files.clinical.reduce((n, e) => n + e.metrics.length, 0)} 件：形式の問題 ${formErrors.length} 件、数値の出どころの指摘 ${issues.length} 件`);
      if (formErrors.length || issues.length) process.exitCode = 1;
      break;
    }
    case 'drafts-prepare': {
      // npm run drafts:prepare -- <出力フォルダ> [--live] [PMID …]
      if (!sub) throw new Error('drafts:prepare <出力フォルダ（リポジトリの外か private-reference/）> [--live] [PMID …]');
      const r = await prepareDrafts(db, sub, { live: rest.includes('--live'), pmids: rest.filter((x) => x !== '--live') });
      console.log(JSON.stringify(r, null, 1));
      break;
    }
    case 'import-work': {
      const a = parseWorkArgs([sub, ...rest]);
      const dir = workDir(a.specimen ? '--specimen' : a.dir);
      if (a.check) {
        // 取込前の読み取り専用の確認。DB に何も書かない
        const r = await checkWorkImport(db, await loadWorkImport(dir), dir);
        console.log(JSON.stringify(r, null, 1));
        if (!r.valid) process.exitCode = 1;
        break;
      }
      if (dir === SPECIMEN_WORK_DIR && !(await isSpecimenTarget(db))) {
        throw new UsageError('模式データ（--specimen）は試験・開発・試作用の DB（名前に test・dev・ci・preview を含むもの）にだけ取り込めます。正本DBには入れません（ADR-0016）。');
      }
      const files = await loadWorkImport(dir);
      const stop = staleDecisionNeeded(await checkWorkImport(db, files, dir), a.stale);
      if (stop) throw new UsageError(stop);
      const r = await importWorkClinical(db, files, 'cli', { removeStale: a.stale !== 'keep' });
      // 下書きだけの受け渡し（記事の受け渡し article-manifest.json がないフォルダ）では、記事・自己検証の取込を飛ばす
      const review = existsSync(dir + 'article-manifest.json') ? await importWorkReview(db, dir, 'cli') : 'skipped (no article-manifest.json in the folder)';
      console.log(JSON.stringify({ ...r, review }, null, 1));
      break;
    }
    case 'import-reference': {
      const a = parseReferenceArgs([sub, ...rest]);
      if (a.check) {
        const r = await checkReferenceFile(db, a.file);
        console.log(JSON.stringify(r, null, 1));
        if (r.errors.length) process.exitCode = 1;
        break;
      }
      console.log(JSON.stringify(await importReferenceFile(db, a.file, 'cli'), null, 1));
      break;
    }
    case 'import-perspective': {
      if (!sub) throw new Error('import-perspective <非公開の perspective.json>');
      console.log(JSON.stringify(await importPerspectiveFile(db, sub, 'cli'), null, 1));
      break;
    }
    case 'validate-work': {
      const f = await loadWorkImport(workDir(sub));
      const errors = validateWorkImport(f);
      console.log(JSON.stringify({ records: f.clinical.length, metadata: f.metadata.length, valid: errors.length === 0, errors }, null, 1));
      if (errors.length) process.exitCode = 1;
      break;
    }
    case 'backup': {
      // 既定の置き場 backups/ は Git 管理外（.gitignore・verify-repo-boundary）
      const file = sub ?? `backups/gm-${new Date().toISOString().replace(/[:.]/g, '-')}.dump`;
      mkdirSync(dirname(file), { recursive: true });
      console.log(await backup(config.databaseUrl, file));
      console.log(JSON.stringify(await tableCounts(config.databaseUrl)));
      break;
    }
    case 'restore':
      if (!sub) throw new Error('restore <file>');
      await restore(config.databaseUrl, sub);
      console.log(JSON.stringify(await tableCounts(config.databaseUrl)));
      break;
    case 'review': {
      const [a, b, c] = rest;
      if (sub === 'add-reviewer') {
        if (!a || !b) throw new Error('review add-reviewer <id> <表示名> [役割,…]');
        console.log('roles:', await addReviewer(db, a, b, (c ?? '').split(',').map((x) => x.trim()).filter(Boolean)));
      } else if (sub === 'grant' || sub === 'revoke') {
        if (!a || rest.length < 2) throw new Error(`review ${sub} <id> <役割> […]`);
        console.log('roles:', await (sub === 'grant' ? grantRoles : revokeRoles)(db, a, rest.slice(1)));
      } else if (sub === 'set-passphrase') {
        if (!a) throw new Error('review set-passphrase <id>');
        const p1 = await readPassphrase('新しいパスフレーズ（12文字以上）: ');
        const p2 = process.env['GM_REVIEWER_PASSPHRASE'] ? p1 : await readPassphrase('もう一度: ');
        if (p1 !== p2) throw new AuthError('2回の入力が一致しません。');
        await setPassphrase(db, a, p1);
      } else if (sub === 'list-reviewers') {
        const r = await db.query(`SELECT u.reviewer_id, u.display_name, u.roles, u.active, (c.reviewer_id IS NOT NULL) AS has_passphrase
                                    FROM reviewers u LEFT JOIN reviewer_credentials c ON c.reviewer_id=u.reviewer_id ORDER BY u.reviewer_id`);
        console.table(r.rows);
      } else if (sub === 'submit') await submitForReview(db, a!, 'cli');
      else if (sub === 'approve') await recordReview(db, { assetId: a!, reviewerId: await signIn(b), action: 'approve', note: c, checklist: { source_checked: true } });
      else if (sub === 'request-changes') await recordReview(db, { assetId: a!, reviewerId: await signIn(b), action: 'request_changes', note: c });
      else if (sub === 'publish') await publish(db, a!, await signIn(b));
      else if (sub === 'permit-source') {
        // review permit-source <source_id> <data_kind> <reviewer_id> <理由> key=value …
        const [src, kind, who, note, ...kv] = rest;
        if (!src || !kind || !who || !note) throw new Error('review permit-source <source_id> <data_kind> <reviewer_id> <理由> acquire=… store=… ai_process=… publish=… [evidence_url=https://…]');
        const { values, evidenceUrl } = parsePermissionArgs(kv);
        console.log(JSON.stringify(await recordSourcePermission(db, { sourceId: src, dataKind: kind, reviewerId: await signIn(who), values, evidenceUrl, note }), null, 1));
      } else if (sub === 'cards-sync') {
        const r = await syncEvidenceCards(db, 'cli', { dryRun: rest.includes('--dry-run') });
        console.log(JSON.stringify({ created: r.created.length, updated: r.updated.length, unchanged: r.unchanged, skipped: r.skipped }, null, 1));
      } else if (sub === 'cards-list') {
        console.table((await cardQueue(db)).map((x) => ({ asset_id: x.asset_id, status: x.editorial_status, version: x.version_no, title: x.card.title_original.slice(0, 60), changed: x.live_differs })));
      } else if (sub === 'publish-approved') {
        if (!a) throw new Error('review publish-approved <reviewer_id> [asset_kind]');
        const r = await publishApproved(db, await signIn(a), b ? { kinds: [b] } : {});
        console.log(JSON.stringify(r, null, 1));
        if (r.failed.length) process.exitCode = 1;
      }
      else if (sub === 'emergency-unpublish') await emergencyUnpublish(db, a!, await signIn(b), c ?? 'emergency');
      else if (sub === 'sign-perspective') {
        if (!a || !b || !c) throw new Error('review sign-perspective <asset_id> <reviewer_id> <署名の文言（例：本人が執筆し、この版を自分の意見として公開することに同意する）>');
        await signPerspective(db, a, await signIn(b), c); // 執筆者本人の本人確認（ADR-0014）
      } else throw new Error(`unknown review subcommand ${sub}`);
      console.log('ok');
      break;
    }
    case 'verify':
      console.log(await runVerifyCommand(db, sub, rest));
      break;
    case 'integrity':
      // 確認・裁定は本人確認のうえ（reviewer_id は2番目の引数）
      if (sub && ['confirm', 'dismiss', 'resolve', 'reopen'].includes(sub)) await signIn(rest.filter((x) => !x.startsWith('--'))[1]);
      console.log(await runIntegrityCommand(db, sub, rest));
      break;
    default:
      console.error('usage: see header of pipeline/cli.ts');
      process.exitCode = 2;
  }
} catch (e) {
  // 使い方・規則の違反は理由だけを示す。それ以外（DBの制約違反など）はそのまま投げる
  if (!isUserError(e) && !(e instanceof AuthError)) throw e;
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await db.end();
}
