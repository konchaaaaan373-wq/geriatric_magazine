/**
 * 月号（ADR-0017）のサイト側。号の定義は data/issues（リポジトリで管理）、収録先の題名・日付はスナップショットから引く。
 * public では公開済みの号だけにページを作り、準備中の号は一覧に状態だけを出す（収録の件数・題名は出さない）。
 * 試作版（preview）では、仕組みの確認のため準備中の号のページも作る（配信しない）。
 */
import { resolve } from 'node:path';
import { isPreview, snapshot } from './data';
import { isPublished, loadIssues, resolveIssue, type Issue } from '../../pipeline/issues';

/** 表示試験（模式の号）だけ別のフォルダを読める。公開ビルドでは常に data/issues */
const dir = isPreview && process.env['ISSUES_DIR'] ? process.env['ISSUES_DIR'] : 'data/issues';
if (!isPreview && process.env['ISSUES_DIR']) throw new Error('ISSUES_DIR is for local preview builds only');

let cache: Issue[] | null = null;
export const allIssues = (): Issue[] => (cache ??= loadIssues(resolve(process.cwd(), dir)));
/** ページを作る号（public：公開済みだけ。preview：すべて） */
export const issuesWithPages = (): Issue[] => allIssues().filter((i) => isPreview || isPublished(i));
export const publishedIssues = (): Issue[] => allIssues().filter(isPublished);
export const resolvedIssue = (i: Issue) => resolveIssue(snapshot(), i);
