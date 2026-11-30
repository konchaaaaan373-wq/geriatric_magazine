/**
 * 照合（verify）と通知の裁定（integrity）の CLI。引数の解釈と出力の整形だけを行い、
 * 規則は verify.ts / integrity.ts と DB のトリガ・制約が持つ。cli.ts から呼ぶ（テストからも直接呼べる）。
 */
import { parseArgs, type ParseArgsOptionsConfig } from 'node:util';
import type { Db } from './db.ts';
import { formatProgress, formatSheet, verificationProgress, verificationSheet, VerificationError } from './verify.ts';
import {
  confirmIntegrity, dismissIntegrity, formatIntegrity, IntegrityError, listIntegrity, recordIntegrityCandidate, reopenIntegrity, resolveIntegrity,
  type IntegrityKind,
} from './integrity.ts';

export class UsageError extends Error {}

/** 利用者に見せるエラー（使い方・規則違反）。スタックトレースを出さずに表示してよい */
export function isUserError(e: unknown): e is Error {
  return e instanceof UsageError || e instanceof VerificationError || e instanceof IntegrityError;
}

export const VERIFY_USAGE = `照合の確認（読み取り専用。照合・訂正・取り消し・結果の追加は監修作業台 npm run review:serve で行う）
  verify metrics                        監修作業の実測（所要時間の中央値・残りの照合・見積り）
  verify progress                                   研究ごとの照合の進み具合
  verify list <evidence_id>                         照合用の一覧（項目・結果・現在の値・根拠位置・状態）`;

export const INTEGRITY_USAGE = `訂正・撤回・懸念表明の通知（裁定しても自動では再公開しない）
  integrity list [--all]                            未裁定の通知（--all で裁定済みも）と影響する資産
  integrity show <integrity_id>
  integrity record <evidence_id> <kind> <detected_via> [詳細]
  integrity confirm <integrity_id> <reviewer_id>    通知は本物で、この研究に当たる
  integrity dismiss <integrity_id> <reviewer_id> <理由>   この研究には当たらない（誤検知など）
  integrity resolve <integrity_id> <reviewer_id> <理由> [--keep-verifications]   内容を確認し、照合・要約へ反映した
  integrity reopen <integrity_id> <reviewer_id> <理由>    裁定をやり直す（依存資産は再び保留）`;

function parse<const O extends ParseArgsOptionsConfig>(args: string[], options: O) {
  try {
    return parseArgs({ args, options, allowPositionals: true, strict: true });
  } catch (e) {
    throw new UsageError((e as Error).message);
  }
}

function need(v: string | undefined, what: string, usage: string): string {
  if (!v) throw new UsageError(`${what} が必要\n${usage}`);
  return v;
}

function integer(s: string | undefined, what: string, usage: string): number {
  const n = Number(need(s, what, usage));
  if (!Number.isInteger(n)) throw new UsageError(`${what} は整数：${s}`);
  return n;
}

export async function runVerifyCommand(db: Db, sub: string | undefined, args: string[]): Promise<string> {
  const U = VERIFY_USAGE;
  switch (sub) {
    case 'progress':
      return formatProgress(await verificationProgress(db));
    case 'list': {
      const { positionals } = parse(args, {});
      return formatSheet(await verificationSheet(db, need(positionals[0], 'evidence_id', U)));
    }
    case 'metrics': {
      const { reviewMetrics, formatMetrics } = await import('./review/metrics.ts');
      return formatMetrics(await reviewMetrics(db));
    }
    default:
      throw new UsageError(U);
  }
}

const KINDS: IntegrityKind[] = ['correction', 'retraction', 'expression_of_concern', 'guideline_replaced', 'source_version_change'];

function afterAdjudication(impacted: string[]): string {
  return impacted.length
    ? `影響する資産（保留・要再確認のまま。自動では再公開しない）：${impacted.join(', ')}\n再公開するには、内容を確かめて review submit → approve → publish`
    : '影響する資産はない';
}

export async function runIntegrityCommand(db: Db, sub: string | undefined, args: string[]): Promise<string> {
  const U = INTEGRITY_USAGE;
  switch (sub) {
    case 'list': {
      const { values } = parse(args, { all: { type: 'boolean' } });
      return formatIntegrity(await listIntegrity(db, { all: values.all === true }));
    }
    case 'show': {
      const { positionals } = parse(args, {});
      const id = integer(positionals[0], 'integrity_id', U);
      const items = await listIntegrity(db, { integrityId: id });
      if (!items.length) throw new IntegrityError(`通知 #${id} がない`);
      return formatIntegrity(items);
    }
    case 'record': {
      const { positionals } = parse(args, {});
      const [evidenceId, kind, via, ...detail] = positionals;
      if (!KINDS.includes(kind as IntegrityKind)) throw new UsageError(`kind は ${KINDS.join(' / ')}`);
      const id = await recordIntegrityCandidate(db, need(evidenceId, 'evidence_id', U), kind as IntegrityKind, need(via, 'detected_via', U),
        detail.length ? detail.join(' ') : undefined);
      return `通知 #${id} を候補として記録`;
    }
    case 'confirm': {
      const { positionals } = parse(args, {});
      const impacted = await confirmIntegrity(db, integer(positionals[0], 'integrity_id', U), need(positionals[1], 'reviewer_id', U));
      return `確認を記録（未解決のまま）。${afterAdjudication(impacted)}`;
    }
    case 'dismiss': {
      const { positionals } = parse(args, {});
      const impacted = await dismissIntegrity(db, integer(positionals[0], 'integrity_id', U), need(positionals[1], 'reviewer_id', U),
        need(positionals.slice(2).join(' '), '理由', U));
      return `却下を記録。${afterAdjudication(impacted)}`;
    }
    case 'resolve': {
      const { values, positionals } = parse(args, { 'keep-verifications': { type: 'boolean' } });
      const r = await resolveIntegrity(db, integer(positionals[0], 'integrity_id', U), need(positionals[1], 'reviewer_id', U),
        need(positionals.slice(2).join(' '), '理由', U), { keepVerifications: values['keep-verifications'] === true });
      return `解決を記録${r.keptVerifications ? `（通知より前の照合 ${r.keptVerifications} 件を有効のまま残した）` : ''}。${afterAdjudication(r.impacted)}`;
    }
    case 'reopen': {
      const { positionals } = parse(args, {});
      const impacted = await reopenIntegrity(db, integer(positionals[0], 'integrity_id', U), need(positionals[1], 'reviewer_id', U),
        need(positionals.slice(2).join(' '), '理由', U));
      return `候補に戻した（訂正・撤回・懸念表明なら依存資産は再び保留される）。影響しうる資産：${impacted.join(', ') || 'なし'}`;
    }
    default:
      throw new UsageError(U);
  }
}
