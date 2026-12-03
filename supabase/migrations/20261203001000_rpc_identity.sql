-- NAILFLOW · 0010 · Identity & tenancy RPCs (stage 1).
-- Conventions: RPCs live in public (exposed via PostgREST), are SECURITY DEFINER only when they
-- must write tables the caller cannot write directly, always check auth.uid() and membership
-- themselves, pin search_path, and raise NF_* error codes.

create or replace function app.require_user() returns uuid
language plpgsql stable as $$
declare v uuid := auth.uid();
begin
  if v is null then perform app.raise_error('NF_NOT_AUTHENTICATED'); end if;
  return v;
end $$;

create or replace function app.slugify(p text) returns text
language sql immutable as $$
  select trim(both '-' from regexp_replace(lower(coalesce(p, '')), '[^a-z0-9]+', '-', 'g'))
$$;

------------------------------------------------------------------------------
-- create_business: master onboarding (spec §3.1). Creates tenant, settings, owner membership,
-- default working hours (Mon–Fri 09:00–18:00), server-side trial (decision A9).
------------------------------------------------------------------------------
create or replace function public.create_business(
  p_name text,
  p_type public.business_type default 'solo',
  p_country char(2) default 'PL',
  p_city text default null,
  p_currency char(3) default 'PLN',
  p_timezone text default 'Europe/Warsaw',
  p_locale public.app_locale default 'pl',
  p_display_name text default null,
  p_phone text default null
) returns public.businesses
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := app.require_user();
  v_business public.businesses;
  v_member_id uuid;
  v_trial_days int;
  v_slug text;
  v_display text;
begin
  if (select count(*) from public.businesses where owner_id = v_user and deleted_at is null) >= 3 then
    perform app.raise_error('NF_BUSINESS_LIMIT', 'An account can own at most 3 businesses');
  end if;
  if not app.is_valid_timezone(p_timezone) then
    perform app.raise_error('NF_INVALID_TIMEZONE');
  end if;
  if coalesce(trim(p_name), '') = '' then
    perform app.raise_error('NF_VALIDATION', 'Business name is required');
  end if;

  select coalesce((value)::text::int, 14) into v_trial_days from public.platform_settings where key = 'trial_days';
  v_trial_days := coalesce(v_trial_days, 14);

  v_slug := app.slugify(p_name);
  if char_length(v_slug) < 3 then v_slug := 'studio'; end if;
  v_slug := left(v_slug, 50) || '-' || lower(app.random_code(5));

  insert into public.businesses (owner_id, name, type, slug, country, city, currency, timezone, default_locale, phone, trial_ends_at)
  values (v_user, trim(p_name), p_type, v_slug, upper(p_country), nullif(trim(p_city), ''), upper(p_currency),
          p_timezone, p_locale, p_phone, now() + make_interval(days => v_trial_days))
  returning * into v_business;

  insert into public.business_settings (business_id) values (v_business.id);

  select coalesce(nullif(trim(p_display_name), ''), nullif(p.full_name, ''), trim(p_name))
    into v_display from public.profiles p where p.id = v_user;

  insert into public.business_members (business_id, user_id, role, display_name, joined_at)
  values (v_business.id, v_user, 'owner', coalesce(v_display, trim(p_name)), now())
  returning id into v_member_id;

  insert into public.working_hours (business_id, staff_member_id, weekday, start_time, end_time)
  select v_business.id, v_member_id, d, '09:00', '18:00' from generate_series(1, 5) d;

  insert into public.subscriptions (business_id, plan_code, status, store, trial_ends_at, revenuecat_app_user_id)
  values (v_business.id, 'trial', 'trialing', 'none', v_business.trial_ends_at, v_business.id::text);

  update public.profiles set active_role = 'master' where id = v_user;
  return v_business;
end $$;

------------------------------------------------------------------------------
-- set_active_role: switch UI role; master requires an active membership.
------------------------------------------------------------------------------
create or replace function public.set_active_role(p_role public.user_role_kind) returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := app.require_user();
  v_profile public.profiles;
begin
  if p_role = 'master' and not exists (select 1 from public.business_members where user_id = v_user and is_active) then
    perform app.raise_error('NF_NO_BUSINESS', 'Create a business first');
  end if;
  update public.profiles set active_role = p_role where id = v_user returning * into v_profile;
  return v_profile;
end $$;

------------------------------------------------------------------------------
-- get_my_context: one round-trip boot payload for the app.
------------------------------------------------------------------------------
create or replace function public.get_my_context() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'profile', (select to_jsonb(p) from public.profiles p where p.id = auth.uid()),
    'memberships', coalesce((
      select jsonb_agg(jsonb_build_object(
        'member_id', m.id, 'business_id', b.id, 'business_name', b.name, 'role', m.role,
        'currency', b.currency, 'timezone', b.timezone, 'type', b.type,
        'has_access', app.business_has_access(b.id),
        'subscription_status', s.status, 'plan_code', s.plan_code, 'trial_ends_at', s.trial_ends_at
      ) order by m.created_at)
      from public.business_members m
      join public.businesses b on b.id = m.business_id and b.deleted_at is null
      left join public.subscriptions s on s.business_id = b.id
      where m.user_id = auth.uid() and m.is_active
    ), '[]'::jsonb),
    'client_links', coalesce((
      select jsonb_agg(jsonb_build_object(
        'client_id', l.client_id, 'business_id', b.id, 'business_name', b.name,
        'avatar_path', b.avatar_path, 'currency', b.currency, 'timezone', b.timezone
      ) order by l.created_at)
      from public.client_business_links l
      join public.businesses b on b.id = l.business_id and b.deleted_at is null
      where l.user_id = auth.uid() and l.status = 'active'
    ), '[]'::jsonb),
    'is_platform_admin', app.is_platform_admin()
  )
$$;

------------------------------------------------------------------------------
-- record_my_consent: account-level or business-scoped consent given by the user in the app.
------------------------------------------------------------------------------
create or replace function public.record_my_consent(
  p_type public.consent_type, p_granted boolean, p_business_id uuid default null, p_document_version text default null
) returns public.consent_records
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := app.require_user();
  v_client uuid;
  v_row public.consent_records;
begin
  if p_business_id is not null then
    select l.client_id into v_client from public.client_business_links l
     where l.business_id = p_business_id and l.user_id = v_user and l.status = 'active';
    if v_client is null then perform app.raise_error('NF_NOT_LINKED'); end if;
  end if;
  insert into public.consent_records (user_id, client_id, business_id, consent_type, granted, source, document_version, recorded_by)
  values (v_user, v_client, p_business_id, p_type, p_granted, 'app', p_document_version, v_user)
  returning * into v_row;
  return v_row;
end $$;

revoke execute on function public.create_business(text, public.business_type, char, text, char, text, public.app_locale, text, text) from public, anon;
revoke execute on function public.set_active_role(public.user_role_kind) from public, anon;
revoke execute on function public.get_my_context() from public, anon;
revoke execute on function public.record_my_consent(public.consent_type, boolean, uuid, text) from public, anon;
grant execute on function public.create_business(text, public.business_type, char, text, char, text, public.app_locale, text, text) to authenticated;
grant execute on function public.set_active_role(public.user_role_kind) to authenticated;
grant execute on function public.get_my_context() to authenticated;
grant execute on function public.record_my_consent(public.consent_type, boolean, uuid, text) to authenticated;
grant execute on all functions in schema app to authenticated, service_role;
