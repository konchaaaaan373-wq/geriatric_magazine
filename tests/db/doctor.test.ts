/**
 * 手元の点検（npm run doctor、優先①）。読み取り専用で、足りないものと次の手順を示す。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PoolClient } from 'pg';
import type { Db } from '../../pipeline/db.ts';
import { setPassphrase } from '../../pipeline/auth.ts';
import { parsePermissionArgs, recordSourcePermission } from '../../pipeline/permissions.ts';
import { dbChecks, format, localChecks, maskUrl, pgDumpCheck } from '../../scripts/doctor.ts';
import { addHumanReviewer, freshDb, TEST_PASSPHRASE } from './helpers.ts';

describe('npm run doctor (priority ①)', () => {
  let db: Db;
  let client: PoolClient;
  beforeAll(async () => {
    db = await freshDb();
    client = await db.connect();
  });
  afterAll(async () => {
    client?.release();
    await db?.end();
  });
  const byKey = async () => Object.fromEntries((await dbChecks(client)).map((c) => [c.key, c]));

  it('hides the password and refuses database names that tests would wipe', () => {
    expect(maskUrl('postgres://owner:s3cret@127.0.0.1:5432/gm_canonical')).toBe('postgres://owner:***@127.0.0.1:5432/gm_canonical');
    const checks = localChecks({ DATABASE_URL: 'postgres://u:p@127.0.0.1:5432/gm_test' }, process.cwd());
    const env = checks.find((c) => c.key === 'env')!;
    expect(env.level).toBe('fail');
    expect(JSON.stringify(checks)).not.toContain(':p@');
    expect(localChecks({}, process.cwd()).find((c) => c.key === 'env')!.next).toMatch(/cp \.env\.example \.env/);
    expect(localChecks({}, process.cwd()).find((c) => c.key === 'private')!.level).not.toBe('fail'); // private-reference/ は Git 管理外
  });

  it('on a fresh canonical DB, asks to register the reviewer and points to the next steps in order', async () => {
    const c = await byKey();
    expect(c['migrate']!.level).toBe('ok');
    expect(c['seed']!.level).toBe('ok');
    expect(c['reviewer']!.level).toBe('fail');
    expect(c['reviewer']!.next).toMatch(/add-reviewer/);
    expect(c['abstract']!.level).toBe('warn');
    const text = format(Object.values(c));
    expect(text.indexOf('add-reviewer')).toBeLessThan(text.indexOf('permit-source'));
  });

  it('turns green step by step as the owner registers, sets a passphrase and records the abstract permission', async () => {
    await addHumanReviewer(db, 'owner-test', ['verifier', 'medical_reviewer']);
    let c = await byKey();
    expect(c['roles']!.level).toBe('fail');
    expect(c['roles']!.title).toMatch(/利用条件・公開・裁定/);
    expect(c['passphrase']!.next).toMatch(/set-passphrase owner-test/);
    await db.query(`UPDATE reviewers SET roles = ARRAY['verifier','medical_reviewer','rights_reviewer','publisher','adjudicator'] WHERE reviewer_id='owner-test'`);
    await setPassphrase(db, 'owner-test', TEST_PASSPHRASE);
    const { values, evidenceUrl } = parsePermissionArgs(['acquire=conditional', 'store=conditional', 'ai_process=conditional', 'publish=denied', 'evidence_url=https://www.ncbi.nlm.nih.gov/home/about/policies/']);
    await recordSourcePermission(db, { sourceId: 'DB-PUBMED', dataKind: 'abstract', reviewerId: 'owner-test', values, evidenceUrl, note: '試験' });
    c = await byKey();
    for (const k of ['roles', 'passphrase', 'abstract']) expect(c[k]!.level).toBe('ok');
    expect(c['credit']!.level).toBe('info');
  });

  it('warns when pg_dump is missing or older than the server (backups would fail)', () => {
    expect(pgDumpCheck(99).level).toBe('warn');
  });

  it('writes nothing to the database', async () => {
    const before = (await db.query(`SELECT count(*) AS n FROM audit_events`)).rows[0].n;
    await dbChecks(client);
    expect((await db.query(`SELECT count(*) AS n FROM audit_events`)).rows[0].n).toBe(before);
  });
});
