-- NAILFLOW · 0007 · Subscriptions (server-side entitlement), audit log, GDPR requests,
-- admin break-glass access grants, support tickets.

create type public.subscription_status as enum ('trialing', 'active', 'grace_period', 'billing_retry', 'cancelled', 'expired', 'paused');
create type public.subscription_store as enum ('none', 'app_store', 'play_store', 'stripe', 'promotional');

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null unique references public.businesses(id) on delete cascade,
  plan_code text not null references public.subscription_plans(code),
  status public.subscription_status not null,
  store public.subscription_store not null default 'none',
  revenuecat_app_user_id text,
  original_transaction_id text,
  product_id text,
  trial_ends_at timestamptz,
  current_period_start timestamptz,
  current_period_end timestamptz,
  grace_period_ends_at timestamptz,
  will_renew boolean not null default false,
  cancelled_at timestamptz,
  extra_staff_seats int not null default 0 check (extra_staff_seats >= 0),
  last_event_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_subscriptions_rc_user on public.subscriptions (revenuecat_app_user_id);
create trigger trg_subscriptions_touch before update on public.subscriptions
  for each row execute function app.touch_updated_at();

create table public.subscription_events (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.businesses(id) on delete set null,
  provider text not null default 'revenuecat',
  provider_event_id text not null,
  event_type text not null,
  event_at timestamptz,
  payload jsonb not null,
  processed_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  unique (provider, provider_event_id)
);
create index idx_subscription_events_business on public.subscription_events (business_id, created_at desc);

-- Server-side entitlement check (decision A10). Trial and paid states that still grant access.
create or replace function app.business_has_access(p_business_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.subscriptions s
    where s.business_id = p_business_id
      and (
        (s.status = 'trialing' and s.trial_ends_at > now())
        or (s.status in ('active', 'cancelled') and coalesce(s.current_period_end, 'infinity') > now())
        or (s.status in ('grace_period', 'billing_retry') and coalesce(s.grace_period_ends_at, s.current_period_end + interval '16 days', 'infinity') > now())
      )
  )
$$;

create or replace function app.business_feature(p_business_id uuid, p_feature text) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.business_has_access(p_business_id) and coalesce((
    select (p.features ->> p_feature)::boolean
    from public.subscriptions s join public.subscription_plans p on p.code = s.plan_code
    where s.business_id = p_business_id
  ), false)
$$;

create or replace function app.business_staff_limit(p_business_id uuid) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce(p.max_staff, 1) + coalesce(s.extra_staff_seats, 0)
  from public.subscriptions s join public.subscription_plans p on p.code = s.plan_code
  where s.business_id = p_business_id
$$;

------------------------------------------------------------------------------
-- Audit log (critical operations). Sensitive columns are redacted by the trigger.
------------------------------------------------------------------------------
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.businesses(id) on delete set null,
  actor_user_id uuid,
  actor public.actor_type not null default 'system',
  action text not null,
  table_name text,
  record_id uuid,
  old_data jsonb,
  new_data jsonb,
  reason text,
  created_at timestamptz not null default now()
);
create index idx_audit_business on public.audit_logs (business_id, created_at desc);
create index idx_audit_record on public.audit_logs (table_name, record_id);

create or replace function app.redact(p jsonb) returns jsonb
language sql immutable as $$
  select case when p is null then null else
    p - array['body', 'push_token', 'link_token', 'invite_token', 'ocr_text', 'encrypted_password'] end
$$;

create or replace function app.audit_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_business uuid := coalesce((v_new ->> 'business_id')::uuid, (v_old ->> 'business_id')::uuid);
  v_record uuid := coalesce((v_new ->> 'id')::uuid, (v_old ->> 'id')::uuid);
begin
  -- Skip no-op updates.
  if tg_op = 'UPDATE' and (v_new - 'updated_at') = (v_old - 'updated_at') then
    return null;
  end if;
  if tg_table_name = 'businesses' then v_business := v_record; end if;
  insert into public.audit_logs (business_id, actor_user_id, actor, action, table_name, record_id, old_data, new_data)
  values (v_business, auth.uid(),
          case when auth.uid() is null then 'system'
               when app.is_platform_admin() then 'admin'
               when v_business is not null and app.is_member(v_business) then 'master'
               else 'client' end::public.actor_type,
          lower(tg_op), tg_table_name, v_record, app.redact(v_old), app.redact(v_new));
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'businesses', 'business_members', 'business_settings', 'appointments', 'clients',
    'client_health_notes', 'consent_records', 'financial_transactions', 'expenses',
    'subscriptions', 'loyalty_transactions', 'client_business_links', 'platform_settings',
    'subscription_plans', 'visit_photos'
  ] loop
    execute format('create trigger trg_audit_%1$s after insert or update or delete on public.%1$I
                    for each row execute function app.audit_trigger()', t);
  end loop;
end $$;

------------------------------------------------------------------------------
-- GDPR requests (export / erasure) — processed by Edge Function `gdpr`
------------------------------------------------------------------------------
create table public.gdpr_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('export', 'delete_account')),
  status text not null default 'pending' check (status in ('pending', 'processing', 'completed', 'failed', 'cancelled')),
  scheduled_for timestamptz not null default now(),
  result_path text,
  error text,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_gdpr_requests_due on public.gdpr_requests (scheduled_for) where status = 'pending';
create trigger trg_gdpr_requests_touch before update on public.gdpr_requests
  for each row execute function app.touch_updated_at();

------------------------------------------------------------------------------
-- Admin break-glass access to tenant data (decision A18)
------------------------------------------------------------------------------
create table public.admin_access_grants (
  id uuid primary key default gen_random_uuid(),
  admin_user_id uuid not null references auth.users(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  reason text not null check (char_length(reason) >= 10),
  support_ticket_id uuid,
  approved_by uuid references auth.users(id) on delete set null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  constraint admin_grant_max_duration check (expires_at <= created_at + interval '72 hours')
);
create index idx_admin_grants_active on public.admin_access_grants (admin_user_id, business_id, expires_at);

create or replace function app.admin_has_grant(p_business_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_access_grants g
                 where g.admin_user_id = auth.uid() and g.business_id = p_business_id
                   and g.revoked_at is null and g.expires_at > now() and g.approved_by is not null)
$$;

create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  business_id uuid references public.businesses(id) on delete set null,
  subject text not null check (char_length(subject) between 1 and 200),
  body text not null check (char_length(body) between 1 and 5000),
  status text not null default 'open' check (status in ('open', 'in_progress', 'waiting_user', 'resolved', 'closed')),
  app_version text,
  platform text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_support_tickets_status on public.support_tickets (status, created_at desc);
create trigger trg_support_tickets_touch before update on public.support_tickets
  for each row execute function app.touch_updated_at();

-- Integration error journal visible in the admin panel (spec §22).
create table public.integration_errors (
  id uuid primary key default gen_random_uuid(),
  integration text not null,
  business_id uuid references public.businesses(id) on delete set null,
  error_code text,
  message text not null,
  context jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index idx_integration_errors_time on public.integration_errors (integration, created_at desc);

grant execute on all functions in schema app to authenticated, service_role;
