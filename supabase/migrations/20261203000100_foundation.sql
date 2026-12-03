-- NAILFLOW · 0001 · Foundation: extensions, enums, helper schema, identity & tenancy core.
-- Identity: auth.users (Supabase Auth) is the single user table (see docs/DATABASE.md §users).

create extension if not exists btree_gist with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- Helper schema: not exposed through PostgREST.
create schema if not exists app;
grant usage on schema app to anon, authenticated, service_role;

-- Never expose new objects to anon by default; anything public goes through explicit RPC grants.
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from anon, public;

------------------------------------------------------------------------------
-- Enums
------------------------------------------------------------------------------
create type public.app_locale as enum ('ru', 'pl', 'en', 'uk');
create type public.user_role_kind as enum ('master', 'client');
create type public.business_type as enum ('solo', 'salon');
create type public.business_role as enum ('owner', 'admin', 'master', 'receptionist');

------------------------------------------------------------------------------
-- Generic helpers
------------------------------------------------------------------------------
create or replace function app.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Stable, typed domain errors: the app maps NF_* codes to localized messages.
create or replace function app.raise_error(code text, message text default null, detail jsonb default null)
returns void language plpgsql as $$
begin
  raise exception using
    errcode = 'P0001',
    message = code,
    detail = coalesce(message, code),
    hint = coalesce(detail::text, '{}');
end $$;

create or replace function app.random_code(len int default 8) returns text
language sql volatile as $$
  -- Unambiguous alphabet (no 0/O/1/I/L) for codes humans type or read aloud.
  select string_agg(substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + floor(random() * 31)::int, 1), '')
  from generate_series(1, len)
$$;

------------------------------------------------------------------------------
-- Platform configuration (admin-managed, read by everyone through RPC/RLS)
------------------------------------------------------------------------------
create table public.platform_settings (
  key text primary key,
  value jsonb not null,
  description text,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
create trigger trg_platform_settings_touch before update on public.platform_settings
  for each row execute function app.touch_updated_at();

insert into public.platform_settings (key, value, description) values
  ('trial_days', '14', 'Length of the server-side trial for new businesses'),
  ('default_currency', '"PLN"', 'Default business currency'),
  ('default_lapsed_days', '60', 'Default threshold for lapsed clients'),
  ('notification_retention_days', '395', 'How long notification logs are kept'),
  ('audit_retention_days', '730', 'How long audit logs are kept'),
  ('account_deletion_grace_days', '30', 'Grace period before hard-deleting an account');

create table public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'admin' check (role in ('admin', 'support', 'readonly')),
  created_at timestamptz not null default now()
);

create table public.subscription_plans (
  code text primary key check (code ~ '^[a-z][a-z0-9_]*$'),
  name text not null,
  description text,
  price_minor bigint not null default 0 check (price_minor >= 0),
  currency char(3) not null default 'EUR',
  billing_interval text not null default 'month' check (billing_interval in ('month', 'year')),
  max_staff int check (max_staff is null or max_staff > 0),
  price_per_extra_staff_minor bigint check (price_per_extra_staff_minor is null or price_per_extra_staff_minor >= 0),
  revenuecat_entitlement text,
  store_product_ids text[] not null default '{}',
  features jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trg_subscription_plans_touch before update on public.subscription_plans
  for each row execute function app.touch_updated_at();

insert into public.subscription_plans (code, name, price_minor, currency, max_staff, revenuecat_entitlement, store_product_ids, features, sort_order) values
  ('trial',  'Trial',  0,    'EUR', 1,    null,     '{}', '{"sms": true, "telegram": true, "marketing": true, "analytics": true, "ocr": true}', 0),
  ('solo',   'Solo',   999,  'EUR', 1,    'solo',   '{nailflow_solo_monthly}', '{"sms": true, "telegram": true, "marketing": false, "analytics": true, "ocr": false}', 1),
  ('pro',    'Pro',    1499, 'EUR', 1,    'pro',    '{nailflow_pro_monthly}', '{"sms": true, "telegram": true, "marketing": true, "analytics": true, "ocr": true}', 2),
  ('studio', 'Studio', 2999, 'EUR', 5,    'studio', '{nailflow_studio_monthly}', '{"sms": true, "telegram": true, "marketing": true, "analytics": true, "ocr": true, "team": true}', 3);
update public.subscription_plans set price_per_extra_staff_minor = 500 where code = 'studio';

create table public.app_versions (
  platform text primary key check (platform in ('ios', 'android')),
  min_supported_version text not null,
  latest_version text not null,
  store_url text,
  updated_at timestamptz not null default now()
);
insert into public.app_versions (platform, min_supported_version, latest_version) values
  ('ios', '0.1.0', '0.1.0'), ('android', '0.1.0', '0.1.0');

-- Remote overrides for bundled translations (spec §22/§23, decision A7).
create table public.translations (
  locale public.app_locale not null,
  key text not null,
  value text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  primary key (locale, key)
);

------------------------------------------------------------------------------
-- Profiles (1:1 with auth.users)
------------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '' check (char_length(full_name) <= 120),
  email text check (email is null or email = lower(email)),
  phone text check (phone is null or phone ~ '^\+[1-9][0-9]{6,14}$'),
  avatar_path text,
  locale public.app_locale not null default 'en',
  active_role public.user_role_kind,
  country char(2),
  timezone text not null default 'Europe/Warsaw',
  terms_accepted_at timestamptz,
  terms_version text,
  privacy_accepted_at timestamptz,
  privacy_version text,
  deletion_requested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trg_profiles_touch before update on public.profiles
  for each row execute function app.touch_updated_at();

-- Bootstrap a profile for every new auth user. Metadata comes from signUp(options.data).
create or replace function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_locale public.app_locale;
  v_role public.user_role_kind;
begin
  begin v_locale := (meta ->> 'locale')::public.app_locale; exception when others then v_locale := null; end;
  begin v_role := (meta ->> 'role')::public.user_role_kind; exception when others then v_role := null; end;
  insert into public.profiles (id, full_name, email, phone, locale, active_role, country, timezone,
                               terms_accepted_at, terms_version, privacy_accepted_at, privacy_version)
  values (
    new.id,
    left(coalesce(meta ->> 'full_name', ''), 120),
    lower(new.email),
    case when coalesce(new.phone, meta ->> 'phone') ~ '^\+[1-9][0-9]{6,14}$' then coalesce(new.phone, meta ->> 'phone') end,
    coalesce(v_locale, 'en'),
    v_role,
    upper(nullif(meta ->> 'country', ''))::char(2),
    coalesce(nullif(meta ->> 'timezone', ''), 'Europe/Warsaw'),
    case when (meta ->> 'terms_version') is not null then now() end,
    meta ->> 'terms_version',
    case when (meta ->> 'privacy_version') is not null then now() end,
    meta ->> 'privacy_version'
  )
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function app.handle_new_user();

create or replace function app.handle_user_email_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set email = lower(new.email) where id = new.id and email is distinct from lower(new.email);
  return new;
end $$;
create trigger on_auth_user_email_changed after update of email on auth.users
  for each row execute function app.handle_user_email_change();

------------------------------------------------------------------------------
-- Businesses (tenants)
------------------------------------------------------------------------------
create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete restrict,
  name text not null check (char_length(name) between 1 and 120),
  type public.business_type not null default 'solo',
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,62}$'),
  invite_code text not null unique default app.random_code(8),
  description text check (char_length(description) <= 2000),
  country char(2) not null default 'PL',
  city text,
  address text,
  district text,
  phone text check (phone is null or phone ~ '^\+[1-9][0-9]{6,14}$'),
  email text check (email is null or email = lower(email)),
  instagram text,
  currency char(3) not null default 'PLN' check (currency ~ '^[A-Z]{3}$'),
  timezone text not null default 'Europe/Warsaw',
  default_locale public.app_locale not null default 'pl',
  avatar_path text,
  cover_path text,
  is_public boolean not null default true,
  trial_ends_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_businesses_owner on public.businesses (owner_id);
create trigger trg_businesses_touch before update on public.businesses
  for each row execute function app.touch_updated_at();

-- IANA timezone validation (DST-correct arithmetic relies on it).
create or replace function app.is_valid_timezone(tz text) returns boolean
language sql stable as $$ select exists (select 1 from pg_timezone_names where name = tz) $$;
alter table public.businesses add constraint businesses_timezone_valid check (app.is_valid_timezone(timezone));

create table public.business_members (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  role public.business_role not null,
  display_name text not null check (char_length(display_name) between 1 and 120),
  color text not null default '#A995D8' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  is_active boolean not null default true,
  accepts_appointments boolean not null default true,
  invited_email text check (invited_email is null or invited_email = lower(invited_email)),
  invite_token text unique,
  invite_expires_at timestamptz,
  joined_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint business_members_user_or_invite check (user_id is not null or invite_token is not null)
);
create unique index uq_business_members_user on public.business_members (business_id, user_id) where user_id is not null;
create unique index uq_business_members_owner on public.business_members (business_id) where role = 'owner';
create index idx_business_members_user on public.business_members (user_id) where is_active;
create trigger trg_business_members_touch before update on public.business_members
  for each row execute function app.touch_updated_at();

create table public.business_settings (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  -- Online booking rules (spec §11.3)
  online_booking_enabled boolean not null default true,
  allow_new_clients boolean not null default true,
  min_lead_minutes int not null default 120 check (min_lead_minutes between 0 and 20160),
  max_horizon_days int not null default 60 check (max_horizon_days between 1 and 365),
  slot_step_minutes int not null default 15 check (slot_step_minutes in (5, 10, 15, 20, 30, 60)),
  buffer_minutes int not null default 0 check (buffer_minutes between 0 and 120),
  cancellation_window_hours int not null default 24 check (cancellation_window_hours between 0 and 168),
  allow_client_cancel boolean not null default true,
  allow_client_self_reschedule boolean not null default false,
  -- Retention (spec §9)
  lapsed_after_days int not null default 60 check (lapsed_after_days between 14 and 730),
  time_to_book_factor numeric(4,2) not null default 1.10 check (time_to_book_factor between 1.0 and 3.0),
  -- Reminders (spec §10.3)
  reminder_day_before_enabled boolean not null default true,
  reminder_day_before_time time not null default '10:00',
  reminder_extra_hours int check (reminder_extra_hours in (2, 3, 6, 12)),
  channel_push_enabled boolean not null default true,
  channel_telegram_enabled boolean not null default true,
  channel_sms_enabled boolean not null default false,
  quiet_hours_start time not null default '21:00',
  quiet_hours_end time not null default '09:00',
  sms_sender_name text check (sms_sender_name is null or sms_sender_name ~ '^[A-Za-z0-9 .-]{1,11}$'),
  -- Morning summary (spec §10.7)
  morning_summary_enabled boolean not null default true,
  morning_summary_time time not null default '08:00',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trg_business_settings_touch before update on public.business_settings
  for each row execute function app.touch_updated_at();

------------------------------------------------------------------------------
-- Authorization helpers (SECURITY DEFINER to avoid RLS recursion; STABLE for planner caching)
------------------------------------------------------------------------------
create or replace function app.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid())
$$;

create or replace function app.is_member(p_business_id uuid, p_roles public.business_role[] default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.business_members m
    join public.businesses b on b.id = m.business_id and b.deleted_at is null
    where m.business_id = p_business_id
      and m.user_id = auth.uid()
      and m.is_active
      and (p_roles is null or m.role = any (p_roles))
  )
$$;

create or replace function app.is_manager(p_business_id uuid) returns boolean
language sql stable as $$ select app.is_member(p_business_id, array['owner', 'admin']::public.business_role[]) $$;

create or replace function app.my_member_id(p_business_id uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select m.id from public.business_members m
  where m.business_id = p_business_id and m.user_id = auth.uid() and m.is_active
$$;

create or replace function app.my_role(p_business_id uuid) returns public.business_role
language sql stable security definer set search_path = '' as $$
  select m.role from public.business_members m
  where m.business_id = p_business_id and m.user_id = auth.uid() and m.is_active
$$;

create or replace function app.my_business_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.business_id from public.business_members m where m.user_id = auth.uid() and m.is_active
$$;

grant execute on all functions in schema app to authenticated, service_role;
