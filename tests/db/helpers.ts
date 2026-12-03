/**
 * Test harness for SQL/RLS/RPC tests against the local PostgreSQL started by scripts/db/local.sh.
 * `as(user)` runs statements exactly like PostgREST does for a signed-in user: inside a transaction,
 * with `role authenticated` and `request.jwt.claims` set, so every RLS policy is exercised for real.
 */
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const port = Number(process.env.NF_DB_PORT ?? 54329);
const database = process.env.NF_DB_NAME ?? 'nailflow_test';

export const pool = new pg.Pool({ host: '127.0.0.1', port, user: 'postgres', database, max: 10 });

export type TestUser = { id: string; email: string };

/** Superuser (= service role / migrations) query. Bypasses RLS. */
export async function admin<T extends pg.QueryResultRow = any>(sql: string, params: unknown[] = []) {
  return (await pool.query<T>(sql, params)).rows;
}

export async function createUser(meta: Record<string, unknown> = {}): Promise<TestUser> {
  const id = randomUUID();
  const email = `u_${id.slice(0, 8)}@test.nailflow.app`;
  await pool.query(
    `insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values ($1, $2, $3, now())`,
    [id, email, JSON.stringify({ full_name: 'Test User', locale: 'ru', ...meta })],
  );
  return { id, email };
}

export class SqlError extends Error {
  constructor(public code: string, public sqlstate: string, message: string) {
    super(message);
  }
}

type Runner = <T extends pg.QueryResultRow = any>(sql: string, params?: unknown[]) => Promise<T[]>;

async function withClaims<R>(claims: object | null, role: string, fn: (q: Runner) => Promise<R>): Promise<R> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query(`select set_config('request.jwt.claims', $1, true)`, [claims ? JSON.stringify(claims) : '']);
    await client.query(`set local role ${role}`);
    const q: Runner = async (sql, params = []) => {
      try {
        return (await client.query(sql, params)).rows;
      } catch (e: any) {
        throw new SqlError(e.message, e.code, e.detail ?? e.message);
      }
    };
    const result = await fn(q);
    await client.query('commit');
    return result;
  } catch (e) {
    await client.query('rollback').catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}

/** Run as a signed-in user (role `authenticated`, RLS enforced). */
export function as<R>(user: TestUser, fn: (q: Runner) => Promise<R>) {
  return withClaims({ sub: user.id, role: 'authenticated', email: user.email }, 'authenticated', fn);
}

/** Run as an anonymous visitor (role `anon`). */
export function asAnon<R>(fn: (q: Runner) => Promise<R>) {
  return withClaims({ role: 'anon' }, 'anon', fn);
}

/** Expect a promise to fail with the given NF_* code (or SQLSTATE). */
export async function expectError(p: Promise<unknown>, code: string) {
  try {
    await p;
  } catch (e: any) {
    const got = e instanceof SqlError ? `${e.code} [${e.sqlstate}]` : String(e?.message ?? e);
    if (!got.includes(code)) throw new Error(`Expected error ${code}, got: ${got}`);
    return e as SqlError;
  }
  throw new Error(`Expected error ${code}, but the call succeeded`);
}

/** Creates a master with a business through the real RPC. */
export async function createMaster(name = 'Studio Test') {
  const user = await createUser({ role: 'master' });
  const [business] = await as(user, (q) => q(`select * from public.create_business($1)`, [name]));
  const [member] = await admin(`select * from public.business_members where business_id = $1 and role = 'owner'`, [business.id]);
  return { user, business, member };
}

/** Creates a CRM client in a business (as its owner). */
export async function createClient(owner: TestUser, businessId: string, firstName = 'Anna', phone?: string) {
  const [client] = await as(owner, (q) =>
    q(`insert into public.clients (business_id, first_name, phone) values ($1, $2, $3) returning *`, [businessId, firstName, phone ?? null]),
  );
  return client;
}

/** Switches the global billing mode (DB test files run sequentially, see vitest.config.ts). */
export async function setBillingMode(mode: 'free' | 'live') {
  await admin(`update public.platform_settings set value = to_jsonb($1::text) where key = 'billing_mode'`, [mode]);
}
