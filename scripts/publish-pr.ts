/**
 * 承認済みデータから公開用 PR まで（本人の PC で実行）。
 *   npm run publish:pr
 * 前提の確認 → snapshot:publish -- --source db → build（漏えい検査）→ publish/<日時> ブランチにコミット・push → PR。
 * main へは push しない。CI 合格後のマージは本人の継続許可の範囲で担当エージェントも行える。
 */
import '../pipeline/load-env.ts';
import { isMainModule } from '../pipeline/is-main.ts';
import { spawnRunner } from '../pipeline/review/publish-run.ts';
import { publishToPr } from '../pipeline/review/publish-pr.ts';

if (isMainModule(import.meta.url)) {
  const run = spawnRunner(process.cwd());
  const gh = await run('gh', ['auth', 'status']);
  const r = await publishToPr(run, { ghAvailable: gh.code === 0 });
  for (const s of r.run?.steps ?? []) console.log(`${s.ok ? '✓' : '✗'} ${s.name}（${Math.round(s.ms / 1000)}秒）${s.ok ? '' : `\n${s.tail}`}`);
  console.log(r.message);
  process.exit(r.ok ? 0 : 1);
}
