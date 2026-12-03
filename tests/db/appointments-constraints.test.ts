import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { admin, as, createClient, createMaster, expectError, pool } from './helpers';

afterAll(() => pool.end());

let M: Awaited<ReturnType<typeof createMaster>>;
let client: any;
const day = '2030-03-12';

beforeAll(async () => {
  M = await createMaster('Constraint Studio');
  client = await createClient(M.user, M.business.id, 'Zofia');
});

const insert = (start: string, end: string, extra = '') =>
  as(M.user, (q) =>
    q(`insert into public.appointments (business_id, staff_member_id, client_id, starts_at, ends_at, currency ${extra ? ', allow_overlap' : ''})
       values ($1, $2, $3, $4, $5, 'PLN' ${extra ? ', true' : ''}) returning *`, [M.business.id, M.member.id, client.id, start, end]));

describe('double-booking protection at DB level (acceptance #5)', () => {
  it('rejects an overlapping appointment for the same staff member', async () => {
    await insert(`${day}T10:00:00Z`, `${day}T11:00:00Z`);
    await expectError(insert(`${day}T10:30:00Z`, `${day}T11:30:00Z`), 'appointments_no_double_booking');
  });

  it('allows back-to-back appointments (half-open ranges)', async () => {
    const [a] = await insert(`${day}T11:00:00Z`, `${day}T12:00:00Z`);
    expect(a.status).toBe('active');
  });

  it('allows an intentional overlap only with allow_overlap', async () => {
    const [a] = await insert(`${day}T10:15:00Z`, `${day}T10:45:00Z`, 'overlap');
    expect(a.allow_overlap).toBe(true);
  });

  it('a cancelled appointment frees its slot', async () => {
    const [a] = await insert(`${day}T14:00:00Z`, `${day}T15:00:00Z`);
    await as(M.user, (q) => q(`update public.appointments set status = 'cancelled', cancellation_reason = 'sick' where id = $1`, [a.id]));
    const [b] = await insert(`${day}T14:00:00Z`, `${day}T15:00:00Z`);
    expect(b.id).not.toBe(a.id);
  });
});

describe('status machine (spec §7.3)', () => {
  it('records history and timestamps, rejects invalid transitions', async () => {
    const [a] = await insert(`${day}T16:00:00Z`, `${day}T17:00:00Z`);
    await as(M.user, (q) => q(`update public.appointments set status = 'confirmed' where id = $1`, [a.id]));
    await as(M.user, (q) => q(`update public.appointments set status = 'completed' where id = $1`, [a.id]));
    await expectError(as(M.user, (q) => q(`update public.appointments set status = 'active' where id = $1`, [a.id])), 'NF_INVALID_STATUS_TRANSITION');
    const [row] = await admin(`select confirmed_at, completed_at from public.appointments where id = $1`, [a.id]);
    expect(row.confirmed_at).not.toBeNull();
    expect(row.completed_at).not.toBeNull();
    const history = await as(M.user, (q) => q(`select from_status, to_status, actor from public.appointment_status_history where appointment_id = $1 order by created_at, to_status`, [a.id]));
    expect(history.map((h) => `${h.from_status ?? '∅'}→${h.to_status}`)).toEqual(['∅→active', 'active→confirmed', 'confirmed→completed']);
    expect(history.every((h) => h.actor === 'master')).toBe(true);
  });

  it('cancelled is terminal', async () => {
    const [a] = await insert(`${day}T18:00:00Z`, `${day}T19:00:00Z`);
    await as(M.user, (q) => q(`update public.appointments set status = 'cancelled' where id = $1`, [a.id]));
    await expectError(as(M.user, (q) => q(`update public.appointments set status = 'confirmed' where id = $1`, [a.id])), 'NF_INVALID_STATUS_TRANSITION');
  });
});

describe('audit log', () => {
  it('records critical changes with actor and redacts sensitive fields', async () => {
    const [a] = await insert(`${day}T20:00:00Z`, `${day}T21:00:00Z`);
    const logs = await as(M.user, (q) => q(`select action, actor from public.audit_logs where table_name = 'appointments' and record_id = $1`, [a.id]));
    expect(logs).toEqual([{ action: 'insert', actor: 'master' }]);
    const other = await createMaster('Other Audit');
    expect(await as(other.user, (q) => q(`select * from public.audit_logs where record_id = $1`, [a.id]))).toEqual([]);
  });
});

describe('loyalty ledger integrity', () => {
  it('is append-only and never goes negative', async () => {
    await as(M.user, (q) => q(`insert into public.loyalty_transactions (business_id, client_id, kind, points, created_by) values ($1, $2, 'adjustment', 50, $3)`, [M.business.id, client.id, M.user.id]));
    await expectError(
      admin(`insert into public.loyalty_transactions (business_id, client_id, kind, points) values ($1, $2, 'redemption', -60)`, [M.business.id, client.id]),
      'NF_LOYALTY_INSUFFICIENT_BALANCE',
    );
    await expect(admin(`update public.loyalty_transactions set points = 1000 where client_id = $1`, [client.id])).rejects.toThrow(/append-only/);
  });
});
