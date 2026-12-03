import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { admin, as, createClient, createMaster, createUser, expectError, pool, type TestUser, setBillingMode } from './helpers';

afterAll(() => pool.end());

let A: Awaited<ReturnType<typeof createMaster>>;
let B: Awaited<ReturnType<typeof createMaster>>;
let clientA: any;
let clientB: any;

beforeAll(async () => {
  A = await createMaster('Tenant A');
  B = await createMaster('Tenant B');
  clientA = await createClient(A.user, A.business.id, 'Alicja', '+48600000001');
  clientB = await createClient(B.user, B.business.id, 'Basia', '+48600000002');
});

async function linkAccount(user: TestUser, businessId: string, clientId: string) {
  await admin(`insert into public.client_business_links (business_id, client_id, user_id) values ($1, $2, $3)`, [businessId, clientId, user.id]);
}

async function addMember(owner: TestUser, businessId: string, role: string) {
  const u = await createUser();
  await admin(`insert into public.business_members (business_id, user_id, role, display_name) values ($1, $2, $3, 'Staff')`, [businessId, u.id, role]);
  const [m] = await admin(`select * from public.business_members where user_id = $1`, [u.id]);
  return { user: u, member: m };
}

describe('business isolation (spec §19.1, acceptance #4)', () => {
  it('a master sees only their own business data', async () => {
    const clients = await as(A.user, (q) => q(`select id from public.clients`));
    expect(clients.map((c) => c.id)).toEqual([clientA.id]);
    const businesses = await as(A.user, (q) => q(`select id from public.businesses`));
    expect(businesses.map((b) => b.id)).toEqual([A.business.id]);
    expect(await as(A.user, (q) => q(`select * from public.business_settings where business_id = $1`, [B.business.id]))).toEqual([]);
    expect(await as(A.user, (q) => q(`select * from public.working_hours where business_id = $1`, [B.business.id]))).toEqual([]);
  });

  it('a master cannot write into another business', async () => {
    await expectError(as(A.user, (q) => q(`insert into public.clients (business_id, first_name) values ($1, 'Spy')`, [B.business.id])), 'row-level security');
    await expectError(
      as(A.user, (q) => q(`insert into public.services (business_id, name, price_minor, currency, duration_minutes) values ($1, 'X', 100, 'PLN', 30)`, [B.business.id])),
      'row-level security',
    );
    const updated = await as(A.user, (q) => q(`update public.clients set first_name = 'Hacked' where id = $1 returning id`, [clientB.id]));
    expect(updated).toEqual([]);
  });

  it('cannot attach another tenant’s client to own appointment', async () => {
    await expectError(
      as(A.user, (q) =>
        q(`insert into public.appointments (business_id, staff_member_id, client_id, starts_at, ends_at, currency)
           values ($1, $2, $3, now() + interval '1 day', now() + interval '1 day 1 hour', 'PLN')`, [A.business.id, A.member.id, clientB.id])),
      'NF_CLIENT_NOT_IN_BUSINESS',
    );
  });
});

describe('client accounts', () => {
  it('a client sees only her own CRM record, appointments and linked businesses', async () => {
    const u = await createUser({ role: 'client' });
    await linkAccount(u, A.business.id, clientA.id);
    await admin(`insert into public.appointments (business_id, staff_member_id, client_id, starts_at, ends_at, currency)
                 values ($1, $2, $3, now() + interval '2 days', now() + interval '2 days 1 hour', 'PLN')`, [A.business.id, A.member.id, clientA.id]);
    const other = await createClient(A.user, A.business.id, 'Other');
    await admin(`insert into public.appointments (business_id, staff_member_id, client_id, starts_at, ends_at, currency)
                 values ($1, $2, $3, now() + interval '3 days', now() + interval '3 days 1 hour', 'PLN')`, [A.business.id, A.member.id, other.id]);

    const clients = await as(u, (q) => q(`select id from public.clients`));
    expect(clients.map((c) => c.id)).toEqual([clientA.id]);
    const appts = await as(u, (q) => q(`select client_id from public.appointments`));
    expect(appts.every((a) => a.client_id === clientA.id)).toBe(true);
    expect(appts.length).toBe(1);
    const businesses = await as(u, (q) => q(`select id from public.businesses`));
    expect(businesses.map((b) => b.id)).toEqual([A.business.id]);
    // No access to CRM internals or finance
    expect(await as(u, (q) => q(`select * from public.client_notes`))).toEqual([]);
    expect(await as(u, (q) => q(`select * from public.client_preferences`))).toEqual([]);
    expect(await as(u, (q) => q(`select * from public.financial_transactions`))).toEqual([]);
    // Cannot create appointments directly (must use the booking RPC)
    await expectError(
      as(u, (q) => q(`insert into public.appointments (business_id, staff_member_id, client_id, starts_at, ends_at, currency, source)
                      values ($1, $2, $3, now() + interval '5 days', now() + interval '5 days 1 hour', 'PLN', 'online')`, [A.business.id, A.member.id, clientA.id])),
      'row-level security',
    );
  });

  it('consent given to one business does not apply to another (decision A2)', async () => {
    const u = await createUser({ role: 'client' });
    const cA = await createClient(A.user, A.business.id, 'Multi');
    const cB = await createClient(B.user, B.business.id, 'Multi');
    await linkAccount(u, A.business.id, cA.id);
    await linkAccount(u, B.business.id, cB.id);
    await as(u, (q) => q(`select public.record_my_consent('marketing_sms', true, $1)`, [A.business.id]));
    const [r] = await admin(`select app.client_has_consent($1, 'marketing_sms') as a, app.client_has_consent($2, 'marketing_sms') as b`, [cA.id, cB.id]);
    expect(r).toEqual({ a: true, b: false });
    // A master of B cannot see consents given to A
    const seen = await as(B.user, (q) => q(`select * from public.consent_records where client_id = $1`, [cA.id]));
    expect(seen).toEqual([]);
  });
});

describe('health data (GDPR art. 9, decision A5)', () => {
  it('requires explicit consent, is hidden from receptionists, and is erased on withdrawal', async () => {
    const c = await createClient(A.user, A.business.id, 'Health');
    await expectError(
      as(A.user, (q) => q(`insert into public.client_health_notes (business_id, client_id, kind, body) values ($1, $2, 'allergy', 'HEMA allergy')`, [A.business.id, c.id])),
      'row-level security',
    );
    await as(A.user, (q) =>
      q(`insert into public.consent_records (client_id, business_id, consent_type, granted, source, recorded_by)
         values ($1, $2, 'health_data', true, 'master_recorded', $3)`, [c.id, A.business.id, A.user.id]));
    await as(A.user, (q) => q(`insert into public.client_health_notes (business_id, client_id, kind, body) values ($1, $2, 'allergy', 'HEMA allergy')`, [A.business.id, c.id]));

    const rec = await addMember(A.user, A.business.id, 'receptionist');
    expect(await as(rec.user, (q) => q(`select * from public.client_health_notes where client_id = $1`, [c.id]))).toEqual([]);
    const master = await addMember(A.user, A.business.id, 'master');
    expect(await as(master.user, (q) => q(`select * from public.client_health_notes where client_id = $1`, [c.id]))).toEqual([]);
    await admin(`insert into public.appointments (business_id, staff_member_id, client_id, starts_at, ends_at, currency)
                 values ($1, $2, $3, now() + interval '4 days', now() + interval '4 days 1 hour', 'PLN')`, [A.business.id, master.member.id, c.id]);
    expect(await as(master.user, (q) => q(`select * from public.client_health_notes where client_id = $1`, [c.id]))).toHaveLength(1);
    expect(await as(B.user, (q) => q(`select * from public.client_health_notes where client_id = $1`, [c.id]))).toEqual([]);

    await as(A.user, (q) =>
      q(`insert into public.consent_records (client_id, business_id, consent_type, granted, source, recorded_by)
         values ($1, $2, 'health_data', false, 'master_recorded', $3)`, [c.id, A.business.id, A.user.id]));
    expect(await admin(`select * from public.client_health_notes where client_id = $1`, [c.id])).toEqual([]);
  });

  it('consent records are append-only', async () => {
    const [rec] = await admin(`insert into public.consent_records (user_id, consent_type, granted) values ($1, 'privacy', true) returning id`, [A.user.id]);
    await expect(admin(`update public.consent_records set granted = false where id = $1`, [rec.id])).rejects.toThrow(/append-only/);
  });
});

describe('staff role matrix', () => {
  it('receptionist: calendar + clients yes, finance and settings no', async () => {
    const rec = await addMember(A.user, A.business.id, 'receptionist');
    expect((await as(rec.user, (q) => q(`select id from public.clients`))).length).toBeGreaterThan(0);
    await admin(`insert into public.expenses (business_id, amount_minor, currency, expense_date, category) values ($1, 5000, 'PLN', current_date, 'rent')`, [A.business.id]);
    expect(await as(rec.user, (q) => q(`select * from public.expenses`))).toEqual([]);
    const upd = await as(rec.user, (q) => q(`update public.business_settings set min_lead_minutes = 0 where business_id = $1 returning 1`, [A.business.id]));
    expect(upd).toEqual([]);
  });

  it('master in a salon edits only her own calendar', async () => {
    const m = await addMember(A.user, A.business.id, 'master');
    const c = await createClient(A.user, A.business.id, 'ForMaster');
    await as(m.user, (q) =>
      q(`insert into public.appointments (business_id, staff_member_id, client_id, starts_at, ends_at, currency)
         values ($1, $2, $3, now() + interval '6 days', now() + interval '6 days 1 hour', 'PLN')`, [A.business.id, m.member.id, c.id]));
    await expectError(
      as(m.user, (q) =>
        q(`insert into public.appointments (business_id, staff_member_id, client_id, starts_at, ends_at, currency)
           values ($1, $2, $3, now() + interval '7 days', now() + interval '7 days 1 hour', 'PLN')`, [A.business.id, A.member.id, c.id])),
      'row-level security',
    );
    await expectError(
      as(m.user, (q) => q(`insert into public.working_hours (business_id, staff_member_id, weekday, start_time, end_time) values ($1, $2, 6, '10:00', '12:00')`, [A.business.id, A.member.id])),
      'row-level security',
    );
  });

  it('only the owner can grant admin; members cannot become owner', async () => {
    const adminMember = await addMember(A.user, A.business.id, 'admin');
    const m = await addMember(A.user, A.business.id, 'master');
    await expectError(as(adminMember.user, (q) => q(`update public.business_members set role = 'admin' where id = $1`, [m.member.id])), 'NF_FORBIDDEN');
    await expectError(as(A.user, (q) => q(`update public.business_members set role = 'owner' where id = $1`, [m.member.id])), 'NF_OWNER_IMMUTABLE');
    await as(A.user, (q) => q(`update public.business_members set role = 'admin' where id = $1`, [m.member.id]));
  });
});

describe('subscription enforcement (decision A10)', () => {
  it('an expired business becomes read-only but keeps read access (live billing)', async () => {
    await setBillingMode('live');
    onTestFinished(() => setBillingMode('free'));
    const M = await createMaster('Expiring');
    const c = await createClient(M.user, M.business.id, 'Before');
    await admin(`update public.subscriptions set status = 'expired', trial_ends_at = now() - interval '1 day' where business_id = $1`, [M.business.id]);
    expect((await as(M.user, (q) => q(`select id from public.clients`))).map((r) => r.id)).toEqual([c.id]);
    await expectError(as(M.user, (q) => q(`insert into public.clients (business_id, first_name) values ($1, 'After')`, [M.business.id])), 'row-level security');
    const [{ ctx }] = await as(M.user, (q) => q(`select public.get_my_context() as ctx`));
    expect(ctx.memberships[0].has_access).toBe(false);
  });
});

describe('storage policies', () => {
  it('visit photos are private to the business and the client the photo is shared with', async () => {
    const path = `${A.business.id}/${clientA.id}/photo1.jpg`;
    await as(A.user, (q) => q(`insert into storage.objects (bucket_id, name) values ('visit-photos', $1)`, [path]));
    await expectError(
      as(B.user, (q) => q(`insert into storage.objects (bucket_id, name) values ('visit-photos', $1)`, [`${A.business.id}/${clientA.id}/x.jpg`])),
      'row-level security',
    );
    expect(await as(B.user, (q) => q(`select name from storage.objects where name = $1`, [path]))).toEqual([]);
    expect(await as(A.user, (q) => q(`select name from storage.objects where name = $1`, [path]))).toHaveLength(1);
  });
});

describe('erasure', () => {
  it('a business with clients and appointments can be deleted; audit keeps the history without a dangling reference', async () => {
    const m = await createMaster('To be erased');
    const c = await createClient(m.user, m.business.id, 'Erased');
    await admin(`delete from public.businesses where id = $1`, [m.business.id]);
    expect(await admin(`select id from public.clients where id = $1`, [c.id])).toHaveLength(0);
    const logs = await admin(`select business_id, action from public.audit_logs where table_name = 'businesses' and record_id = $1 order by created_at`, [m.business.id]);
    expect(logs.at(-1)).toEqual({ business_id: null, action: 'delete' });
  });
});
