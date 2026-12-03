-- NAILFLOW · 0011 · ACADEMY — pay-per-video marketplace (spec §32, docs/ACADEMY.md).
-- Separate commercial module: its own ledgers, never mixed with PRO subscriptions or client payments.

create type public.academy_course_status as enum ('draft', 'uploading', 'processing', 'under_review', 'published', 'rejected', 'archived');
create type public.academy_level as enum ('beginner', 'intermediate', 'advanced');
create type public.academy_creator_status as enum ('active', 'suspended', 'banned');
create type public.academy_store as enum ('app_store', 'play_store');
create type public.academy_asset_status as enum ('awaiting_upload', 'uploading', 'processing', 'ready', 'errored');
create type public.academy_sale_status as enum ('pending', 'available', 'reversed');
create type public.academy_payout_status as enum ('requested', 'processing', 'paid', 'failed', 'cancelled');
create type public.academy_report_status as enum ('open', 'in_review', 'resolved', 'rejected');

insert into public.platform_settings (key, value, description) values
  ('academy_creator_share_bps', '8000', 'Creator share of the distributable amount, basis points'),
  ('academy_hold_days', '45', 'Days earnings stay pending (store payout delay + refund window)'),
  ('academy_min_payout_minor', '5000', 'Minimum payout in minor units of the balance currency'),
  ('academy_store_fee_bps', '{"app_store": 1500, "play_store": 1500}', 'Store commission estimate (Small Business Program)'),
  ('academy_settlement_currency', '"EUR"', 'Currency of creator balances');

------------------------------------------------------------------------------
-- Access helpers
------------------------------------------------------------------------------
-- "Professional account" (decision AC8): any business membership, regardless of subscription state.
create or replace function app.is_professional() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.business_members m where m.user_id = auth.uid())
$$;

-- array_to_string is STABLE in Postgres; tags are plain text so joining is deterministic.
create or replace function app.immutable_join(p text[]) returns text
language sql immutable parallel safe as $$ select coalesce(array_to_string(p, ' '), '') $$;

create or replace function app.setting_int(p_key text, p_default int) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce((select (value #>> '{}')::int from public.platform_settings where key = p_key), p_default)
$$;

------------------------------------------------------------------------------
-- Catalog configuration (admin)
------------------------------------------------------------------------------
create table public.academy_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,60}$'),
  names jsonb not null check (names ? 'en'),
  icon text,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trg_academy_categories_touch before update on public.academy_categories for each row execute function app.touch_updated_at();

insert into public.academy_categories (slug, names, sort_order) values
  ('e-file-manicure', '{"ru":"Аппаратный маникюр","pl":"Manicure frezarkowy","en":"E-file manicure","uk":"Апаратний манікюр"}', 1),
  ('combined-manicure', '{"ru":"Комбинированный маникюр","pl":"Manicure kombinowany","en":"Combined manicure","uk":"Комбінований манікюр"}', 2),
  ('classic-manicure', '{"ru":"Классический маникюр","pl":"Manicure klasyczny","en":"Classic manicure","uk":"Класичний манікюр"}', 3),
  ('extensions', '{"ru":"Наращивание","pl":"Przedłużanie","en":"Extensions","uk":"Нарощування"}', 4),
  ('sculpting', '{"ru":"Моделирование ногтей","pl":"Modelowanie paznokci","en":"Nail sculpting","uk":"Моделювання нігтів"}', 5),
  ('french', '{"ru":"Французский маникюр","pl":"Manicure francuski","en":"French manicure","uk":"Французький манікюр"}', 6),
  ('nail-art', '{"ru":"Nail Art","pl":"Nail Art","en":"Nail Art","uk":"Nail Art"}', 7),
  ('nail-design', '{"ru":"Дизайн ногтей","pl":"Zdobienia paznokci","en":"Nail design","uk":"Дизайн нігтів"}', 8),
  ('gel', '{"ru":"Работа с гелем","pl":"Praca z żelem","en":"Working with gel","uk":"Робота з гелем"}', 9),
  ('strengthening', '{"ru":"Укрепление","pl":"Wzmocnienie","en":"Strengthening","uk":"Зміцнення"}', 10),
  ('pedicure', '{"ru":"Педикюр","pl":"Pedicure","en":"Pedicure","uk":"Педикюр"}', 11),
  ('materials', '{"ru":"Работа с материалами","pl":"Praca z materiałami","en":"Materials","uk":"Робота з матеріалами"}', 12),
  ('fixing-mistakes', '{"ru":"Исправление ошибок","pl":"Naprawa błędów","en":"Fixing mistakes","uk":"Виправлення помилок"}', 13),
  ('workspace', '{"ru":"Организация рабочего места","pl":"Organizacja stanowiska","en":"Workspace setup","uk":"Організація робочого місця"}', 14),
  ('business', '{"ru":"Бизнес мастера","pl":"Biznes stylistki","en":"Nail business","uk":"Бізнес майстра"}', 15),
  ('client-relations', '{"ru":"Работа с клиентами","pl":"Praca z klientkami","en":"Working with clients","uk":"Робота з клієнтами"}', 16);

-- Store price points (decision AC1/AC10). Reference price in USD cents; stores localize per storefront.
create table public.academy_price_tiers (
  code text primary key check (code ~ '^tier_[0-9]+$'),
  reference_price_minor int not null check (reference_price_minor > 0),
  reference_currency char(3) not null default 'USD',
  app_store_product_id text not null unique,
  play_store_product_id text not null unique,
  is_active boolean not null default true,
  sort_order int not null default 0
);
insert into public.academy_price_tiers (code, reference_price_minor, app_store_product_id, play_store_product_id, sort_order)
select 'tier_' || p, p, 'academy_tier_' || p, 'academy_tier_' || p, row_number() over (order by p)
from unnest(array[299, 499, 699, 999, 1499, 1999, 2999, 4999]) p;

------------------------------------------------------------------------------
-- Creators & content
------------------------------------------------------------------------------
create table public.academy_creators (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 80),
  bio text check (char_length(bio) <= 2000),
  avatar_path text,
  status public.academy_creator_status not null default 'active',
  status_reason text,
  terms_version text,
  terms_accepted_at timestamptz,
  rating_avg numeric(3,2),
  rating_count int not null default 0,
  sales_count int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trg_academy_creators_touch before update on public.academy_creators for each row execute function app.touch_updated_at();

create or replace function app.my_creator_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.academy_creators where user_id = auth.uid()
$$;

create table public.academy_courses (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.academy_creators(id) on delete restrict,
  category_id uuid references public.academy_categories(id) on delete set null,
  status public.academy_course_status not null default 'draft',
  price_tier_code text references public.academy_price_tiers(code),
  language public.app_locale not null default 'ru',
  level public.academy_level not null default 'beginner',
  -- Editable draft fields (copied into a version on submission)
  title text not null check (char_length(title) between 3 and 120),
  description text check (char_length(description) <= 5000),
  program jsonb not null default '[]'::jsonb, -- [{title, start_seconds}]
  tags text[] not null default '{}' check (cardinality(tags) <= 15),
  cover_path text,
  show_purchase_count boolean not null default true,
  rights_confirmed_at timestamptz,
  -- Live state
  published_version_id uuid,
  draft_version_id uuid,
  duration_seconds int,
  rating_avg numeric(3,2),
  rating_count int not null default 0,
  purchase_count int not null default 0,
  published_at timestamptz,
  archived_at timestamptz,
  search tsvector generated always as (
    to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(description, '') || ' ' || app.immutable_join(tags))
  ) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_academy_courses_creator on public.academy_courses (creator_id);
create index idx_academy_courses_catalog on public.academy_courses (category_id, published_at desc) where published_version_id is not null and archived_at is null;
create index idx_academy_courses_search on public.academy_courses using gin (search);
create trigger trg_academy_courses_touch before update on public.academy_courses for each row execute function app.touch_updated_at();

create table public.academy_course_versions (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.academy_courses(id) on delete cascade,
  version_no int not null,
  title text not null,
  description text,
  program jsonb not null default '[]'::jsonb,
  video_asset_id uuid,
  preview_asset_id uuid,
  duration_seconds int,
  change_summary text check (char_length(change_summary) <= 1000),
  status text not null default 'draft' check (status in ('draft', 'under_review', 'approved', 'rejected', 'superseded')),
  submitted_at timestamptz,
  reviewed_at timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  unique (course_id, version_no)
);
alter table public.academy_courses
  add constraint academy_courses_published_version_fk foreign key (published_version_id) references public.academy_course_versions(id) on delete set null,
  add constraint academy_courses_draft_version_fk foreign key (draft_version_id) references public.academy_course_versions(id) on delete set null;

create table public.academy_course_assets (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.academy_courses(id) on delete cascade,
  kind text not null check (kind in ('video', 'preview', 'subtitle')),
  provider text not null default 'cloudflare_stream',
  provider_asset_id text unique,
  upload_url_expires_at timestamptz,
  status public.academy_asset_status not null default 'awaiting_upload',
  duration_seconds int check (duration_seconds is null or duration_seconds > 0),
  size_bytes bigint,
  language public.app_locale, -- subtitles
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_academy_assets_course on public.academy_course_assets (course_id);
create trigger trg_academy_assets_touch before update on public.academy_course_assets for each row execute function app.touch_updated_at();
alter table public.academy_course_versions
  add constraint academy_versions_video_fk foreign key (video_asset_id) references public.academy_course_assets(id) on delete set null,
  add constraint academy_versions_preview_fk foreign key (preview_asset_id) references public.academy_course_assets(id) on delete set null;

create table public.academy_course_materials (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.academy_courses(id) on delete cascade,
  version_id uuid references public.academy_course_versions(id) on delete cascade, -- null = current draft
  name text not null check (char_length(name) between 1 and 200),
  note text check (char_length(note) <= 300),
  sort_order int not null default 0
);
create index idx_academy_materials_course on public.academy_course_materials (course_id, version_id);

------------------------------------------------------------------------------
-- Purchases & entitlements
------------------------------------------------------------------------------
create table public.academy_purchase_intents (
  id uuid primary key default gen_random_uuid(), -- sent to the store as appAccountToken / obfuscatedProfileId
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid not null references public.academy_courses(id) on delete cascade,
  store public.academy_store not null,
  product_id text not null,
  status text not null default 'pending' check (status in ('pending', 'completed', 'expired', 'failed')),
  expires_at timestamptz not null default now() + interval '24 hours',
  created_at timestamptz not null default now()
);
create index idx_academy_intents_user on public.academy_purchase_intents (user_id, created_at desc);

create table public.academy_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  course_id uuid not null references public.academy_courses(id) on delete restrict,
  version_id uuid references public.academy_course_versions(id) on delete set null,
  intent_id uuid unique references public.academy_purchase_intents(id) on delete set null,
  store public.academy_store not null,
  product_id text not null,
  store_transaction_id text not null,
  original_transaction_id text,
  storefront text, -- e.g. POL
  price_minor bigint not null check (price_minor >= 0),
  currency char(3) not null,
  status text not null default 'completed' check (status in ('completed', 'refunded', 'revoked')),
  purchased_at timestamptz not null,
  verified_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (store, store_transaction_id) -- protection against double crediting
);
create index idx_academy_purchases_user on public.academy_purchases (user_id, purchased_at desc);
create index idx_academy_purchases_course on public.academy_purchases (course_id);

create table public.academy_entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid not null references public.academy_courses(id) on delete cascade,
  purchase_id uuid references public.academy_purchases(id) on delete set null,
  source text not null check (source in ('purchase', 'creator_own', 'admin_grant')),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoke_reason text
);
create unique index uq_academy_entitlement_active on public.academy_entitlements (user_id, course_id) where revoked_at is null;

create or replace function app.has_academy_entitlement(p_course_id uuid, p_user uuid default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.academy_entitlements e
                 where e.course_id = p_course_id and e.user_id = coalesce(p_user, auth.uid()) and e.revoked_at is null)
$$;

create table public.academy_watch_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid not null references public.academy_courses(id) on delete cascade,
  version_id uuid references public.academy_course_versions(id) on delete set null,
  position_seconds int not null default 0 check (position_seconds >= 0),
  duration_seconds int check (duration_seconds is null or duration_seconds > 0),
  completed boolean not null default false,
  watch_count int not null default 1,
  last_watched_at timestamptz not null default now(),
  primary key (user_id, course_id)
);

------------------------------------------------------------------------------
-- Reviews, reports, moderation
------------------------------------------------------------------------------
create table public.academy_reviews (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.academy_courses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  author_name text not null,
  rating smallint not null check (rating between 1 and 5),
  body text check (char_length(body) <= 2000),
  status text not null default 'published' check (status in ('published', 'hidden', 'removed')),
  creator_reply text check (char_length(creator_reply) <= 1000),
  creator_replied_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (course_id, user_id)
);
create index idx_academy_reviews_course on public.academy_reviews (course_id, created_at desc) where status = 'published';
create trigger trg_academy_reviews_touch before update on public.academy_reviews for each row execute function app.touch_updated_at();

create table public.academy_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  target_type text not null check (target_type in ('course', 'review', 'creator')),
  target_id uuid not null,
  reason text not null check (reason in ('copyright', 'inappropriate', 'misleading', 'technical', 'spam', 'other')),
  body text check (char_length(body) <= 2000),
  status public.academy_report_status not null default 'open',
  resolution text,
  handled_by uuid references auth.users(id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (reporter_id, target_type, target_id)
);
create index idx_academy_reports_open on public.academy_reports (status, created_at) where status in ('open', 'in_review');

create table public.academy_moderation (
  id uuid primary key default gen_random_uuid(),
  course_id uuid references public.academy_courses(id) on delete cascade,
  version_id uuid references public.academy_course_versions(id) on delete set null,
  creator_id uuid references public.academy_creators(id) on delete cascade,
  action text not null check (action in ('submitted', 'approved', 'rejected', 'changes_requested', 'unpublished', 'removed', 'creator_suspended', 'creator_banned', 'creator_restored')),
  actor_id uuid references auth.users(id) on delete set null,
  reason text,
  created_at timestamptz not null default now()
);
create index idx_academy_moderation_course on public.academy_moderation (course_id, created_at desc);

------------------------------------------------------------------------------
-- Money: sales, commissions, balances, payouts, refunds (decision AC5/AC6)
------------------------------------------------------------------------------
create table public.academy_sales (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null unique references public.academy_purchases(id) on delete restrict,
  course_id uuid not null references public.academy_courses(id) on delete restrict,
  creator_id uuid not null references public.academy_creators(id) on delete restrict,
  buyer_id uuid not null references auth.users(id) on delete restrict, -- hidden from creators (column privileges)
  store public.academy_store not null,
  gross_minor bigint not null check (gross_minor >= 0),
  tax_minor bigint not null default 0 check (tax_minor >= 0),
  store_fee_minor bigint not null check (store_fee_minor >= 0),
  distributable_minor bigint not null check (distributable_minor >= 0),
  currency char(3) not null,
  status public.academy_sale_status not null default 'pending',
  available_at timestamptz not null,
  sold_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint academy_sales_math check (distributable_minor = gross_minor - tax_minor - store_fee_minor)
);
create index idx_academy_sales_creator on public.academy_sales (creator_id, sold_at desc);
create index idx_academy_sales_maturing on public.academy_sales (available_at) where status = 'pending';

create table public.academy_commissions (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.academy_sales(id) on delete restrict,
  creator_id uuid not null references public.academy_creators(id) on delete restrict,
  kind text not null check (kind in ('sale', 'refund_reversal')),
  creator_share_bps int not null check (creator_share_bps between 0 and 10000),
  creator_amount_minor bigint not null,
  platform_amount_minor bigint not null,
  currency char(3) not null,
  created_at timestamptz not null default now(),
  unique (sale_id, kind)
);
create index idx_academy_commissions_creator on public.academy_commissions (creator_id, created_at desc);

create table public.academy_creator_balances (
  creator_id uuid not null references public.academy_creators(id) on delete restrict,
  currency char(3) not null,
  pending_minor bigint not null default 0,
  available_minor bigint not null default 0, -- may be negative after refunds (offset against future earnings)
  reserved_minor bigint not null default 0 check (reserved_minor >= 0), -- requested, not yet paid
  paid_out_minor bigint not null default 0 check (paid_out_minor >= 0),
  updated_at timestamptz not null default now(),
  primary key (creator_id, currency)
);

create table public.academy_payout_accounts (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null unique references public.academy_creators(id) on delete cascade,
  provider text not null default 'stripe_connect',
  provider_account_id text unique,
  status text not null default 'pending_verification' check (status in ('pending_verification', 'verified', 'restricted', 'disabled')),
  payouts_enabled boolean not null default false,
  -- DAC7 seller data (decision AC6). Visible to the creator and platform admins only.
  seller_type text check (seller_type in ('individual', 'entity')),
  legal_name text,
  date_of_birth date,
  tax_id text,
  vat_number text,
  address jsonb,
  country char(2),
  payout_currency char(3) not null default 'EUR',
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trg_academy_payout_accounts_touch before update on public.academy_payout_accounts for each row execute function app.touch_updated_at();

create table public.academy_payouts (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.academy_creators(id) on delete restrict,
  payout_account_id uuid not null references public.academy_payout_accounts(id) on delete restrict,
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null,
  status public.academy_payout_status not null default 'requested',
  provider_payout_id text unique,
  failure_reason text,
  requested_at timestamptz not null default now(),
  paid_at timestamptz,
  updated_at timestamptz not null default now()
);
create index idx_academy_payouts_creator on public.academy_payouts (creator_id, requested_at desc);
create trigger trg_academy_payouts_touch before update on public.academy_payouts for each row execute function app.touch_updated_at();

create table public.academy_refunds (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null unique references public.academy_purchases(id) on delete restrict,
  sale_id uuid references public.academy_sales(id) on delete restrict,
  store_notification_id text unique,
  amount_minor bigint not null check (amount_minor >= 0),
  currency char(3) not null,
  reason text,
  refunded_at timestamptz not null,
  created_at timestamptz not null default now()
);

------------------------------------------------------------------------------
-- Course protection: status & live fields change only through RPCs (or service role / admin)
------------------------------------------------------------------------------
create or replace function app.academy_courses_protect() returns trigger
language plpgsql as $$
begin
  if auth.uid() is null or app.is_platform_admin() or current_setting('nailflow.academy_rpc', true) = 'on' then
    return new;
  end if;
  if new.status is distinct from old.status or new.published_version_id is distinct from old.published_version_id
     or new.creator_id is distinct from old.creator_id or new.rating_avg is distinct from old.rating_avg
     or new.rating_count is distinct from old.rating_count or new.purchase_count is distinct from old.purchase_count
     or new.published_at is distinct from old.published_at or new.draft_version_id is distinct from old.draft_version_id
     or new.duration_seconds is distinct from old.duration_seconds then
    perform app.raise_error('NF_FORBIDDEN', 'Use Creator Studio actions to change publication state');
  end if;
  if old.status in ('under_review') then
    perform app.raise_error('NF_ACADEMY_UNDER_REVIEW', 'A lesson under review cannot be edited');
  end if;
  -- Price may change only within active tiers (FK) — nothing else to check here.
  return new;
end $$;
create trigger trg_academy_courses_protect before update on public.academy_courses
  for each row execute function app.academy_courses_protect();

create or replace function app.academy_courses_insert_guard() returns trigger
language plpgsql as $$
begin
  if auth.uid() is not null and not app.is_platform_admin() then
    new.status := 'draft';
    new.published_version_id := null;
    new.draft_version_id := null;
    new.rating_avg := null; new.rating_count := 0; new.purchase_count := 0; new.published_at := null;
  end if;
  return new;
end $$;
create trigger trg_academy_courses_insert before insert on public.academy_courses
  for each row execute function app.academy_courses_insert_guard();

create or replace function app.academy_creators_protect() returns trigger
language plpgsql as $$
begin
  if auth.uid() is not null and not app.is_platform_admin() and coalesce(current_setting('nailflow.academy_rpc', true), '') <> 'on' then
    new.status := old.status; new.status_reason := old.status_reason;
    new.rating_avg := old.rating_avg; new.rating_count := old.rating_count; new.sales_count := old.sales_count;
    new.user_id := old.user_id;
  end if;
  return new;
end $$;
create trigger trg_academy_creators_protect before update on public.academy_creators
  for each row execute function app.academy_creators_protect();

-- Rating aggregates (never writable by users).
create or replace function app.academy_reviews_aggregate() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_course uuid := coalesce(new.course_id, old.course_id);
begin
  perform set_config('nailflow.academy_rpc', 'on', true);
  update public.academy_courses c set
    rating_avg = (select round(avg(rating)::numeric, 2) from public.academy_reviews r where r.course_id = v_course and r.status = 'published'),
    rating_count = (select count(*) from public.academy_reviews r where r.course_id = v_course and r.status = 'published')
  where c.id = v_course;
  update public.academy_creators cr set
    rating_avg = (select round(avg(r.rating)::numeric, 2) from public.academy_reviews r join public.academy_courses c on c.id = r.course_id
                  where c.creator_id = cr.id and r.status = 'published'),
    rating_count = (select count(*) from public.academy_reviews r join public.academy_courses c on c.id = r.course_id
                    where c.creator_id = cr.id and r.status = 'published')
  where cr.id = (select creator_id from public.academy_courses where id = v_course);
  perform set_config('nailflow.academy_rpc', 'off', true);
  return null;
end $$;
create trigger trg_academy_reviews_aggregate after insert or update or delete on public.academy_reviews
  for each row execute function app.academy_reviews_aggregate();

-- Reviews: only verified purchasers (decision AC11); author name taken from profile; status by admins only.
create or replace function app.academy_reviews_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or app.is_platform_admin() or current_setting('nailflow.academy_rpc', true) = 'on' then return new; end if;
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.academy_entitlements e
                   where e.user_id = auth.uid() and e.course_id = new.course_id and e.revoked_at is null and e.source = 'purchase') then
      perform app.raise_error('NF_ACADEMY_NOT_PURCHASED', 'Only buyers can review a lesson');
    end if;
    new.user_id := auth.uid();
    new.author_name := coalesce(nullif(split_part((select full_name from public.profiles where id = auth.uid()), ' ', 1), ''), 'NAILFLOW');
    new.status := 'published';
    new.creator_reply := null; new.creator_replied_at := null;
  else
    new.status := old.status; new.user_id := old.user_id; new.course_id := old.course_id;
    new.creator_reply := old.creator_reply; new.creator_replied_at := old.creator_replied_at;
  end if;
  return new;
end $$;
create trigger trg_academy_reviews_guard before insert or update on public.academy_reviews
  for each row execute function app.academy_reviews_guard();

------------------------------------------------------------------------------
-- Creator Studio RPCs
------------------------------------------------------------------------------
create or replace function public.academy_become_creator(p_display_name text, p_bio text, p_terms_version text)
returns public.academy_creators
language plpgsql security definer set search_path = '' as $$
declare v public.academy_creators;
begin
  perform app.require_user();
  if not app.is_professional() then perform app.raise_error('NF_ACADEMY_PRO_ONLY'); end if;
  if coalesce(p_terms_version, '') = '' then perform app.raise_error('NF_VALIDATION', 'Creator terms must be accepted'); end if;
  insert into public.academy_creators (user_id, display_name, bio, terms_version, terms_accepted_at)
  values (auth.uid(), trim(p_display_name), p_bio, p_terms_version, now())
  on conflict (user_id) do update set display_name = excluded.display_name, bio = excluded.bio,
    terms_version = excluded.terms_version, terms_accepted_at = now()
  returning * into v;
  return v;
end $$;

-- Submit the current draft for moderation. Requires a ready video, cover, category, price tier and rights confirmation.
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
  if c.cover_path is null or c.category_id is null or c.price_tier_code is null then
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

create or replace function public.academy_archive_course(p_course_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_user();
  if not exists (select 1 from public.academy_courses c where c.id = p_course_id and c.creator_id = app.my_creator_id()) then
    perform app.raise_error('NF_NOT_FOUND');
  end if;
  perform set_config('nailflow.academy_rpc', 'on', true);
  -- Buyers keep access: archiving only removes the lesson from the catalog.
  update public.academy_courses set status = 'archived', archived_at = now() where id = p_course_id;
  perform set_config('nailflow.academy_rpc', 'off', true);
end $$;

------------------------------------------------------------------------------
-- Moderation RPCs (platform admins)
------------------------------------------------------------------------------
create or replace function public.academy_moderate_course(p_course_id uuid, p_action text, p_reason text default null)
returns public.academy_courses
language plpgsql security definer set search_path = '' as $$
declare
  c public.academy_courses;
  v public.academy_course_versions;
begin
  perform app.require_user();
  if not app.is_platform_admin() then perform app.raise_error('NF_FORBIDDEN'); end if;
  select * into c from public.academy_courses where id = p_course_id for update;
  if c.id is null then perform app.raise_error('NF_NOT_FOUND'); end if;
  perform set_config('nailflow.academy_rpc', 'on', true);
  if p_action = 'approved' then
    select * into v from public.academy_course_versions where id = c.draft_version_id;
    if c.status <> 'under_review' or v.id is null then perform app.raise_error('NF_INVALID_STATUS_TRANSITION'); end if;
    update public.academy_course_versions set status = 'superseded' where course_id = c.id and status = 'approved';
    update public.academy_course_versions set status = 'approved', reviewed_at = now(), published_at = now() where id = v.id;
    update public.academy_courses set status = 'published', published_version_id = v.id, draft_version_id = null,
      duration_seconds = v.duration_seconds, published_at = coalesce(published_at, now()), archived_at = null
    where id = c.id returning * into c;
  elsif p_action in ('rejected', 'changes_requested') then
    if c.status <> 'under_review' then perform app.raise_error('NF_INVALID_STATUS_TRANSITION'); end if;
    if coalesce(trim(p_reason), '') = '' then perform app.raise_error('NF_VALIDATION', 'A reason is required'); end if;
    update public.academy_course_versions set status = 'rejected', reviewed_at = now() where id = c.draft_version_id;
    -- A previously published version stays live when an update is rejected.
    update public.academy_courses set status = case when published_version_id is not null then 'published' else 'rejected' end::public.academy_course_status,
      draft_version_id = null where id = c.id returning * into c;
  elsif p_action in ('unpublished', 'removed') then
    if coalesce(trim(p_reason), '') = '' then perform app.raise_error('NF_VALIDATION', 'A reason is required'); end if;
    update public.academy_courses set status = 'archived', archived_at = now() where id = c.id returning * into c;
    if p_action = 'removed' then
      -- Illegal / infringing content: access is withdrawn (refunds handled via store mechanisms).
      update public.academy_entitlements set revoked_at = now(), revoke_reason = 'content_removed: ' || p_reason
      where course_id = c.id and revoked_at is null;
    end if;
  else
    perform app.raise_error('NF_VALIDATION', 'Unknown moderation action');
  end if;
  perform set_config('nailflow.academy_rpc', 'off', true);
  insert into public.academy_moderation (course_id, version_id, creator_id, action, actor_id, reason)
  values (c.id, coalesce(v.id, c.published_version_id), c.creator_id, p_action, auth.uid(), p_reason);
  return c;
end $$;

create or replace function public.academy_set_creator_status(p_creator_id uuid, p_status public.academy_creator_status, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_user();
  if not app.is_platform_admin() then perform app.raise_error('NF_FORBIDDEN'); end if;
  if coalesce(trim(p_reason), '') = '' then perform app.raise_error('NF_VALIDATION', 'A reason is required'); end if;
  update public.academy_creators set status = p_status, status_reason = p_reason where id = p_creator_id;
  insert into public.academy_moderation (creator_id, action, actor_id, reason)
  values (p_creator_id, case p_status when 'active' then 'creator_restored' when 'suspended' then 'creator_suspended' else 'creator_banned' end, auth.uid(), p_reason);
end $$;

------------------------------------------------------------------------------
-- Purchases (decision AC1–AC4)
------------------------------------------------------------------------------
create or replace function public.academy_create_purchase_intent(p_course_id uuid, p_store public.academy_store)
returns public.academy_purchase_intents
language plpgsql security definer set search_path = '' as $$
declare
  c public.academy_courses;
  t public.academy_price_tiers;
  v public.academy_purchase_intents;
begin
  perform app.require_user();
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

-- Called ONLY by the academy-verify Edge Function (service role) after cryptographic verification
-- of the store transaction. Idempotent per (store, transaction id).
create or replace function app.academy_grant_purchase(
  p_intent_id uuid, p_store_transaction_id text, p_original_transaction_id text, p_product_id text,
  p_price_minor bigint, p_currency char(3), p_tax_minor bigint, p_storefront text, p_purchased_at timestamptz
) returns public.academy_purchases
language plpgsql security definer set search_path = '' as $$
declare
  i public.academy_purchase_intents;
  c public.academy_courses;
  p public.academy_purchases;
  v_sale public.academy_sales;
  v_fee_bps int;
  v_share_bps int := app.setting_int('academy_creator_share_bps', 8000);
  v_fee bigint;
  v_dist bigint;
  v_creator_amt bigint;
begin
  select * into p from public.academy_purchases where store_transaction_id = p_store_transaction_id
    and store = (select store from public.academy_purchase_intents where id = p_intent_id);
  if p.id is not null then return p; end if; -- replayed verification: no double crediting

  select * into i from public.academy_purchase_intents where id = p_intent_id for update;
  if i.id is null then perform app.raise_error('NF_NOT_FOUND', 'Unknown purchase intent'); end if;
  if i.product_id <> p_product_id then perform app.raise_error('NF_ACADEMY_PRODUCT_MISMATCH'); end if;
  if i.status = 'completed' then perform app.raise_error('NF_ACADEMY_INTENT_USED'); end if;
  select * into c from public.academy_courses where id = i.course_id;

  insert into public.academy_purchases (user_id, course_id, version_id, intent_id, store, product_id, store_transaction_id,
    original_transaction_id, storefront, price_minor, currency, purchased_at)
  values (i.user_id, c.id, c.published_version_id, i.id, i.store, p_product_id, p_store_transaction_id,
    p_original_transaction_id, p_storefront, p_price_minor, upper(p_currency), p_purchased_at)
  returning * into p;
  update public.academy_purchase_intents set status = 'completed' where id = i.id;

  -- Entitlement (a revoked earlier one stays as history).
  insert into public.academy_entitlements (user_id, course_id, purchase_id, source) values (i.user_id, c.id, p.id, 'purchase')
  on conflict (user_id, course_id) where revoked_at is null do nothing;

  -- Sale & commission split (decision AC5).
  select coalesce((value ->> i.store::text)::int, 1500) into v_fee_bps from public.platform_settings where key = 'academy_store_fee_bps';
  v_fee := round((p_price_minor - coalesce(p_tax_minor, 0)) * coalesce(v_fee_bps, 1500) / 10000.0);
  v_dist := p_price_minor - coalesce(p_tax_minor, 0) - v_fee;
  v_creator_amt := floor(v_dist * v_share_bps / 10000.0); -- rounding remainder goes to the platform
  insert into public.academy_sales (purchase_id, course_id, creator_id, buyer_id, store, gross_minor, tax_minor, store_fee_minor,
    distributable_minor, currency, available_at, sold_at)
  values (p.id, c.id, c.creator_id, i.user_id, i.store, p_price_minor, coalesce(p_tax_minor, 0), v_fee, v_dist, upper(p_currency),
    p_purchased_at + make_interval(days => app.setting_int('academy_hold_days', 45)), p_purchased_at)
  returning * into v_sale;
  insert into public.academy_commissions (sale_id, creator_id, kind, creator_share_bps, creator_amount_minor, platform_amount_minor, currency)
  values (v_sale.id, c.creator_id, 'sale', v_share_bps, v_creator_amt, v_dist - v_creator_amt, v_sale.currency);
  insert into public.academy_creator_balances (creator_id, currency, pending_minor) values (c.creator_id, v_sale.currency, v_creator_amt)
  on conflict (creator_id, currency) do update set pending_minor = academy_creator_balances.pending_minor + excluded.pending_minor, updated_at = now();

  perform set_config('nailflow.academy_rpc', 'on', true);
  update public.academy_courses set purchase_count = purchase_count + 1 where id = c.id;
  perform set_config('nailflow.academy_rpc', 'off', true);
  update public.academy_creators set sales_count = sales_count + 1 where id = c.creator_id;
  return p;
end $$;

-- Store refund / revoke notification (service role). Idempotent per purchase.
create or replace function app.academy_process_refund(p_store public.academy_store, p_store_transaction_id text, p_notification_id text, p_reason text, p_refunded_at timestamptz)
returns public.academy_refunds
language plpgsql security definer set search_path = '' as $$
declare
  p public.academy_purchases;
  s public.academy_sales;
  cm public.academy_commissions;
  r public.academy_refunds;
begin
  select * into p from public.academy_purchases where store = p_store and store_transaction_id = p_store_transaction_id for update;
  if p.id is null then perform app.raise_error('NF_NOT_FOUND'); end if;
  select * into r from public.academy_refunds where purchase_id = p.id;
  if r.id is not null then return r; end if;
  select * into s from public.academy_sales where purchase_id = p.id for update;
  select * into cm from public.academy_commissions where sale_id = s.id and kind = 'sale';

  update public.academy_purchases set status = 'refunded' where id = p.id;
  update public.academy_entitlements set revoked_at = now(), revoke_reason = 'refund' where purchase_id = p.id and revoked_at is null;
  insert into public.academy_refunds (purchase_id, sale_id, store_notification_id, amount_minor, currency, reason, refunded_at)
  values (p.id, s.id, p_notification_id, p.price_minor, p.currency, p_reason, p_refunded_at) returning * into r;
  insert into public.academy_commissions (sale_id, creator_id, kind, creator_share_bps, creator_amount_minor, platform_amount_minor, currency)
  values (s.id, s.creator_id, 'refund_reversal', cm.creator_share_bps, -cm.creator_amount_minor, -cm.platform_amount_minor, s.currency);
  update public.academy_creator_balances set
    pending_minor = pending_minor - case when s.status = 'pending' then cm.creator_amount_minor else 0 end,
    available_minor = available_minor - case when s.status = 'available' then cm.creator_amount_minor else 0 end,
    updated_at = now()
  where creator_id = s.creator_id and currency = s.currency;
  update public.academy_sales set status = 'reversed' where id = s.id;
  perform set_config('nailflow.academy_rpc', 'on', true);
  update public.academy_courses set purchase_count = greatest(purchase_count - 1, 0) where id = p.course_id;
  perform set_config('nailflow.academy_rpc', 'off', true);
  return r;
end $$;

-- Daily job: pending → available after the hold period.
create or replace function app.academy_release_matured_sales(p_now timestamptz default now()) returns int
language plpgsql security definer set search_path = '' as $$
declare v_count int := 0; r record;
begin
  for r in
    select s.id, s.creator_id, s.currency, cm.creator_amount_minor
    from public.academy_sales s join public.academy_commissions cm on cm.sale_id = s.id and cm.kind = 'sale'
    where s.status = 'pending' and s.available_at <= p_now
    for update of s skip locked
  loop
    update public.academy_sales set status = 'available' where id = r.id;
    update public.academy_creator_balances
      set pending_minor = pending_minor - r.creator_amount_minor, available_minor = available_minor + r.creator_amount_minor, updated_at = now()
      where creator_id = r.creator_id and currency = r.currency;
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

------------------------------------------------------------------------------
-- Payouts
------------------------------------------------------------------------------
create or replace function public.academy_request_payout(p_amount_minor bigint, p_currency char(3) default 'EUR')
returns public.academy_payouts
language plpgsql security definer set search_path = '' as $$
declare
  v_creator uuid := app.my_creator_id();
  a public.academy_payout_accounts;
  b public.academy_creator_balances;
  v public.academy_payouts;
begin
  perform app.require_user();
  if v_creator is null then perform app.raise_error('NF_NOT_FOUND'); end if;
  select * into a from public.academy_payout_accounts where creator_id = v_creator;
  if a.id is null or a.status <> 'verified' or not a.payouts_enabled then perform app.raise_error('NF_ACADEMY_PAYOUT_NOT_VERIFIED'); end if;
  if p_amount_minor < app.setting_int('academy_min_payout_minor', 5000) then perform app.raise_error('NF_ACADEMY_PAYOUT_TOO_SMALL'); end if;
  select * into b from public.academy_creator_balances where creator_id = v_creator and currency = upper(p_currency) for update;
  if b.creator_id is null or b.available_minor - b.reserved_minor < p_amount_minor then
    perform app.raise_error('NF_ACADEMY_INSUFFICIENT_BALANCE');
  end if;
  update public.academy_creator_balances set reserved_minor = reserved_minor + p_amount_minor, updated_at = now()
  where creator_id = v_creator and currency = upper(p_currency);
  insert into public.academy_payouts (creator_id, payout_account_id, amount_minor, currency)
  values (v_creator, a.id, p_amount_minor, upper(p_currency)) returning * into v;
  return v;
end $$;

-- Provider webhook (service role): payout paid / failed.
create or replace function app.academy_settle_payout(p_payout_id uuid, p_status public.academy_payout_status, p_provider_payout_id text, p_failure text default null)
returns public.academy_payouts
language plpgsql security definer set search_path = '' as $$
declare v public.academy_payouts;
begin
  select * into v from public.academy_payouts where id = p_payout_id for update;
  if v.status in ('paid', 'failed', 'cancelled') then return v; end if; -- idempotent
  if p_status = 'paid' then
    update public.academy_creator_balances set reserved_minor = reserved_minor - v.amount_minor,
      available_minor = available_minor - v.amount_minor, paid_out_minor = paid_out_minor + v.amount_minor, updated_at = now()
    where creator_id = v.creator_id and currency = v.currency;
  elsif p_status in ('failed', 'cancelled') then
    update public.academy_creator_balances set reserved_minor = reserved_minor - v.amount_minor, updated_at = now()
    where creator_id = v.creator_id and currency = v.currency;
  end if;
  update public.academy_payouts set status = p_status, provider_payout_id = coalesce(p_provider_payout_id, provider_payout_id),
    failure_reason = p_failure, paid_at = case when p_status = 'paid' then now() end
  where id = p_payout_id returning * into v;
  return v;
end $$;

------------------------------------------------------------------------------
-- Viewer RPCs
------------------------------------------------------------------------------
create or replace function public.academy_save_progress(p_course_id uuid, p_position_seconds int, p_duration_seconds int default null)
returns public.academy_watch_progress
language plpgsql security definer set search_path = '' as $$
declare v public.academy_watch_progress;
begin
  perform app.require_user();
  if not app.has_academy_entitlement(p_course_id) then perform app.raise_error('NF_ACADEMY_NOT_PURCHASED'); end if;
  insert into public.academy_watch_progress (user_id, course_id, version_id, position_seconds, duration_seconds, completed)
  values (auth.uid(), p_course_id, (select published_version_id from public.academy_courses where id = p_course_id),
          greatest(p_position_seconds, 0), p_duration_seconds,
          p_duration_seconds is not null and p_position_seconds >= p_duration_seconds * 0.95)
  on conflict (user_id, course_id) do update set
    position_seconds = excluded.position_seconds,
    duration_seconds = coalesce(excluded.duration_seconds, academy_watch_progress.duration_seconds),
    completed = academy_watch_progress.completed or excluded.completed,
    watch_count = academy_watch_progress.watch_count + case when academy_watch_progress.last_watched_at < now() - interval '6 hours' then 1 else 0 end,
    last_watched_at = now()
  returning * into v;
  return v;
end $$;

create or replace function public.academy_reply_to_review(p_review_id uuid, p_reply text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_user();
  perform set_config('nailflow.academy_rpc', 'on', true);
  update public.academy_reviews r set creator_reply = left(trim(p_reply), 1000), creator_replied_at = now()
  where r.id = p_review_id and exists (select 1 from public.academy_courses c where c.id = r.course_id and c.creator_id = app.my_creator_id());
  if not found then perform app.raise_error('NF_NOT_FOUND'); end if;
  perform set_config('nailflow.academy_rpc', 'off', true);
end $$;

------------------------------------------------------------------------------
-- RLS
------------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['academy_categories', 'academy_price_tiers', 'academy_creators', 'academy_courses', 'academy_course_versions',
    'academy_course_assets', 'academy_course_materials', 'academy_purchase_intents', 'academy_purchases', 'academy_entitlements',
    'academy_watch_progress', 'academy_reviews', 'academy_reports', 'academy_moderation', 'academy_sales', 'academy_commissions',
    'academy_creator_balances', 'academy_payout_accounts', 'academy_payouts', 'academy_refunds'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

-- Visible catalog = published, not archived, creator active (blocked creators disappear from the catalog).
create or replace function app.academy_course_listed(p_course_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.academy_courses c join public.academy_creators cr on cr.id = c.creator_id
                 where c.id = p_course_id and c.published_version_id is not null and c.archived_at is null and cr.status = 'active')
$$;

create policy academy_categories_read on public.academy_categories for select to authenticated using ((is_active and app.is_professional()) or app.is_platform_admin());
create policy academy_categories_admin on public.academy_categories for all to authenticated using (app.is_platform_admin()) with check (app.is_platform_admin());
create policy academy_tiers_read on public.academy_price_tiers for select to authenticated using (app.is_professional() or app.is_platform_admin());
create policy academy_tiers_admin on public.academy_price_tiers for all to authenticated using (app.is_platform_admin()) with check (app.is_platform_admin());

create policy academy_creators_read on public.academy_creators for select to authenticated
  using ((app.is_professional() and status = 'active') or user_id = auth.uid() or app.is_platform_admin());
create policy academy_creators_update_own on public.academy_creators for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy academy_courses_read on public.academy_courses for select to authenticated using (
  (app.is_professional() and app.academy_course_listed(id))
  or creator_id = app.my_creator_id()
  or app.has_academy_entitlement(id) -- buyers keep access to archived lessons / blocked creators
  or app.is_platform_admin()
);
create policy academy_courses_insert on public.academy_courses for insert to authenticated with check (
  creator_id = app.my_creator_id()
  and exists (select 1 from public.academy_creators cr where cr.id = creator_id and cr.status = 'active' and cr.terms_accepted_at is not null)
);
create policy academy_courses_update on public.academy_courses for update to authenticated
  using (creator_id = app.my_creator_id() or app.is_platform_admin())
  with check (creator_id = app.my_creator_id() or app.is_platform_admin());

create policy academy_versions_read on public.academy_course_versions for select to authenticated using (
  exists (select 1 from public.academy_courses c where c.id = course_id and c.creator_id = app.my_creator_id())
  or app.is_platform_admin()
  or (status in ('approved', 'superseded') and (app.has_academy_entitlement(course_id) or (status = 'approved' and app.is_professional() and app.academy_course_listed(course_id))))
);

-- Provider asset IDs never reach buyers; playback tokens come from the academy-playback Edge Function.
create policy academy_assets_owner on public.academy_course_assets for select to authenticated using (
  exists (select 1 from public.academy_courses c where c.id = course_id and c.creator_id = app.my_creator_id()) or app.is_platform_admin()
);

create policy academy_materials_read on public.academy_course_materials for select to authenticated using (
  exists (select 1 from public.academy_courses c where c.id = course_id and c.creator_id = app.my_creator_id())
  or app.is_platform_admin()
  or (version_id is not null and app.is_professional() and (app.academy_course_listed(course_id) or app.has_academy_entitlement(course_id)))
);
create policy academy_materials_write on public.academy_course_materials for all to authenticated
  using (version_id is null and exists (select 1 from public.academy_courses c where c.id = course_id and c.creator_id = app.my_creator_id()))
  with check (version_id is null and exists (select 1 from public.academy_courses c where c.id = course_id and c.creator_id = app.my_creator_id()));

create policy academy_intents_own on public.academy_purchase_intents for select to authenticated using (user_id = auth.uid());
create policy academy_purchases_own on public.academy_purchases for select to authenticated using (user_id = auth.uid() or app.is_platform_admin());
create policy academy_entitlements_own on public.academy_entitlements for select to authenticated using (user_id = auth.uid() or app.is_platform_admin());
create policy academy_progress_own on public.academy_watch_progress for select to authenticated using (user_id = auth.uid());

create policy academy_reviews_read on public.academy_reviews for select to authenticated using (
  (status = 'published' and app.is_professional()) or user_id = auth.uid()
  or exists (select 1 from public.academy_courses c where c.id = course_id and c.creator_id = app.my_creator_id())
  or app.is_platform_admin()
);
create policy academy_reviews_insert on public.academy_reviews for insert to authenticated with check (app.is_professional());
create policy academy_reviews_update_own on public.academy_reviews for update to authenticated
  using (user_id = auth.uid() or app.is_platform_admin()) with check (user_id = auth.uid() or app.is_platform_admin());
create policy academy_reviews_delete_own on public.academy_reviews for delete to authenticated using (user_id = auth.uid() or app.is_platform_admin());

create policy academy_reports_insert on public.academy_reports for insert to authenticated
  with check (reporter_id = auth.uid() and status = 'open' and app.is_professional());
create policy academy_reports_read on public.academy_reports for select to authenticated using (reporter_id = auth.uid() or app.is_platform_admin());
create policy academy_reports_admin on public.academy_reports for update to authenticated using (app.is_platform_admin()) with check (app.is_platform_admin());

create policy academy_moderation_read on public.academy_moderation for select to authenticated using (
  creator_id = app.my_creator_id() or app.is_platform_admin()
);

create policy academy_sales_read on public.academy_sales for select to authenticated using (creator_id = app.my_creator_id() or app.is_platform_admin());
-- Creators never see buyer identities (decision AC13): column-level privileges.
revoke select on public.academy_sales from authenticated;
grant select (id, purchase_id, course_id, creator_id, store, gross_minor, tax_minor, store_fee_minor, distributable_minor,
              currency, status, available_at, sold_at, created_at) on public.academy_sales to authenticated;

create policy academy_commissions_read on public.academy_commissions for select to authenticated using (creator_id = app.my_creator_id() or app.is_platform_admin());
create policy academy_balances_read on public.academy_creator_balances for select to authenticated using (creator_id = app.my_creator_id() or app.is_platform_admin());
create policy academy_payout_accounts_read on public.academy_payout_accounts for select to authenticated using (creator_id = app.my_creator_id() or app.is_platform_admin());
create policy academy_payouts_read on public.academy_payouts for select to authenticated using (creator_id = app.my_creator_id() or app.is_platform_admin());
create policy academy_refunds_admin on public.academy_refunds for select to authenticated using (app.is_platform_admin());

-- Service-only functions are not callable by app users.
revoke execute on function app.academy_grant_purchase(uuid, text, text, text, bigint, char, bigint, text, timestamptz) from authenticated, public;
revoke execute on function app.academy_process_refund(public.academy_store, text, text, text, timestamptz) from authenticated, public;
revoke execute on function app.academy_release_matured_sales(timestamptz) from authenticated, public;
revoke execute on function app.academy_settle_payout(uuid, public.academy_payout_status, text, text) from authenticated, public;

do $$
declare f text;
begin
  foreach f in array array['academy_become_creator(text, text, text)', 'academy_submit_for_review(uuid, text)', 'academy_archive_course(uuid)',
    'academy_moderate_course(uuid, text, text)', 'academy_set_creator_status(uuid, public.academy_creator_status, text)',
    'academy_create_purchase_intent(uuid, public.academy_store)', 'academy_request_payout(bigint, char)',
    'academy_save_progress(uuid, int, int)', 'academy_reply_to_review(uuid, text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- Audit critical money/moderation tables.
do $$
declare t text;
begin
  foreach t in array array['academy_purchases', 'academy_entitlements', 'academy_payouts', 'academy_payout_accounts', 'academy_creators'] loop
    execute format('create trigger trg_audit_%1$s after insert or update or delete on public.%1$I for each row execute function app.audit_trigger()', t);
  end loop;
end $$;

grant execute on function app.is_professional(), app.my_creator_id(), app.has_academy_entitlement(uuid, uuid), app.academy_course_listed(uuid),
  app.setting_int(text, int) to authenticated;
