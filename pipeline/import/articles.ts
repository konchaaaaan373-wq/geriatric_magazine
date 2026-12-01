/**
 * 記事だけの受け渡しの取込（npm run import:articles -- <フォルダ>）。article:prepare が作ったフォルダに、AI が下書きの Markdown を置いたもの。
 * 研究の要約の受け渡し（clinical-evidence.json など）がないフォルダを、import:work の代わりに読む。
 * 取り込んだ記事は AI の版で、人の新しい版があれば上書きしない（importWorkArticles と同じ規則）。自己検証の記録（quality-review.json）があれば一緒に取り込む。
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from '../db.ts';
import { importWorkArticles, importWorkQualityReview } from './work-review.ts';

export async function importArticleFolder(db: Db, dir: string, actor = 'cli'): Promise<{ articles: number; articleVersions: number; issues: number | 'skipped' }> {
  if (!existsSync(join(dir, 'article-manifest.json'))) throw new Error(`article-manifest.json がありません：${dir}`);
  const a = await importWorkArticles(db, dir, actor);
  const q = existsSync(join(dir, 'quality-review.json')) ? (await importWorkQualityReview(db, dir, actor)).issues : 'skipped' as const;
  return { ...a, issues: q };
}
