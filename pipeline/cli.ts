/**
 * 運用コマンド。
 *   migrate | seed | snapshot <public|preview> | daily | backup <file> | restore <file>
 *   review add-reviewer <id> <表示名>      … 実在の人だけを登録する
 *   review submit <asset_id>
 *   review approve|request-changes <asset_id> <reviewer_id> [メモ]
 *   review publish <asset_id> <reviewer_id>
 *   review emergency-unpublish <asset_id> <reviewer_id> <理由>
 *   integrity record <evidence_id> <kind> <detected_via> [詳細]
 *   integrity confirm <integrity_id> <reviewer_id>
 */
import { config } from './config.ts';
import { createPool } from './db.ts';
import { migrate } from './migrate.ts';
import { seedAll } from './seed.ts';
import { writeSnapshot } from './snapshot.ts';
import { runDaily } from './daily.ts';
import { backup, restore, tableCounts } from './backup.ts';
import { emergencyUnpublish, publish, recordReview, submitForReview } from './editorial.ts';
import { confirmIntegrity, recordIntegrityCandidate, type IntegrityKind } from './integrity.ts';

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
      else throw new Error(`unknown review subcommand ${sub}`);
      console.log('ok');
      break;
    }
    case 'integrity': {
      const [a, b, c, d] = rest;
      if (sub === 'record') console.log(await recordIntegrityCandidate(db, a!, b as IntegrityKind, c!, d));
      else if (sub === 'confirm') console.log('affected:', await confirmIntegrity(db, Number(a), b!));
      else throw new Error(`unknown integrity subcommand ${sub}`);
      break;
    }
    default:
      console.error('usage: see header of pipeline/cli.ts');
      process.exitCode = 2;
  }
} finally {
  await db.end();
}
