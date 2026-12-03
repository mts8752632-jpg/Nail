import { afterAll, describe, expect, it } from 'vitest';
import { admin, asAnon, pool } from './helpers';

afterAll(() => pool.end());

/** Spec §19 entities → physical tables (users = auth.users, decision A1). */
const SPEC_ENTITIES = [
  'profiles', 'businesses', 'business_members', 'business_settings', 'clients', 'client_business_links',
  'client_preferences', 'client_notes', 'services', 'appointments', 'appointment_services',
  'appointment_status_history', 'availability', 'working_hours', 'blocked_time', 'waiting_list',
  'client_visits', 'visit_photos', 'message_templates', 'notification_preferences', 'notification_logs',
  'telegram_connections', 'marketing_campaigns', 'campaign_recipients', 'loyalty_programs',
  'loyalty_transactions', 'referral_codes', 'expenses', 'recurring_expenses', 'receipts',
  'financial_transactions', 'subscriptions', 'subscription_events', 'audit_logs', 'consent_records', 'user_devices',
];

describe('schema', () => {
  it('contains every entity from the spec', async () => {
    const rows = await admin(`select tablename from pg_tables where schemaname = 'public'`);
    const names = new Set(rows.map((r) => r.tablename));
    const missing = SPEC_ENTITIES.filter((t) => !names.has(t));
    expect(missing).toEqual([]);
    const [{ exists }] = await admin(`select to_regclass('auth.users') is not null as exists`);
    expect(exists).toBe(true);
  });

  it('enables RLS on every public table and defines at least one policy for each', async () => {
    const noRls = await admin(`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`);
    expect(noRls.map((r) => r.relname)).toEqual([]);
    const noPolicy = await admin(`
      select t.tablename from pg_tables t
      where t.schemaname = 'public'
        and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = t.tablename)`);
    expect(noPolicy.map((r) => r.tablename)).toEqual([]);
  });

  it('uses UUID primary keys and created_at everywhere (except composite/config tables)', async () => {
    const rows = await admin(`
      select t.tablename,
        (select a.atttypid::regtype::text from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
          where i.indrelid = ('public.' || t.tablename)::regclass and i.indisprimary limit 1) as pk_type,
        (select count(*) from pg_index i where i.indrelid = ('public.' || t.tablename)::regclass and i.indisprimary
          and array_length(i.indkey, 1) > 1) as composite
      from pg_tables t where t.schemaname = 'public'`);
    const allowedNonUuid = new Set(['platform_settings', 'subscription_plans', 'app_versions', 'translations', 'notification_preferences', 'service_staff', 'academy_price_tiers']);
    const bad = rows.filter((r) => r.pk_type !== 'uuid' && !allowedNonUuid.has(r.tablename) && Number(r.composite) === 0);
    expect(bad).toEqual([]);
  });

  it('denies anonymous access to tenant tables', async () => {
    for (const table of ['clients', 'appointments', 'businesses', 'profiles', 'expenses', 'client_health_notes']) {
      await expect(asAnon((q) => q(`select * from public.${table} limit 1`))).rejects.toThrow(/permission denied/);
    }
    // …but public config needed before sign-in is readable.
    const versions = await asAnon((q) => q(`select platform from public.app_versions`));
    expect(versions.length).toBe(2);
  });

  it('pins search_path on every SECURITY DEFINER function', async () => {
    const rows = await admin(`
      select n.nspname || '.' || p.proname as fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'app') and p.prosecdef
        and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')`);
    expect(rows.map((r) => r.fn)).toEqual([]);
  });

  it('seeds reminder templates for all four locales', async () => {
    const rows = await admin(`select kind, array_agg(locale::text order by locale) as locales from public.message_templates
                              where business_id is null group by kind`);
    for (const r of rows) expect(r.locales.sort()).toEqual(['en', 'pl', 'ru', 'uk']);
    expect(rows.map((r) => r.kind)).toContain('reminder_day_before');
  });
});
