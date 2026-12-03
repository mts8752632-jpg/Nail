-- NAILFLOW · 0003 · Services, working hours, availability exceptions, blocked time,
-- appointments (with DB-level double-booking protection), status history, waiting list,
-- visits and visit photos.

create type public.appointment_status as enum (
  'active', 'confirmed', 'reschedule_requested', 'completed', 'no_show', 'cancelled'
);
create type public.appointment_source as enum ('master', 'online', 'telegram', 'import');
create type public.payment_status as enum ('unpaid', 'partially_paid', 'paid', 'refunded');
create type public.blocked_time_kind as enum ('break', 'vacation', 'personal', 'sick', 'other');
create type public.waiting_list_status as enum ('waiting', 'offered', 'booked', 'expired', 'cancelled');
create type public.actor_type as enum ('master', 'client', 'system', 'admin');

------------------------------------------------------------------------------
-- Services (spec §16)
------------------------------------------------------------------------------
create table public.services (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  description text check (char_length(description) <= 1000),
  photo_path text,
  category text check (char_length(category) <= 60),
  price_minor bigint not null check (price_minor >= 0),
  price_is_from boolean not null default false,
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  duration_minutes int not null check (duration_minutes between 5 and 720),
  is_online_bookable boolean not null default true,
  is_active boolean not null default true,
  sort_order int not null default 0,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_services_business on public.services (business_id, sort_order) where deleted_at is null;
create trigger trg_services_touch before update on public.services
  for each row execute function app.touch_updated_at();

-- Which staff members perform which services (salons). No rows ⇒ every bookable member.
create table public.service_staff (
  service_id uuid not null references public.services(id) on delete cascade,
  staff_member_id uuid not null references public.business_members(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  primary key (service_id, staff_member_id)
);

------------------------------------------------------------------------------
-- Weekly working hours. Several intervals per weekday; gaps between them are breaks.
-- Stored in business-local wall-clock time; converted with AT TIME ZONE (DST-safe).
------------------------------------------------------------------------------
create table public.working_hours (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  staff_member_id uuid not null references public.business_members(id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 7), -- ISO: 1 = Monday … 7 = Sunday
  start_time time not null,
  end_time time not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint working_hours_order check (end_time > start_time),
  constraint working_hours_no_overlap exclude using gist (
    staff_member_id with =, weekday with =,
    int4range((extract(epoch from start_time) / 60)::int, (extract(epoch from end_time) / 60)::int) with &&
  )
);
create index idx_working_hours_staff on public.working_hours (staff_member_id, weekday);
create trigger trg_working_hours_touch before update on public.working_hours
  for each row execute function app.touch_updated_at();

-- Date-specific exceptions: if any row exists for (staff, date) it REPLACES the weekly hours
-- of that day. is_closed = true means a day off.
create table public.availability (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  staff_member_id uuid not null references public.business_members(id) on delete cascade,
  date date not null,
  is_closed boolean not null default false,
  start_time time,
  end_time time,
  note text check (char_length(note) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint availability_shape check (
    (is_closed and start_time is null and end_time is null)
    or (not is_closed and start_time is not null and end_time is not null and end_time > start_time)
  )
);
create index idx_availability_staff_date on public.availability (staff_member_id, date);
create trigger trg_availability_touch before update on public.availability
  for each row execute function app.touch_updated_at();

-- One-off blocked intervals: vacations, breaks, personal time.
create table public.blocked_time (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  staff_member_id uuid not null references public.business_members(id) on delete cascade,
  kind public.blocked_time_kind not null default 'other',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text check (char_length(reason) <= 200),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint blocked_time_order check (ends_at > starts_at)
);
create index idx_blocked_time_staff on public.blocked_time using gist (staff_member_id, tstzrange(starts_at, ends_at));
create trigger trg_blocked_time_touch before update on public.blocked_time
  for each row execute function app.touch_updated_at();

------------------------------------------------------------------------------
-- Appointments
------------------------------------------------------------------------------
create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  staff_member_id uuid not null references public.business_members(id) on delete restrict,
  client_id uuid not null references public.clients(id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status public.appointment_status not null default 'active',
  source public.appointment_source not null default 'master',
  price_minor bigint not null default 0 check (price_minor >= 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  note text check (char_length(note) <= 2000),
  client_comment text check (char_length(client_comment) <= 500),
  allow_overlap boolean not null default false,
  payment_status public.payment_status not null default 'unpaid',
  deposit_minor bigint check (deposit_minor is null or deposit_minor >= 0),
  deposit_status text check (deposit_status in ('none', 'required', 'paid', 'refunded', 'forfeited')),
  rescheduled_from_id uuid references public.appointments(id) on delete set null,
  confirmed_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by public.actor_type,
  cancellation_reason text check (char_length(cancellation_reason) <= 500),
  reschedule_note text check (char_length(reschedule_note) <= 500),
  client_request_id uuid,
  created_by uuid references auth.users(id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint appointments_order check (ends_at > starts_at),
  constraint appointments_max_length check (ends_at - starts_at <= interval '16 hours'),
  -- Decision A4: the database itself refuses overlapping, non-cancelled appointments of one
  -- staff member unless the master explicitly allowed the overlap.
  constraint appointments_no_double_booking exclude using gist (
    staff_member_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status in ('active', 'confirmed', 'reschedule_requested') and not allow_overlap and deleted_at is null)
);
create unique index uq_appointments_request on public.appointments (business_id, client_request_id) where client_request_id is not null;
create index idx_appointments_business_time on public.appointments (business_id, starts_at) where deleted_at is null;
create index idx_appointments_staff_time on public.appointments (staff_member_id, starts_at) where deleted_at is null;
create index idx_appointments_client on public.appointments (client_id, starts_at desc) where deleted_at is null;
create index idx_appointments_status on public.appointments (business_id, status, starts_at) where deleted_at is null;
create trigger trg_appointments_touch before update on public.appointments
  for each row execute function app.touch_updated_at();

create table public.appointment_services (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  service_id uuid references public.services(id) on delete set null,
  -- Snapshots: history must not change when the price list changes.
  name text not null,
  price_minor bigint not null check (price_minor >= 0),
  duration_minutes int not null check (duration_minutes between 5 and 720),
  sort_order int not null default 0
);
create index idx_appointment_services_appt on public.appointment_services (appointment_id);
create index idx_appointment_services_service on public.appointment_services (service_id);

create table public.appointment_status_history (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  from_status public.appointment_status,
  to_status public.appointment_status not null,
  actor public.actor_type not null,
  changed_by uuid references auth.users(id) on delete set null,
  reason text,
  created_at timestamptz not null default now()
);
create index idx_appt_history_appt on public.appointment_status_history (appointment_id, created_at);

-- Allowed transitions (spec §7.3). Completed/no-show/cancelled are terminal except
-- correcting a mistaken no-show/completed by a manager within the same day (handled in RPC).
create or replace function app.appointment_transition_allowed(p_from public.appointment_status, p_to public.appointment_status)
returns boolean language sql immutable as $$
  select case p_from
    when 'active' then p_to in ('confirmed', 'reschedule_requested', 'completed', 'no_show', 'cancelled')
    when 'confirmed' then p_to in ('active', 'reschedule_requested', 'completed', 'no_show', 'cancelled')
    when 'reschedule_requested' then p_to in ('active', 'confirmed', 'cancelled', 'completed', 'no_show')
    when 'completed' then p_to in ('no_show')
    when 'no_show' then p_to in ('completed')
    when 'cancelled' then false
  end
$$;

create or replace function app.current_actor(p_business_id uuid) returns public.actor_type
language sql stable as $$
  -- RPCs set nailflow.actor explicitly; direct table writes are attributed by membership.
  select coalesce(
    nullif(current_setting('nailflow.actor', true), '')::public.actor_type,
    case when auth.uid() is null then 'system'
         when app.is_member(p_business_id) then 'master'
         else 'client' end::public.actor_type)
$$;

create or replace function app.appointments_status_guard() returns trigger
language plpgsql as $$
begin
  if new.status is distinct from old.status then
    if not app.appointment_transition_allowed(old.status, new.status) then
      perform app.raise_error('NF_INVALID_STATUS_TRANSITION',
        format('Cannot change appointment status from %s to %s', old.status, new.status));
    end if;
    if new.status = 'confirmed' then new.confirmed_at := coalesce(new.confirmed_at, now()); end if;
    if new.status = 'completed' then new.completed_at := coalesce(new.completed_at, now()); end if;
    if new.status = 'cancelled' then new.cancelled_at := coalesce(new.cancelled_at, now()); end if;
  end if;
  return new;
end $$;
create trigger trg_appointments_status before update on public.appointments
  for each row execute function app.appointments_status_guard();

create or replace function app.appointments_status_history() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into public.appointment_status_history (appointment_id, business_id, from_status, to_status, actor, changed_by, reason)
    values (new.id, new.business_id,
            case when tg_op = 'UPDATE' then old.status end,
            new.status,
            app.current_actor(new.business_id),
            auth.uid(),
            case when new.status = 'cancelled' then new.cancellation_reason
                 when new.status = 'reschedule_requested' then new.reschedule_note end);
  end if;
  return null;
end $$;
create trigger trg_appointments_status_history after insert or update of status on public.appointments
  for each row execute function app.appointments_status_history();

create or replace function app.appointments_tenant_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.business_members m where m.id = new.staff_member_id and m.business_id = new.business_id) then
    perform app.raise_error('NF_STAFF_NOT_IN_BUSINESS');
  end if;
  if not exists (select 1 from public.clients c where c.id = new.client_id and c.business_id = new.business_id) then
    perform app.raise_error('NF_CLIENT_NOT_IN_BUSINESS');
  end if;
  return new;
end $$;
create trigger trg_appointments_tenant before insert or update of staff_member_id, client_id, business_id on public.appointments
  for each row execute function app.appointments_tenant_guard();

------------------------------------------------------------------------------
-- Waiting list (spec §11.4) — offers only, never auto-books (decision A13)
------------------------------------------------------------------------------
create table public.waiting_list (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  service_id uuid references public.services(id) on delete set null,
  staff_member_id uuid references public.business_members(id) on delete set null,
  date_from date not null,
  date_to date not null,
  time_from time,
  time_to time,
  status public.waiting_list_status not null default 'waiting',
  offered_at timestamptz,
  offered_slot_start timestamptz,
  booked_appointment_id uuid references public.appointments(id) on delete set null,
  note text check (char_length(note) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint waiting_list_dates check (date_to >= date_from),
  constraint waiting_list_times check (time_from is null or time_to is null or time_to > time_from)
);
create index idx_waiting_list_business on public.waiting_list (business_id, status, date_from);
create unique index uq_waiting_list_active on public.waiting_list (client_id, coalesce(service_id, '00000000-0000-0000-0000-000000000000'::uuid), date_from, date_to)
  where status in ('waiting', 'offered');
create trigger trg_waiting_list_touch before update on public.waiting_list
  for each row execute function app.touch_updated_at();

------------------------------------------------------------------------------
-- Visits (completed appointments + imported history) and photos
------------------------------------------------------------------------------
create table public.client_visits (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  appointment_id uuid unique references public.appointments(id) on delete set null,
  staff_member_id uuid references public.business_members(id) on delete set null,
  visited_at timestamptz not null,
  service_summary text not null,
  price_minor bigint not null default 0 check (price_minor >= 0),
  currency char(3) not null,
  duration_minutes int not null default 0 check (duration_minutes >= 0),
  master_note text check (char_length(master_note) <= 2000),
  next_appointment_id uuid references public.appointments(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_client_visits_client on public.client_visits (client_id, visited_at desc);
create index idx_client_visits_business on public.client_visits (business_id, visited_at);
create trigger trg_client_visits_touch before update on public.client_visits
  for each row execute function app.touch_updated_at();

create table public.visit_photos (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  visit_id uuid not null references public.client_visits(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  storage_path text not null unique,
  is_shared_with_client boolean not null default true,
  is_portfolio boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index idx_visit_photos_visit on public.visit_photos (visit_id);
create index idx_visit_photos_client on public.visit_photos (client_id);
