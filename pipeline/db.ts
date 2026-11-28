import pg from 'pg';

export type Db = pg.Pool;
export type Tx = pg.PoolClient;

export function createPool(url: string): Db {
  if (!url) throw new Error('DATABASE_URL is not set. See .env.example');
  return new pg.Pool({ connectionString: url, max: 4 });
}

export async function withTx<T>(db: Db, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}

export async function audit(tx: Tx | Db, actor: string, action: string, target: string | null, detail: Record<string, unknown> = {}) {
  await tx.query('INSERT INTO audit_events (actor, action, target, detail) VALUES ($1,$2,$3,$4)', [actor, action, target, detail]);
}
