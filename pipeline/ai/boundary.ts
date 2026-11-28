/**
 * AI 境界。モデルやベンダーの固有仕様をここに閉じ込める。
 * - 既定は NullProvider（呼出しをしない）。有料APIの呼出は本人承認と予算設定の後に実装・有効化する。
 * - 送信前に情報源の ai_process 権限を確認し、許可のないデータ種別は送らない。
 * - 出力は常に「AI下書き」として保存し、reviewer/approved_by にはなれない（DB制約）。
 */
export type AiPurpose = 'translate_title' | 'structure_extract' | 'draft_summary' | 'draft_article' | 'triage' | 'qa';

export interface AiRequest {
  purpose: AiPurpose;
  /** 送信するデータ種別（権限照合に使う） */
  dataKinds: ('identifier' | 'metadata' | 'abstract' | 'fulltext')[];
  sourceIds: string[];
  input: string;
}

export interface AiResult {
  text: string;
  provider: string;
  model: string;
  costEstimateUsd: number;
}

export interface AiProvider {
  readonly name: string;
  complete(req: AiRequest): Promise<AiResult>;
}

export class AiDisabledError extends Error {}
export class AiBudgetError extends Error {}
export class AiPermissionError extends Error {}

export class NullProvider implements AiProvider {
  readonly name = 'null';
  async complete(): Promise<AiResult> {
    throw new AiDisabledError('AI calls are disabled (PIPELINE_AI_ENABLED=false or no approved provider)');
  }
}

export interface PermissionLookup {
  aiAllowed(sourceId: string, dataKind: string): Promise<boolean>;
}

/** 予算上限と権限確認を挟むラッパー。上限に達したら停止し、代替の有料APIへ自動で切り替えない。 */
export class GuardedAi {
  private spent = 0;
  constructor(
    private readonly provider: AiProvider,
    private readonly permissions: PermissionLookup,
    private readonly budgetUsd: number,
  ) {}

  async complete(req: AiRequest): Promise<AiResult> {
    for (const s of req.sourceIds) for (const k of req.dataKinds) {
      if (!(await this.permissions.aiAllowed(s, k))) throw new AiPermissionError(`AI processing of ${k} from ${s} is not permitted`);
    }
    if (this.spent >= this.budgetUsd) throw new AiBudgetError(`AI budget exhausted (${this.budgetUsd} USD)`);
    const r = await this.provider.complete(req);
    this.spent += r.costEstimateUsd;
    return r;
  }

  get spentUsd() {
    return this.spent;
  }
}
