-- NAILFLOW · 1300 · Billing mode: a free testing mode with all money flows prepared but switched off.
--
-- platform_settings.billing_mode:
--   'free' (default) — no store, RevenueCat, Stripe or Cloudflare accounts are needed:
--       * every business has full access (all plan features, Studio seat limit), no paywall;
--       * Academy lessons are free for professionals (entitlement source 'free_access'),
--         no purchase intents, no sales/commission ledger rows, no payouts;
--       * Academy videos are stored in the private Supabase Storage bucket 'academy-videos'.
--   'live' — subscriptions (RevenueCat), Academy store purchases (StoreKit 2 / Play Billing),
--       Stripe Connect payouts and Cloudflare Stream, exactly as built in migrations 0700/1100.
-- Switching is done once by the platform owner with app.enable_live_billing(), which also gives every
-- existing business a fresh trial so nobody is locked out at the moment billing starts.

insert into public.platform_settings (key, value, description) values
  ('billing_mode', '"free"', 'free = testing without payments (all access, free Academy); live = subscriptions and Academy purchases'),
  ('academy_video_provider', '"supabase_storage"', 'supabase_storage (free testing) or cloudflare_stream (production)')
on conflict (key) do nothing;

create or replace function app.billing_live() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select value #>> '{}' from public.platform_settings where key = 'billing_mode'), 'free') = 'live'
$$;

-- Public, non-secret app configuration (read before sign-in too).
create or replace function public.get_app_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'billing_mode', case when app.billing_live() then 'live' else 'free' end,
    'academy_video_provider', coalesce((select value #>> '{}' from public.platform_settings where key = 'academy_video_provider'), 'supabase_storage'),
    'trial_days', app.setting_int('trial_days', 14)
  )
$$;
grant execute on function public.get_app_config() to anon, authenticated;

------------------------------------------------------------------------------
-- Entitlements: in free mode every business has full access.
------------------------------------------------------------------------------
create or replace function app.business_has_access(p_business_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (not app.billing_live() and exists (select 1 from public.businesses b where b.id = p_business_id))
    or exists (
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
  select app.business_has_access(p_business_id) and (
    not app.billing_live()
    or coalesce((
      select (p.features ->> p_feature)::boolean
      from public.subscriptions s join public.subscription_plans p on p.code = s.plan_code
      where s.business_id = p_business_id
    ), false)
  )
$$;

create or replace function app.business_staff_limit(p_business_id uuid) returns int
language sql stable security definer set search_path = '' as $$
  select case
    when not app.billing_live() then coalesce((select max(max_staff) from public.subscription_plans where is_active), 5)
    else (select coalesce(p.max_staff, 1) + coalesce(s.extra_staff_seats, 0)
          from public.subscriptions s join public.subscription_plans p on p.code = s.plan_code
          where s.business_id = p_business_id)
  end
$$;

-- Platform owner only (service role / SQL console): start charging. Every business that has no paid
-- subscription gets a fresh trial from today, so the switch never locks anyone out.
create or replace function app.enable_live_billing() returns int
language plpgsql security definer set search_path = '' as $$
declare v_days int := app.setting_int('trial_days', 14); v_n int;
begin
  update public.platform_settings set value = '"live"' where key = 'billing_mode';
  update public.subscriptions set status = 'trialing', plan_code = 'trial', trial_ends_at = now() + make_interval(days => v_days)
   where status in ('trialing', 'expired') and coalesce(trial_ends_at, '-infinity') < now() + make_interval(days => v_days);
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke execute on function app.enable_live_billing() from public, anon, authenticated;

------------------------------------------------------------------------------
-- Academy without money
------------------------------------------------------------------------------
alter table public.academy_entitlements drop constraint academy_entitlements_source_check;
alter table public.academy_entitlements add constraint academy_entitlements_source_check
  check (source in ('purchase', 'creator_own', 'admin_grant', 'free_access'));

-- Payment rows can never be created while billing is off (defence in depth for every code path).
create or replace function app.require_live_billing() returns trigger
language plpgsql as $$
begin
  if not app.billing_live() then perform app.raise_error('NF_BILLING_DISABLED'); end if;
  return new;
end $$;
create trigger trg_academy_intents_billing before insert on public.academy_purchase_intents
  for each row execute function app.require_live_billing();
create trigger trg_academy_payouts_billing before insert on public.academy_payouts
  for each row execute function app.require_live_billing();

-- Same as 1100, but in free mode the answer is an explicit «billing is off» before any other check.
create or replace function public.academy_create_purchase_intent(p_course_id uuid, p_store public.academy_store)
returns public.academy_purchase_intents
language plpgsql security definer set search_path = '' as $$
declare
  c public.academy_courses;
  t public.academy_price_tiers;
  v public.academy_purchase_intents;
begin
  perform app.require_user();
  if not app.billing_live() then perform app.raise_error('NF_BILLING_DISABLED', 'Lessons are free in testing mode: use academy_claim_free'); end if;
  if not app.is_professional() then perform app.raise_error('NF_ACADEMY_PRO_ONLY'); end if;
  select * into c from public.academy_courses where id = p_course_id;
  if c.id is null or c.published_version_id is null or c.archived_at is not null
     or not exists (select 1 from public.academy_creators cr where cr.id = c.creator_id and cr.status = 'active') then
    perform app.raise_error('NF_NOT_FOUND');
  end if;
  if c.creator_id = app.my_creator_id() then perform app.raise_error('NF_ACADEMY_OWN_COURSE'); end if;
  if app.has_academy_entitlement(c.id) then perform app.raise_error('NF_ACADEMY_ALREADY_OWNED'); end if;
  select * into t from public.academy_price_tiers where code = c.price_tier_code and is_active;
  if t.code is null then perform app.raise_error('NF_ACADEMY_INCOMPLETE'); end if;
  insert into public.academy_purchase_intents (user_id, course_id, store, product_id)
  values (auth.uid(), c.id, p_store, case p_store when 'app_store' then t.app_store_product_id else t.play_store_product_id end)
  returning * into v;
  return v;
end $$;

-- Free mode: a professional adds a published lesson to their library without payment.
create or replace function public.academy_claim_free(p_course_id uuid) returns public.academy_entitlements
language plpgsql security definer set search_path = '' as $$
declare c public.academy_courses; e public.academy_entitlements;
begin
  perform app.require_user();
  if app.billing_live() then perform app.raise_error('NF_BILLING_DISABLED', 'Lessons are sold through the store'); end if;
  if not app.is_professional() then perform app.raise_error('NF_ACADEMY_PRO_ONLY'); end if;
  select * into c from public.academy_courses where id = p_course_id;
  if c.id is null or not app.academy_course_listed(c.id) then perform app.raise_error('NF_NOT_FOUND'); end if;
  if c.creator_id = app.my_creator_id() then perform app.raise_error('NF_ACADEMY_OWN_COURSE'); end if;
  if app.has_academy_entitlement(c.id) then perform app.raise_error('NF_ACADEMY_ALREADY_OWNED'); end if;
  insert into public.academy_entitlements (user_id, course_id, source) values (auth.uid(), c.id, 'free_access') returning * into e;
  return e;
end $$;

-- Submission: a price tier is required only when lessons are sold.
create or replace function public.academy_submit_for_review(p_course_id uuid, p_change_summary text default null)
returns public.academy_course_versions
language plpgsql security definer set search_path = '' as $$
declare
  c public.academy_courses;
  cr public.academy_creators;
  v_asset public.academy_course_assets;
  v_version public.academy_course_versions;
  v_no int;
begin
  perform app.require_user();
  select * into c from public.academy_courses where id = p_course_id for update;
  select * into cr from public.academy_creators where id = c.creator_id;
  if c.id is null or cr.user_id is distinct from auth.uid() then perform app.raise_error('NF_NOT_FOUND'); end if;
  if cr.status <> 'active' then perform app.raise_error('NF_ACADEMY_CREATOR_BLOCKED'); end if;
  if cr.terms_accepted_at is null then perform app.raise_error('NF_ACADEMY_TERMS_REQUIRED'); end if;
  if c.status not in ('draft', 'rejected', 'published') then perform app.raise_error('NF_INVALID_STATUS_TRANSITION'); end if;
  if c.rights_confirmed_at is null then perform app.raise_error('NF_ACADEMY_RIGHTS_REQUIRED'); end if;
  if c.cover_path is null or c.category_id is null or (c.price_tier_code is null and app.billing_live()) then
    perform app.raise_error('NF_ACADEMY_INCOMPLETE', 'Cover, category and price are required');
  end if;
  select * into v_asset from public.academy_course_assets
   where course_id = c.id and kind = 'video' and status = 'ready' order by created_at desc limit 1;
  if v_asset.id is null then perform app.raise_error('NF_ACADEMY_VIDEO_NOT_READY'); end if;

  select coalesce(max(version_no), 0) + 1 into v_no from public.academy_course_versions where course_id = c.id;
  insert into public.academy_course_versions (course_id, version_no, title, description, program, video_asset_id, duration_seconds, change_summary, status, submitted_at)
  values (c.id, v_no, c.title, c.description, c.program, v_asset.id, v_asset.duration_seconds, p_change_summary, 'under_review', now())
  returning * into v_version;
  insert into public.academy_course_materials (course_id, version_id, name, note, sort_order)
  select course_id, v_version.id, name, note, sort_order from public.academy_course_materials where course_id = c.id and version_id is null;

  perform set_config('nailflow.academy_rpc', 'on', true);
  update public.academy_courses set status = 'under_review', draft_version_id = v_version.id where id = c.id;
  perform set_config('nailflow.academy_rpc', 'off', true);
  insert into public.academy_moderation (course_id, version_id, creator_id, action, actor_id) values (c.id, v_version.id, cr.id, 'submitted', auth.uid());
  return v_version;
end $$;

------------------------------------------------------------------------------
-- Academy video in Supabase Storage (free testing provider). Path: <course_id>/<file>
------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('academy-videos', 'academy-videos', false, null, array['video/mp4', 'video/quicktime'])
on conflict (id) do nothing;

create or replace function app.academy_storage_course_owner(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.academy_courses c
                 where c.id = app.try_uuid((storage.foldername(p_name))[1]) and c.creator_id = app.my_creator_id())
$$;
create or replace function app.academy_storage_can_watch(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.academy_storage_course_owner(p_name) or app.is_platform_admin()
      or app.has_academy_entitlement(app.try_uuid((storage.foldername(p_name))[1]))
$$;

create policy "academy-videos read" on storage.objects for select to authenticated
  using (bucket_id = 'academy-videos' and app.academy_storage_can_watch(name));
create policy "academy-videos upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'academy-videos' and app.academy_storage_course_owner(name));
create policy "academy-videos delete" on storage.objects for delete to authenticated
  using (bucket_id = 'academy-videos' and app.academy_storage_course_owner(name));

-- After the upload finishes, the creator registers the file as the lesson video.
create or replace function public.academy_register_storage_video(p_course_id uuid, p_path text, p_duration_seconds int)
returns public.academy_course_assets
language plpgsql security definer set search_path = '' as $$
declare v public.academy_course_assets; v_size bigint;
begin
  perform app.require_user();
  if coalesce((select value #>> '{}' from public.platform_settings where key = 'academy_video_provider'), 'supabase_storage') <> 'supabase_storage' then
    perform app.raise_error('NF_VALIDATION', 'Videos are uploaded to the streaming provider');
  end if;
  if not exists (select 1 from public.academy_courses where id = p_course_id and creator_id = app.my_creator_id()) then
    perform app.raise_error('NF_NOT_FOUND');
  end if;
  if (storage.foldername(p_path))[1] is distinct from p_course_id::text then perform app.raise_error('NF_VALIDATION', 'Wrong path'); end if;
  if p_duration_seconds is null or p_duration_seconds <= 0 then perform app.raise_error('NF_VALIDATION', 'Duration is required'); end if;
  select (metadata ->> 'size')::bigint into v_size from storage.objects where bucket_id = 'academy-videos' and name = p_path;
  if not found then perform app.raise_error('NF_ACADEMY_VIDEO_NOT_READY', 'File is not uploaded'); end if;
  insert into public.academy_course_assets (course_id, kind, provider, provider_asset_id, status, duration_seconds, size_bytes)
  values (p_course_id, 'video', 'supabase_storage', p_path, 'ready', p_duration_seconds, v_size)
  on conflict (provider_asset_id) do update set status = 'ready', duration_seconds = excluded.duration_seconds, size_bytes = excluded.size_bytes
  returning * into v;
  return v;
end $$;

grant execute on function public.academy_claim_free(uuid), public.academy_register_storage_video(uuid, text, int),
  public.academy_submit_for_review(uuid, text) to authenticated;
