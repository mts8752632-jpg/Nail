import { afterAll, describe, expect, it } from 'vitest';
import { admin, as, createMaster, createUser, expectError, pool } from './helpers';

afterAll(() => pool.end());

describe('sign-up & profile bootstrap', () => {
  it('creates a profile from sign-up metadata', async () => {
    const u = await createUser({ full_name: 'Ola Nowak', locale: 'pl', role: 'client', phone: '+48500100200', terms_version: '2026-12' });
    const [p] = await admin(`select * from public.profiles where id = $1`, [u.id]);
    expect(p).toMatchObject({ full_name: 'Ola Nowak', locale: 'pl', active_role: 'client', phone: '+48500100200', terms_version: '2026-12' });
    expect(p.terms_accepted_at).not.toBeNull();
  });

  it('tolerates invalid metadata without failing sign-up', async () => {
    const u = await createUser({ locale: 'xx', role: 'hacker', phone: '123' });
    const [p] = await admin(`select locale, active_role, phone from public.profiles where id = $1`, [u.id]);
    expect(p).toEqual({ locale: 'en', active_role: null, phone: null });
  });

  it('prevents users from changing protected profile fields', async () => {
    const u = await createUser();
    await as(u, (q) => q(`update public.profiles set email = 'evil@x.com', full_name = 'New Name' where id = $1`, [u.id]));
    const [p] = await admin(`select email, full_name from public.profiles where id = $1`, [u.id]);
    expect(p.full_name).toBe('New Name');
    expect(p.email).toBe(u.email);
  });
});

describe('create_business (master onboarding)', () => {
  it('creates business, settings, owner membership, default hours and a server-side trial', async () => {
    const { user, business, member } = await createMaster('Nails by Ola');
    expect(business.slug).toMatch(/^nails-by-ola-[a-z0-9]{5}$/);
    expect(business.invite_code).toMatch(/^[2-9A-Z]{8}$/);
    expect(member.role).toBe('owner');
    const hours = await admin(`select weekday from public.working_hours where staff_member_id = $1 order by weekday`, [member.id]);
    expect(hours.map((h) => h.weekday)).toEqual([1, 2, 3, 4, 5]);
    const [sub] = await admin(`select * from public.subscriptions where business_id = $1`, [business.id]);
    expect(sub.status).toBe('trialing');
    const days = (new Date(sub.trial_ends_at).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(13.9);
    expect(days).toBeLessThan(14.1);
    const [settings] = await admin(`select * from public.business_settings where business_id = $1`, [business.id]);
    expect(settings.lapsed_after_days).toBe(60);
    const [p] = await admin(`select active_role from public.profiles where id = $1`, [user.id]);
    expect(p.active_role).toBe('master');
  });

  it('handles non-latin business names', async () => {
    const { business } = await createMaster('Студия Маникюра');
    expect(business.slug).toMatch(/^studio-[a-z0-9]{5}$/);
  });

  it('rejects invalid timezone and empty name', async () => {
    const u = await createUser();
    await expectError(as(u, (q) => q(`select public.create_business('X Studio', 'solo', 'PL', null, 'PLN', 'Mars/Base')`)), 'NF_INVALID_TIMEZONE');
    await expectError(as(u, (q) => q(`select public.create_business('   ')`)), 'NF_VALIDATION');
  });

  it('limits the number of owned businesses', async () => {
    const u = await createUser();
    for (let i = 0; i < 3; i++) await as(u, (q) => q(`select public.create_business($1)`, [`Biz ${i}`]));
    await expectError(as(u, (q) => q(`select public.create_business('Biz 4')`)), 'NF_BUSINESS_LIMIT');
  });

  it('cannot insert businesses or subscriptions directly (only through the RPC)', async () => {
    const u = await createUser();
    await expectError(
      as(u, (q) => q(`insert into public.businesses (owner_id, name, slug) values ($1, 'Direct', 'direct-insert')`, [u.id])),
      'row-level security',
    );
    const { business } = await createMaster();
    await expectError(as(u, (q) => q(`update public.subscriptions set status = 'active' where business_id = $1 returning id`, [business.id]).then((r) => {
      if (r.length === 0) throw new Error('row-level security: no rows');
    })), 'row-level security');
  });

  it('owner cannot self-extend the trial or change ownership', async () => {
    const { user, business } = await createMaster();
    await as(user, (q) => q(`update public.businesses set trial_ends_at = now() + interval '10 years', owner_id = gen_random_uuid() where id = $1`, [business.id]));
    const [b] = await admin(`select trial_ends_at, owner_id from public.businesses where id = $1`, [business.id]);
    expect(b.owner_id).toBe(user.id);
    expect(new Date(b.trial_ends_at).getTime()).toBe(new Date(business.trial_ends_at).getTime());
    const sub = await as(user, (q) => q(`update public.subscriptions set plan_code = 'studio' where business_id = $1 returning id`, [business.id]));
    expect(sub).toEqual([]);
  });
});

describe('roles', () => {
  it('set_active_role: master requires a business, client is always allowed', async () => {
    const u = await createUser();
    await expectError(as(u, (q) => q(`select public.set_active_role('master')`)), 'NF_NO_BUSINESS');
    const [p] = await as(u, (q) => q(`select * from public.set_active_role('client')`));
    expect(p.active_role).toBe('client');
  });

  it('one account can be master and client at the same time', async () => {
    const { user } = await createMaster();
    await as(user, (q) => q(`select public.set_active_role('client')`));
    const [p] = await as(user, (q) => q(`select * from public.set_active_role('master')`));
    expect(p.active_role).toBe('master');
  });

  it('get_my_context returns memberships with entitlement info', async () => {
    const { user, business } = await createMaster('Context Studio');
    const [{ ctx }] = await as(user, (q) => q(`select public.get_my_context() as ctx`));
    expect(ctx.profile.id).toBe(user.id);
    expect(ctx.memberships).toHaveLength(1);
    expect(ctx.memberships[0]).toMatchObject({ business_id: business.id, role: 'owner', has_access: true, subscription_status: 'trialing' });
    expect(ctx.client_links).toEqual([]);
    expect(ctx.is_platform_admin).toBe(false);
  });

  it('owner membership is immutable through direct updates', async () => {
    const { user, member } = await createMaster();
    await expectError(as(user, (q) => q(`update public.business_members set role = 'master' where id = $1`, [member.id])), 'NF_OWNER_IMMUTABLE');
  });

  it('unauthenticated RPC calls are rejected', async () => {
    const client = await pool.connect();
    try {
      await client.query('begin; set local role authenticated');
      await expect(client.query(`select public.create_business('x')`)).rejects.toThrow(/NF_NOT_AUTHENTICATED/);
    } finally {
      await client.query('rollback');
      client.release();
    }
  });
});
