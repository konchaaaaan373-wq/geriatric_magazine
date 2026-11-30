/**
 * 運用コマンド。
 *   migrate | seed | snapshot <public|preview> | daily | backup <file> | restore <file>
 *   import-work [dir]                     … work-clinical/1 の臨床データ下書き、記事下書き、自己検証の指摘を取り込む（未照合・AI下書き）
 *   validate-work [dir]                   … 取り込まずに検証だけ行う
 *   import-reference <file>               … 基本概念の受け渡し（work-reference/1、非公開ファイル）を AI の版として取り込む（ADR-0012）
 *   import-perspective <file>             … 論説の下書き（perspective-draft/1、非公開ファイル）を編集部署名の AI の版として取り込む（ADR-0013）
 *   review sign-perspective <asset_id> <reviewer_id> <署名の文言>  … 実在の執筆者本人が現行版に署名する（ADR-0013）
 *   review add-reviewer <id> <表示名>      … 実在の人だけを登録する
 *   review submit <asset_id>
 *   review approve|request-changes <asset_id> <reviewer_id> [メモ]
 *   review publish <asset_id> <reviewer_id>
 *   review emergency-unpublish <asset_id> <reviewer_id> <理由>
 *   verify progress|list …   … 照合の進み具合と一覧（読み取り専用。照合は作業台で）
 *   integrity list|show|record|confirm|dismiss|resolve|reopen …  … 訂正・撤回通知の裁定（使い方：npm run integrity）
 */
import { config } from './config.ts';
import { createPool } from './db.ts';
import { migrate } from './migrate.ts';
import { seedAll } from './seed.ts';
import { writeSnapshot } from './snapshot.ts';
import { runDaily } from './daily.ts';
import { backup, restore, tableCounts } from './backup.ts';
import { emergencyUnpublish, publish, recordReview, submitForReview } from './editorial.ts';
import { importWorkReview } from './import/work-review.ts';
import { importReferenceFile } from './import/reference.ts';
import { importPerspectiveFile, signPerspective } from './import/perspective.ts';
import { importWorkClinical, loadWorkImport, validateWorkImport } from './import/work-clinical.ts';
import { isUserError, runIntegrityCommand, runVerifyCommand } from './cli-review.ts';

const [cmd, sub, ...rest] = process.argv.slice(2);
const db = createPool(config.databaseUrl);

try {
  switch (cmd) {
    case 'migrate':
      console.log('applied:', await migrate(db));
      break;
    case 'seed':
      await seedAll(db, { log: console.log });
      break;
    case 'snapshot': {
      const ch = sub === 'preview' ? 'preview' : 'public';
      const r = await writeSnapshot(db, ch);
      console.log(JSON.stringify({ channel: ch, changed: r.changed, counts: r.snapshot.meta.counts, path: r.path }));
      break;
    }
    case 'daily': {
      const r = await runDaily(db);
      console.log(JSON.stringify(r, null, 1));
      if (process.env['GITHUB_OUTPUT']) {
        const { appendFile } = await import('node:fs/promises');
        await appendFile(process.env['GITHUB_OUTPUT'], `deploy_needed=${r.deploy_needed}\n`);
      }
      break;
    }
    case 'import-work': {
      const dir = sub ? (sub.endsWith('/') ? sub : sub + '/') : undefined;
      const r = await importWorkClinical(db, dir ? await loadWorkImport(dir) : undefined, 'cli');
      const review = await importWorkReview(db, dir, 'cli');
      console.log(JSON.stringify({ ...r, review }, null, 1));
      break;
    }
    case 'import-reference': {
      if (!sub) throw new Error('import-reference <非公開の reference.json>');
      console.log(JSON.stringify(await importReferenceFile(db, sub, 'cli'), null, 1));
      break;
    }
    case 'import-perspective': {
      if (!sub) throw new Error('import-perspective <非公開の perspective.json>');
      console.log(JSON.stringify(await importPerspectiveFile(db, sub, 'cli'), null, 1));
      break;
    }
    case 'validate-work': {
      const f = await loadWorkImport(sub ? (sub.endsWith('/') ? sub : sub + '/') : undefined);
      const errors = validateWorkImport(f);
      console.log(JSON.stringify({ records: f.clinical.length, metadata: f.metadata.length, valid: errors.length === 0, errors }, null, 1));
      if (errors.length) process.exitCode = 1;
      break;
    }
    case 'backup':
      console.log(await backup(config.databaseUrl, sub ?? `backups/gm-${Date.now()}.dump`));
      console.log(JSON.stringify(await tableCounts(config.databaseUrl)));
      break;
    case 'restore':
      if (!sub) throw new Error('restore <file>');
      await restore(config.databaseUrl, sub);
      console.log(JSON.stringify(await tableCounts(config.databaseUrl)));
      break;
    case 'review': {
      const [a, b, c] = rest;
      if (sub === 'add-reviewer') {
        if (!a || !b) throw new Error('review add-reviewer <id> <表示名>');
        await db.query(`INSERT INTO reviewers (reviewer_id, display_name) VALUES ($1,$2)`, [a, b]);
      } else if (sub === 'submit') await submitForReview(db, a!, 'cli');
      else if (sub === 'approve') await recordReview(db, { assetId: a!, reviewerId: b!, action: 'approve', note: c, checklist: { source_checked: true } });
      else if (sub === 'request-changes') await recordReview(db, { assetId: a!, reviewerId: b!, action: 'request_changes', note: c });
      else if (sub === 'publish') await publish(db, a!, b!);
      else if (sub === 'emergency-unpublish') await emergencyUnpublish(db, a!, b!, c ?? 'emergency');
      else if (sub === 'sign-perspective') {
        if (!a || !b || !c) throw new Error('review sign-perspective <asset_id> <reviewer_id> <署名の文言（例：本人が執筆し、この版を自分の意見として公開することに同意する）>');
        await signPerspective(db, a, b, c);
      } else throw new Error(`unknown review subcommand ${sub}`);
      console.log('ok');
      break;
    }
    case 'verify':
      console.log(await runVerifyCommand(db, sub, rest));
      break;
    case 'integrity':
      console.log(await runIntegrityCommand(db, sub, rest));
      break;
    default:
      console.error('usage: see header of pipeline/cli.ts');
      process.exitCode = 2;
  }
} catch (e) {
  // 使い方・規則の違反は理由だけを示す。それ以外（DBの制約違反など）はそのまま投げる
  if (!isUserError(e)) throw e;
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await db.end();
}
