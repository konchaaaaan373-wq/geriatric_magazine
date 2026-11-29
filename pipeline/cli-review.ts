/**
 * 照合（verify）と通知の裁定（integrity）の CLI。引数の解釈と出力の整形だけを行い、
 * 規則は verify.ts / integrity.ts と DB のトリガ・制約が持つ。cli.ts から呼ぶ（テストからも直接呼べる）。
 */
import { parseArgs, type ParseArgsOptionsConfig } from 'node:util';
import type { Db } from './db.ts';
import {
  addOutcome, formatProgress, formatSheet, revokeVerification, verificationProgress, verificationSheet, verifyField, verifyOutcome,
  VerificationError, type OutcomeValues,
} from './verify.ts';
import {
  confirmIntegrity, dismissIntegrity, formatIntegrity, IntegrityError, listIntegrity, recordIntegrityCandidate, reopenIntegrity, resolveIntegrity,
  type IntegrityKind,
} from './integrity.ts';

export class UsageError extends Error {}

/** 利用者に見せるエラー（使い方・規則違反）。スタックトレースを出さずに表示してよい */
export function isUserError(e: unknown): e is Error {
  return e instanceof UsageError || e instanceof VerificationError || e instanceof IntegrityError;
}

export const VERIFY_USAGE = `照合（人が原文と見比べて記録する。AI は照合者になれない）
  verify progress                                   研究ごとの照合の進み具合
  verify list <evidence_id>                         照合用の一覧（項目・結果・現在の値・根拠位置・状態）
  verify field <evidence_id> <field_key> <reviewer_id> --status <結果> [--locator <JSON>]
         [--value <JSON> | --text <文字列>] [--design <コード>] [--kind fact|interpretation] [--note <メモ>]
  verify outcome <outcome_id> <reviewer_id> --status <結果> [--locator <JSON>]
         [--value <数>] [--ci-low <数>] [--ci-high <数>] [--ci-level <0〜1>] [--ci-sided two_sided|lower_one_sided|upper_one_sided]
         [--measure <指標>] [--unit <単位>] [--name <名前>] [--comparison <比較>] [--population <集団>] [--timepoint <時点>] [--note <メモ>]
  verify add-outcome <evidence_id> <reviewer_id> --name <名前> --measure <指標> --value <数> --locator <JSON> [区間などは outcome と同じ]
  verify revoke field <evidence_id> <field_key> <reviewer_id> <理由>
  verify revoke outcome <outcome_id> <reviewer_id> <理由>
  <結果> は reported（原文に記載）/ not_reported（記載なし）/ not_applicable（該当なし）/ not_accessible（原文を確認できない）
  値を省略すると、現在の値を原文と照合したものとして記録する。値を変えると「人が入力」になる。`;

export const INTEGRITY_USAGE = `訂正・撤回・懸念表明の通知（裁定しても自動では再公開しない）
  integrity list [--all]                            未裁定の通知（--all で裁定済みも）と影響する資産
  integrity show <integrity_id>
  integrity record <evidence_id> <kind> <detected_via> [詳細]
  integrity confirm <integrity_id> <reviewer_id>    通知は本物で、この研究に当たる
  integrity dismiss <integrity_id> <reviewer_id> <理由>   この研究には当たらない（誤検知など）
  integrity resolve <integrity_id> <reviewer_id> <理由> [--keep-verifications]   内容を確認し、照合・要約へ反映した
  integrity reopen <integrity_id> <reviewer_id> <理由>    裁定をやり直す（依存資産は再び保留）`;

const OUTCOME_OPTIONS = {
  status: { type: 'string' },
  locator: { type: 'string' },
  value: { type: 'string' },
  'ci-low': { type: 'string' },
  'ci-high': { type: 'string' },
  'ci-level': { type: 'string' },
  'ci-sided': { type: 'string' },
  measure: { type: 'string' },
  unit: { type: 'string' },
  name: { type: 'string' },
  comparison: { type: 'string' },
  population: { type: 'string' },
  timepoint: { type: 'string' },
  note: { type: 'string' },
} as const;

const FIELD_OPTIONS = {
  status: { type: 'string' },
  locator: { type: 'string' },
  value: { type: 'string' },
  text: { type: 'string' },
  design: { type: 'string' },
  kind: { type: 'string' },
  note: { type: 'string' },
} as const;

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

function json(s: string | undefined, what: string): unknown {
  if (s === undefined) return undefined;
  try {
    return JSON.parse(s);
  } catch {
    throw new UsageError(`${what} は JSON で指定する（文字列は '"…"' のように引用符で囲むか --text を使う）：${s}`);
  }
}

function locatorOf(s: string | undefined): Record<string, unknown> | undefined {
  const l = json(s, '--locator');
  if (l === undefined) return undefined;
  if (l === null || typeof l !== 'object' || Array.isArray(l)) throw new UsageError('--locator は JSON オブジェクト（例 {"section":"Results","table":2}）');
  return l as Record<string, unknown>;
}

function number(s: string | undefined, what: string): number | undefined {
  if (s === undefined) return undefined;
  const n = Number(s);
  if (s.trim() === '' || !Number.isFinite(n)) throw new UsageError(`${what} は数値で指定する：${s}`);
  return n;
}

function integer(s: string | undefined, what: string, usage: string): number {
  const n = Number(need(s, what, usage));
  if (!Number.isInteger(n)) throw new UsageError(`${what} は整数：${s}`);
  return n;
}

/** 空文字は「記載なし」として null にする（比較・単位などの文字列項目） */
const text = (s: string | undefined) => (s === undefined ? undefined : s.trim() === '' ? null : s);

function outcomeValues(v: Record<string, string | boolean | undefined>): OutcomeValues {
  const s = (k: string) => v[k] as string | undefined;
  const out: OutcomeValues = {};
  const set = <K extends keyof OutcomeValues>(k: K, x: OutcomeValues[K] | undefined) => { if (x !== undefined) out[k] = x; };
  set('name', s('name'));
  set('comparison', text(s('comparison')));
  set('population', text(s('population')));
  set('timepoint', text(s('timepoint')));
  set('measure', s('measure'));
  set('unit', text(s('unit')));
  set('value', number(s('value'), '--value'));
  set('ciLow', number(s('ci-low'), '--ci-low'));
  set('ciHigh', number(s('ci-high'), '--ci-high'));
  set('ciLevel', number(s('ci-level'), '--ci-level'));
  set('ciSided', s('ci-sided'));
  return out;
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
    case 'field': {
      const { values, positionals } = parse(args, FIELD_OPTIONS);
      const [evidenceId, fieldKey, reviewerId] = positionals;
      if (values.value !== undefined && values.text !== undefined) throw new UsageError('--value と --text は同時に指定しない');
      if (values.kind !== undefined && values.kind !== 'fact' && values.kind !== 'interpretation') throw new UsageError('--kind は fact か interpretation');
      const value = values.text !== undefined ? values.text : json(values.value, '--value');
      const r = await verifyField(db, {
        evidenceId: need(evidenceId, 'evidence_id', U), fieldKey: need(fieldKey, 'field_key', U), reviewerId: need(reviewerId, 'reviewer_id', U),
        status: need(values.status, '--status', U),
        ...(value !== undefined ? { value } : {}),
        ...(values.design !== undefined ? { design: values.design } : {}),
        ...(values.kind !== undefined ? { statementKind: values.kind as 'fact' | 'interpretation' } : {}),
        ...(values.locator !== undefined ? { locator: locatorOf(values.locator)! } : {}),
        ...(values.note !== undefined ? { note: values.note } : {}),
      });
      return `照合を記録：${r.target} → ${r.status}${r.corrected ? '（値を訂正、人が入力）' : ''}`;
    }
    case 'outcome': {
      const { values, positionals } = parse(args, OUTCOME_OPTIONS);
      const r = await verifyOutcome(db, {
        outcomeId: integer(positionals[0], 'outcome_id', U), reviewerId: need(positionals[1], 'reviewer_id', U),
        status: need(values.status, '--status', U),
        ...outcomeValues(values),
        ...(values.locator !== undefined ? { locator: locatorOf(values.locator)! } : {}),
        ...(values.note !== undefined ? { note: values.note } : {}),
      });
      return `照合を記録：${r.target} → ${r.status}${r.corrected ? `（訂正：${r.changed.join(', ')}）` : ''}`;
    }
    case 'add-outcome': {
      const { values, positionals } = parse(args, OUTCOME_OPTIONS);
      if (values.status !== undefined) throw new UsageError('add-outcome は未照合で入る。照合は追加後に verify outcome で行う');
      const id = await addOutcome(db, {
        evidenceId: need(positionals[0], 'evidence_id', U), enteredBy: need(positionals[1], 'reviewer_id', U),
        locator: locatorOf(need(values.locator, '--locator', U))!,
        ...outcomeValues(values),
        ...(values.note !== undefined ? { note: values.note } : {}),
      });
      return `結果 #${id} を追加（未照合）。照合：verify outcome ${id} <reviewer_id> --status reported`;
    }
    case 'revoke': {
      const { positionals } = parse(args, {});
      const [kind, ...p] = positionals;
      if (kind === 'field') {
        const label = await revokeVerification(db, { kind: 'field', evidenceId: need(p[0], 'evidence_id', U), fieldKey: need(p[1], 'field_key', U) },
          need(p[2], 'reviewer_id', U), need(p.slice(3).join(' '), '理由', U));
        return `照合を取り消した：${label}（未照合に戻した）`;
      }
      if (kind === 'outcome') {
        const label = await revokeVerification(db, { kind: 'outcome', outcomeId: integer(p[0], 'outcome_id', U) },
          need(p[1], 'reviewer_id', U), need(p.slice(2).join(' '), '理由', U));
        return `照合を取り消した：${label}（未照合に戻した）`;
      }
      throw new UsageError(`verify revoke field|outcome …\n${U}`);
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
