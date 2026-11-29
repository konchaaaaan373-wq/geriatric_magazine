/**
 * 組み込み PostgreSQL（PGlite、WASM 版の PostgreSQL）を pg.Pool と同じ形で使うための薄い変換。
 * 用途は「DB接続のないビルド環境（Netlify 等）で、リポジトリに入っている入力だけから試作用スナップショットを作る」ことに限る。
 * 正本DBの代わりにはしない（永続化しない・メモリ上だけ）。
 */
import { PGlite } from '@electric-sql/pglite';
import type { Db } from './db.ts';

interface Result { rows: Record<string, unknown>[]; rowCount: number }

function toResult(r: { rows: unknown[]; affectedRows?: number }): Result {
  const rows = r.rows as Record<string, unknown>[];
  // PGlite は SELECT の affectedRows を 0 で返す。pg と同じく、行を返す文は行数を件数にする
  return { rows, rowCount: rows.length > 0 ? rows.length : (r.affectedRows ?? 0) };
}

class EmbeddedClient {
  constructor(private readonly pg: PGlite) {}
  async query(text: string, params?: unknown[]): Promise<Result> {
    if (!params || params.length === 0) {
      // 移行ファイルなど複数文を含む SQL は exec で流す（最後の文の結果を返す）
      const all = await this.pg.exec(text);
      return toResult(all.at(-1) ?? { rows: [] });
    }
    return toResult(await this.pg.query(text, params.map(toParam)));
  }
  release(): void {
    /* 単一接続のため何もしない */
  }
}

/** pg と同じく、配列でない object は JSON として渡す（jsonb 列）。Date・配列・プリミティブはそのまま */
function toParam(v: unknown): unknown {
  if (v === undefined) return null;
  if (v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) return JSON.stringify(v);
  return v;
}

export class EmbeddedDb {
  private readonly client: EmbeddedClient;
  private chain: Promise<unknown> = Promise.resolve();
  private constructor(private readonly pg: PGlite) {
    this.client = new EmbeddedClient(pg);
  }
  static async create(): Promise<EmbeddedDb> {
    const pg = await PGlite.create();
    return new EmbeddedDb(pg);
  }
  /** 単一接続なので、呼び出しを直列化する */
  query(text: string, params?: unknown[]): Promise<Result> {
    const run = this.chain.then(() => this.client.query(text, params));
    this.chain = run.catch(() => undefined);
    return run;
  }
  async connect(): Promise<EmbeddedClient> {
    await this.chain;
    return this.client;
  }
  async end(): Promise<void> {
    await this.pg.close();
  }
  /** パイプラインの関数（pg.Pool を受け取る）にそのまま渡すための型変換 */
  asDb(): Db {
    return this as unknown as Db;
  }
}
