-- NAILFLOW · 0002 · Clients (CRM), client ↔ account links, preferences, notes, health notes, consents.

create type public.client_link_status as enum ('pending', 'active', 'revoked');
create type public.client_note_kind as enum ('general', 'nails', 'wish', 'important');
create type public.health_note_kind as enum ('allergy', 'sensitivity', 'condition', 'other');
create type public.consent_type as enum (
  'terms', 'privacy',
  'transactional_sms', 'transactional_telegram', 'transactional_push',
  'marketing_sms', 'marketing_telegram', 'marketing_push', 'marketing_email',
  'health_data', 'photos'
);
create type public.consent_source as enum ('app', 'master_recorded', 'telegram', 'sms_reply', 'import', 'system');

------------------------------------------------------------------------------
-- clients: business-scoped CRM record (decision A2)
------------------------------------------------------------------------------
create table public.clients (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  first_name text not null check (char_length(first_name) between 1 and 80),
  last_name text check (char_length(last_name) <= 80),
  phone text check (phone is null or phone ~ '^\+[1-9][0-9]{6,14}$'),
  email text check (email is null or (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  instagram text check (instagram is null or instagram ~ '^[A-Za-z0-9._]{1,30}$'),
  communication_locale public.app_locale,
  birth_date date check (birth_date is null or birth_date between date '1900-01-01' and current_date),
  important_note text check (char_length(important_note) <= 500),
  source text check (source in ('manual', 'invite', 'online_booking', 'referral', 'import')),
  preferred_staff_member_id uuid references public.business_members(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_clients_business on public.clients (business_id) where deleted_at is null;
create unique index uq_clients_business_phone on public.clients (business_id, phone) where phone is not null and deleted_at is null;
create index idx_clients_name_trgm on public.clients
  using gin ((lower(first_name || ' ' || coalesce(last_name, ''))) extensions.gin_trgm_ops);
create index idx_clients_phone_trgm on public.clients using gin (phone extensions.gin_trgm_ops);
create index idx_clients_birthday on public.clients (business_id, (extract(month from birth_date)), (extract(day from birth_date)))
  where birth_date is not null and deleted_at is null;
create trigger trg_clients_touch before update on public.clients
  for each row execute function app.touch_updated_at();

------------------------------------------------------------------------------
-- client_business_links: an app account ↔ the CRM record in one business
------------------------------------------------------------------------------
create table public.client_business_links (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status public.client_link_status not null default 'active',
  linked_via text not null default 'invite_link' check (linked_via in ('invite_link', 'qr', 'master_invite', 'booking', 'referral')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index uq_client_links_user_business on public.client_business_links (business_id, user_id) where status <> 'revoked';
create unique index uq_client_links_client on public.client_business_links (client_id) where status <> 'revoked';
create index idx_client_links_user on public.client_business_links (user_id) where status = 'active';
create trigger trg_client_links_touch before update on public.client_business_links
  for each row execute function app.touch_updated_at();

create or replace function app.my_client_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select l.client_id from public.client_business_links l where l.user_id = auth.uid() and l.status = 'active'
$$;

create or replace function app.is_my_client(p_client_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.client_business_links l
                 where l.client_id = p_client_id and l.user_id = auth.uid() and l.status = 'active')
$$;

create or replace function app.is_linked_business(p_business_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.client_business_links l
                 where l.business_id = p_business_id and l.user_id = auth.uid() and l.status = 'active')
$$;

------------------------------------------------------------------------------
-- Preferences (spec §8.2) — one row per client
------------------------------------------------------------------------------
create table public.client_preferences (
  client_id uuid primary key references public.clients(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  services text[] not null default '{}',
  nail_shapes text[] not null default '{}',
  nail_length text check (nail_length in ('short', 'medium', 'long')),
  colors text[] not null default '{}',
  favorite_polishes text check (char_length(favorite_polishes) <= 500),
  favorite_designs text check (char_length(favorite_designs) <= 500),
  drink text check (char_length(drink) <= 120),
  drink_preparation text check (char_length(drink_preparation) <= 200),
  movie_preference text check (char_length(movie_preference) <= 200),
  no_movies boolean not null default false,
  conversation text check (conversation in ('talkative', 'quiet', 'no_preference')),
  extra text check (char_length(extra) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint prefs_services_known check (services <@ array['gel_polish','classic_manicure','extensions','strengthening','french','design','pedicure']::text[]),
  constraint prefs_shapes_known check (nail_shapes <@ array['square','soft_square','oval','almond','ballerina','stiletto']::text[]),
  constraint prefs_colors_known check (colors <@ array['nude','red','pink','milky','black','white','other']::text[])
);
create index idx_client_prefs_business on public.client_preferences (business_id);
create trigger trg_client_prefs_touch before update on public.client_preferences
  for each row execute function app.touch_updated_at();

create table public.client_notes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  kind public.client_note_kind not null default 'general',
  body text not null check (char_length(body) between 1 and 4000),
  is_pinned boolean not null default false,
  author_id uuid references auth.users(id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_client_notes_client on public.client_notes (client_id, created_at desc) where deleted_at is null;
create trigger trg_client_notes_touch before update on public.client_notes
  for each row execute function app.touch_updated_at();

-- Special-category data (GDPR art. 9) — decision A5. Hard-deleted, never soft-deleted.
create table public.client_health_notes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  kind public.health_note_kind not null default 'other',
  body text not null check (char_length(body) between 1 and 2000),
  author_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_client_health_client on public.client_health_notes (client_id);
create trigger trg_client_health_touch before update on public.client_health_notes
  for each row execute function app.touch_updated_at();

------------------------------------------------------------------------------
-- Consent records — append-only ledger. Current state = latest row per subject/type.
-- Subject is either an account (user_id) or a CRM client (client_id within business).
------------------------------------------------------------------------------
create table public.consent_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  client_id uuid references public.clients(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete cascade,
  consent_type public.consent_type not null,
  granted boolean not null,
  source public.consent_source not null default 'app',
  document_version text,
  evidence text check (char_length(evidence) <= 1000),
  recorded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint consent_subject check (user_id is not null or client_id is not null),
  constraint consent_client_has_business check (client_id is null or business_id is not null)
);
create index idx_consent_client on public.consent_records (client_id, consent_type, created_at desc) where client_id is not null;
create index idx_consent_user on public.consent_records (user_id, consent_type, created_at desc) where user_id is not null;

create or replace function app.consent_records_immutable() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'consent_records are append-only' using errcode = 'P0001';
  end if;
  return old;
end $$;
create trigger trg_consent_no_update before update on public.consent_records
  for each row execute function app.consent_records_immutable();

-- Effective consent of a CRM client towards ONE business. Business-scoped consents are always
-- stored with client_id (+ user_id when the client gave it herself in the app), so consent given
-- to master A never leaks to master B. The most recent statement wins.
create or replace function app.client_has_consent(p_client_id uuid, p_type public.consent_type)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select c.granted from public.consent_records c
    where c.client_id = p_client_id and c.consent_type = p_type
    order by c.created_at desc, c.id desc
    limit 1
  ), false)
$$;

create or replace function app.user_has_consent(p_user_id uuid, p_type public.consent_type)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select c.granted from public.consent_records c
    where c.user_id = p_user_id and c.consent_type = p_type and c.client_id is null
    order by c.created_at desc, c.id desc limit 1
  ), false)
$$;

grant execute on all functions in schema app to authenticated, service_role;
