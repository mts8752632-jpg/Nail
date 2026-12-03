-- NAILFLOW · 0012 · Master core (stage 2): availability engine, appointments, calendar,
-- CRM (segments, metrics, client card), visits, dashboard.
--
-- Conventions:
--  * Write RPCs are SECURITY INVOKER: RLS + entitlement (app.can_write*) apply exactly as for
--    direct table writes; the RPC only adds business rules and atomicity.
--  * Read RPCs that aggregate are SECURITY DEFINER with an explicit membership check first.
--  * Local business time ↔ timestamptz via AT TIME ZONE (DST-safe, tested).

------------------------------------------------------------------------------
-- Availability engine
------------------------------------------------------------------------------
-- Working intervals of a staff member for each date in [p_from, p_to]. A date with any
-- availability row uses those rows instead of the weekly hours (is_closed ⇒ day off).
create or replace function app.staff_work_intervals(p_staff uuid, p_from date, p_to date)
returns table (day date, starts_at timestamptz, ends_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with staff as (
    select m.id, b.timezone from public.business_members m join public.businesses b on b.id = m.business_id where m.id = p_staff
  ), days as (
    select d::date as day from generate_series(p_from, p_to, interval '1 day') d
  )
  select d.day, (d.day + w.start_time) at time zone s.timezone, (d.day + w.end_time) at time zone s.timezone
  from days d cross join staff s
  join public.working_hours w on w.staff_member_id = s.id and w.weekday = extract(isodow from d.day)
  where not exists (select 1 from public.availability a where a.staff_member_id = s.id and a.date = d.day)
  union all
  select d.day, (d.day + a.start_time) at time zone s.timezone, (d.day + a.end_time) at time zone s.timezone
  from days d cross join staff s
  join public.availability a on a.staff_member_id = s.id and a.date = d.day and not a.is_closed
  order by 2
$$;

-- Busy intervals: blocking appointments and blocked time.
create or replace function app.staff_busy(p_staff uuid, p_from timestamptz, p_to timestamptz, p_exclude_appointment uuid default null)
returns table (starts_at timestamptz, ends_at timestamptz, kind text)
language sql stable security definer set search_path = '' as $$
  select a.starts_at, a.ends_at, 'appointment'
  from public.appointments a
  where a.staff_member_id = p_staff and a.deleted_at is null
    and a.status in ('active', 'confirmed', 'reschedule_requested')
    and a.starts_at < p_to and a.ends_at > p_from
    and a.id is distinct from p_exclude_appointment
  union all
  select t.starts_at, t.ends_at, 'blocked'
  from public.blocked_time t
  where t.staff_member_id = p_staff and t.starts_at < p_to and t.ends_at > p_from
$$;

-- Free slot starts of a given duration. Candidates every `step` minutes from the start of each
-- working interval; the slot must fit inside the interval and keep `buffer` minutes from busy time.
create or replace function app.compute_slots(
  p_staff uuid, p_date_from date, p_date_to date, p_duration_minutes int,
  p_not_before timestamptz, p_exclude_appointment uuid default null
) returns table (starts_at timestamptz, ends_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_step int; v_buffer int;
begin
  if p_duration_minutes is null or p_duration_minutes < 5 or p_duration_minutes > 720 then
    perform app.raise_error('NF_VALIDATION', 'Duration must be 5–720 minutes');
  end if;
  if p_date_to < p_date_from or p_date_to - p_date_from > 62 then
    perform app.raise_error('NF_VALIDATION', 'Date range must be 0–62 days');
  end if;
  select s.slot_step_minutes, s.buffer_minutes into v_step, v_buffer
  from public.business_members m join public.business_settings s on s.business_id = m.business_id where m.id = p_staff;
  v_step := coalesce(v_step, 15); v_buffer := coalesce(v_buffer, 0);

  return query
  with work as (select * from app.staff_work_intervals(p_staff, p_date_from, p_date_to)),
  busy as (
    select b.starts_at - make_interval(mins => v_buffer) as s, b.ends_at + make_interval(mins => v_buffer) as e
    from app.staff_busy(p_staff, (p_date_from - 1)::timestamptz, (p_date_to + 2)::timestamptz, p_exclude_appointment) b
  ),
  cand as (
    select w.starts_at + make_interval(mins => n * v_step) as s
    from work w, generate_series(0, (extract(epoch from (w.ends_at - w.starts_at)) / 60 / v_step)::int) n
  )
  select distinct c.s, c.s + make_interval(mins => p_duration_minutes)
  from cand c
  where c.s >= p_not_before
    and exists (select 1 from work w where c.s >= w.starts_at and c.s + make_interval(mins => p_duration_minutes) <= w.ends_at)
    and not exists (select 1 from busy b where b.s < c.s + make_interval(mins => p_duration_minutes) and b.e > c.s)
  order by 1;
end $$;

create or replace function public.get_available_slots(
  p_business_id uuid, p_staff_member_id uuid, p_date_from date, p_date_to date, p_duration_minutes int,
  p_exclude_appointment_id uuid default null
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_user();
  if not app.is_member(p_business_id)
     or not exists (select 1 from public.business_members where id = p_staff_member_id and business_id = p_business_id) then
    perform app.raise_error('NF_FORBIDDEN');
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('starts_at', s.starts_at, 'ends_at', s.ends_at) order by s.starts_at)
    from app.compute_slots(p_staff_member_id, p_date_from, p_date_to, p_duration_minutes, now(), p_exclude_appointment_id) s), '[]'::jsonb);
end $$;

-- Replace a staff member's weekly hours atomically (avoids transient overlap errors while editing).
-- p_hours: [{weekday: 1..7, start: "09:00", end: "13:00"}, ...]
create or replace function public.set_working_hours(p_staff_member_id uuid, p_hours jsonb)
returns setof public.working_hours
language plpgsql security invoker set search_path = '' as $$
declare v_business uuid;
begin
  perform app.require_user();
  select business_id into v_business from public.business_members where id = p_staff_member_id;
  if v_business is null or not app.can_write_staff_calendar(v_business, p_staff_member_id) then
    perform app.raise_error('NF_FORBIDDEN');
  end if;
  if jsonb_typeof(p_hours) <> 'array' then perform app.raise_error('NF_VALIDATION'); end if;
  delete from public.working_hours where staff_member_id = p_staff_member_id;
  begin
    insert into public.working_hours (business_id, staff_member_id, weekday, start_time, end_time)
    select v_business, p_staff_member_id, (h ->> 'weekday')::smallint, (h ->> 'start')::time, (h ->> 'end')::time
    from jsonb_array_elements(p_hours) h;
  exception
    when exclusion_violation then perform app.raise_error('NF_HOURS_OVERLAP');
    when check_violation then perform app.raise_error('NF_VALIDATION', 'End must be after start');
  end;
  return query select * from public.working_hours where staff_member_id = p_staff_member_id order by weekday, start_time;
end $$;


-- Date exception (spec §16 «Исключения по конкретным датам»): replaces the day's rows atomically.
-- p_intervals: [] with p_closed = true for a day off, or [{start, end}, ...] for custom hours.
create or replace function public.set_day_exception(
  p_staff_member_id uuid, p_date date, p_closed boolean, p_intervals jsonb default '[]', p_note text default null
) returns setof public.availability
language plpgsql security invoker set search_path = '' as $$
declare v_business uuid;
begin
  perform app.require_user();
  select business_id into v_business from public.business_members where id = p_staff_member_id;
  if v_business is null or not app.can_write_staff_calendar(v_business, p_staff_member_id) then perform app.raise_error('NF_FORBIDDEN'); end if;
  if not p_closed and jsonb_array_length(coalesce(p_intervals, '[]')) = 0 then perform app.raise_error('NF_VALIDATION'); end if;
  delete from public.availability where staff_member_id = p_staff_member_id and date = p_date;
  begin
    if p_closed then
      insert into public.availability (business_id, staff_member_id, date, is_closed, note)
      values (v_business, p_staff_member_id, p_date, true, nullif(trim(p_note), ''));
    else
      insert into public.availability (business_id, staff_member_id, date, is_closed, start_time, end_time, note)
      select v_business, p_staff_member_id, p_date, false, (i ->> 'start')::time, (i ->> 'end')::time, nullif(trim(p_note), '')
      from jsonb_array_elements(p_intervals) i;
    end if;
  exception when check_violation then perform app.raise_error('NF_VALIDATION', 'End must be after start');
  end;
  if not p_closed and exists (
    select 1 from public.availability a join public.availability b on a.staff_member_id = b.staff_member_id and a.date = b.date and a.id < b.id
    where a.staff_member_id = p_staff_member_id and a.date = p_date and a.start_time < b.end_time and b.start_time < a.end_time) then
    perform app.raise_error('NF_HOURS_OVERLAP');
  end if;
  return query select * from public.availability where staff_member_id = p_staff_member_id and date = p_date order by start_time;
end $$;

------------------------------------------------------------------------------
-- Appointments
------------------------------------------------------------------------------
-- Raises NF_TIME_BLOCKED when [s,e) intersects blocked time of the staff member.
create or replace function app.assert_not_blocked(p_staff uuid, p_starts timestamptz, p_ends timestamptz)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if exists (select 1 from public.blocked_time t where t.staff_member_id = p_staff and t.starts_at < p_ends and t.ends_at > p_starts) then
    perform app.raise_error('NF_TIME_BLOCKED');
  end if;
end $$;

create or replace function app.write_appointment_services(p_appointment public.appointments, p_service_ids uuid[])
returns table (total_price bigint, total_minutes int)
language plpgsql security invoker set search_path = '' as $$
declare v_count int;
begin
  delete from public.appointment_services where appointment_id = p_appointment.id;
  if coalesce(cardinality(p_service_ids), 0) = 0 then
    return query select 0::bigint, 0; return;
  end if;
  select count(*) into v_count from public.services s
  where s.id = any(p_service_ids) and s.business_id = p_appointment.business_id and s.deleted_at is null;
  if v_count <> cardinality(array(select distinct unnest(p_service_ids))) then
    perform app.raise_error('NF_SERVICE_NOT_FOUND');
  end if;
  insert into public.appointment_services (appointment_id, business_id, service_id, name, price_minor, duration_minutes, sort_order)
  select p_appointment.id, p_appointment.business_id, s.id, s.name, s.price_minor, s.duration_minutes, x.ord
  from unnest(p_service_ids) with ordinality x(id, ord) join public.services s on s.id = x.id;
  return query select coalesce(sum(price_minor), 0)::bigint, coalesce(sum(duration_minutes), 0)::int
    from public.appointment_services where appointment_id = p_appointment.id;
end $$;

-- Create an appointment (spec §7.2). Duration/price default to the sum of the services.
-- Conflicts with other appointments are refused by the exclusion constraint unless the master
-- explicitly passes p_allow_overlap (spec §7.4); blocked time likewise.
create or replace function public.create_appointment(
  p_business_id uuid,
  p_client_id uuid,
  p_starts_at timestamptz,
  p_service_ids uuid[] default '{}',
  p_staff_member_id uuid default null,
  p_duration_minutes int default null,
  p_price_minor bigint default null,
  p_note text default null,
  p_allow_overlap boolean default false,
  p_client_request_id uuid default null
) returns public.appointments
language plpgsql security invoker set search_path = '' as $$
declare
  v_staff uuid := coalesce(p_staff_member_id, app.my_member_id(p_business_id));
  v_currency char(3);
  v_appt public.appointments;
  v_sum record;
  v_minutes int;
begin
  perform app.require_user();
  if p_client_request_id is not null then
    select * into v_appt from public.appointments where business_id = p_business_id and client_request_id = p_client_request_id;
    if v_appt.id is not null then return v_appt; end if; -- idempotent retry
  end if;
  if v_staff is null or not app.can_write_staff_calendar(p_business_id, v_staff) then
    perform app.raise_error('NF_FORBIDDEN');
  end if;
  if coalesce(cardinality(p_service_ids), 0) = 0 and p_duration_minutes is null then
    perform app.raise_error('NF_VALIDATION', 'Choose a service or a duration');
  end if;
  select currency into v_currency from public.businesses where id = p_business_id;
  perform set_config('nailflow.actor', 'master', true);

  -- Insert with a provisional length, then write service snapshots and fix totals.
  begin
    insert into public.appointments (business_id, staff_member_id, client_id, starts_at, ends_at, source, currency, note,
                                     allow_overlap, client_request_id, created_by)
    values (p_business_id, v_staff, p_client_id, p_starts_at, p_starts_at + interval '5 minutes', 'master', v_currency,
            nullif(trim(p_note), ''), p_allow_overlap, p_client_request_id, auth.uid())
    returning * into v_appt;
    select * into v_sum from app.write_appointment_services(v_appt, p_service_ids);
    v_minutes := coalesce(p_duration_minutes, v_sum.total_minutes);
    if v_minutes < 5 or v_minutes > 960 then perform app.raise_error('NF_VALIDATION', 'Invalid duration'); end if;
    if not p_allow_overlap then
      perform app.assert_not_blocked(v_staff, p_starts_at, p_starts_at + make_interval(mins => v_minutes));
    end if;
    update public.appointments set ends_at = p_starts_at + make_interval(mins => v_minutes),
      price_minor = coalesce(p_price_minor, v_sum.total_price)
    where id = v_appt.id returning * into v_appt;
  exception when exclusion_violation then
    perform app.raise_error('NF_APPOINTMENT_CONFLICT');
  end;
  return v_appt;
end $$;

-- Edit / reschedule by the master. A pending reschedule request is resolved (back to active)
-- when the time changes.
create or replace function public.update_appointment(
  p_appointment_id uuid,
  p_starts_at timestamptz default null,
  p_staff_member_id uuid default null,
  p_service_ids uuid[] default null,
  p_duration_minutes int default null,
  p_price_minor bigint default null,
  p_note text default null,
  p_allow_overlap boolean default null
) returns public.appointments
language plpgsql security invoker set search_path = '' as $$
declare
  a public.appointments;
  v_sum record;
  v_minutes int;
  v_start timestamptz;
  v_staff uuid;
begin
  perform app.require_user();
  select * into a from public.appointments where id = p_appointment_id and deleted_at is null for update;
  if a.id is null then perform app.raise_error('NF_NOT_FOUND'); end if;
  if a.status not in ('active', 'confirmed', 'reschedule_requested') then perform app.raise_error('NF_APPOINTMENT_CLOSED'); end if;
  v_staff := coalesce(p_staff_member_id, a.staff_member_id);
  if not app.can_write_staff_calendar(a.business_id, a.staff_member_id) or not app.can_write_staff_calendar(a.business_id, v_staff) then
    perform app.raise_error('NF_FORBIDDEN');
  end if;
  perform set_config('nailflow.actor', 'master', true);
  v_start := coalesce(p_starts_at, a.starts_at);
  begin
    if p_service_ids is not null then
      select * into v_sum from app.write_appointment_services(a, p_service_ids);
    else
      select coalesce(sum(price_minor), 0)::bigint as total_price, coalesce(sum(duration_minutes), 0)::int as total_minutes
        into v_sum from public.appointment_services where appointment_id = a.id;
    end if;
    v_minutes := coalesce(p_duration_minutes,
      case when p_service_ids is not null and v_sum.total_minutes > 0 then v_sum.total_minutes
           else (extract(epoch from a.ends_at - a.starts_at) / 60)::int end);
    if not coalesce(p_allow_overlap, a.allow_overlap) then
      perform app.assert_not_blocked(v_staff, v_start, v_start + make_interval(mins => v_minutes));
    end if;
    update public.appointments set
      starts_at = v_start,
      ends_at = v_start + make_interval(mins => v_minutes),
      staff_member_id = v_staff,
      price_minor = coalesce(p_price_minor, case when p_service_ids is not null then v_sum.total_price else a.price_minor end),
      note = case when p_note is null then a.note else nullif(trim(p_note), '') end,
      allow_overlap = coalesce(p_allow_overlap, a.allow_overlap),
      status = case when a.status = 'reschedule_requested' and (v_start <> a.starts_at or v_staff <> a.staff_member_id)
                    then 'active'::public.appointment_status else a.status end,
      reschedule_note = case when a.status = 'reschedule_requested' and v_start <> a.starts_at then null else a.reschedule_note end
    where id = a.id returning * into a;
  exception when exclusion_violation then
    perform app.raise_error('NF_APPOINTMENT_CONFLICT');
  end;
  return a;
end $$;

-- Status changes other than completion (completion goes through complete_visit).
-- Correcting completed ↔ no_show is allowed to managers within 48 h after the appointment.
create or replace function public.change_appointment_status(
  p_appointment_id uuid, p_status public.appointment_status, p_reason text default null
) returns public.appointments
language plpgsql security invoker set search_path = '' as $$
declare a public.appointments;
begin
  perform app.require_user();
  select * into a from public.appointments where id = p_appointment_id and deleted_at is null for update;
  if a.id is null then perform app.raise_error('NF_NOT_FOUND'); end if;
  if not app.can_write_staff_calendar(a.business_id, a.staff_member_id) then perform app.raise_error('NF_FORBIDDEN'); end if;
  if p_status = 'completed' and a.status <> 'no_show' then
    perform app.raise_error('NF_VALIDATION', 'Use complete_visit to complete an appointment');
  end if;
  if a.status in ('completed', 'no_show') and (not app.is_manager(a.business_id) or now() > a.ends_at + interval '48 hours') then
    perform app.raise_error('NF_INVALID_STATUS_TRANSITION');
  end if;
  if p_status = 'no_show' and a.starts_at > now() then
    perform app.raise_error('NF_VALIDATION', 'A future appointment cannot be a no-show');
  end if;
  perform set_config('nailflow.actor', 'master', true);
  begin
    update public.appointments set status = p_status,
      cancellation_reason = case when p_status = 'cancelled' then left(p_reason, 500) else cancellation_reason end,
      cancelled_by = case when p_status = 'cancelled' then 'master'::public.actor_type else cancelled_by end,
      reschedule_note = case when p_status = 'reschedule_requested' then left(p_reason, 500) else reschedule_note end
    where id = a.id returning * into a;
  exception when exclusion_violation then
    perform app.raise_error('NF_APPOINTMENT_CONFLICT'); -- e.g. reactivating into an occupied slot
  end;
  if p_status = 'no_show' then
    -- A no-show has no visit; drop a visit created by an earlier completion.
    delete from public.client_visits where appointment_id = a.id;
  end if;
  return a;
end $$;

-- Complete a visit (spec §26 steps 16–19): status completed, visit history row, optional payment
-- recorded as income. Idempotent: repeating it updates the visit but never duplicates income.
create or replace function public.complete_visit(
  p_appointment_id uuid,
  p_price_minor bigint default null,
  p_payment_method public.payment_method default null,
  p_tip_minor bigint default 0,
  p_master_note text default null
) returns public.client_visits
language plpgsql security invoker set search_path = '' as $$
declare
  a public.appointments;
  v public.client_visits;
  v_summary text;
begin
  perform app.require_user();
  select * into a from public.appointments where id = p_appointment_id and deleted_at is null for update;
  if a.id is null then perform app.raise_error('NF_NOT_FOUND'); end if;
  if not app.can_write_staff_calendar(a.business_id, a.staff_member_id) then perform app.raise_error('NF_FORBIDDEN'); end if;
  if a.status = 'cancelled' then perform app.raise_error('NF_INVALID_STATUS_TRANSITION'); end if;
  if a.starts_at > now() + interval '1 hour' then perform app.raise_error('NF_VALIDATION', 'A future appointment cannot be completed'); end if;
  if p_price_minor is not null and p_price_minor < 0 then perform app.raise_error('NF_VALIDATION'); end if;
  perform set_config('nailflow.actor', 'master', true);

  update public.appointments set status = 'completed', price_minor = coalesce(p_price_minor, price_minor),
    payment_status = case when p_payment_method is not null then 'paid'::public.payment_status else payment_status end
  where id = a.id returning * into a;

  select coalesce(string_agg(name, ', ' order by sort_order), '') into v_summary from public.appointment_services where appointment_id = a.id;
  insert into public.client_visits (business_id, client_id, appointment_id, staff_member_id, visited_at, service_summary,
                                    price_minor, currency, duration_minutes, master_note)
  values (a.business_id, a.client_id, a.id, a.staff_member_id, a.starts_at, coalesce(nullif(v_summary, ''), '—'),
          a.price_minor, a.currency, (extract(epoch from a.ends_at - a.starts_at) / 60)::int, nullif(trim(p_master_note), ''))
  on conflict (appointment_id) do update set price_minor = excluded.price_minor,
    master_note = coalesce(excluded.master_note, client_visits.master_note), service_summary = excluded.service_summary
  returning * into v;

  if p_payment_method is not null and a.price_minor > 0
     and not exists (select 1 from public.financial_transactions t where t.appointment_id = a.id and t.type = 'income' and t.deleted_at is null and not t.is_deposit) then
    insert into public.financial_transactions (business_id, type, amount_minor, tip_minor, currency, occurred_at, payment_method,
                                               appointment_id, client_id, staff_member_id, description, created_by)
    values (a.business_id, 'income', a.price_minor, greatest(coalesce(p_tip_minor, 0), 0), a.currency, now(), p_payment_method,
            a.id, a.client_id, a.staff_member_id, v_summary, auth.uid());
  end if;
  return v;
end $$;

-- Repeat booking (spec §7.5): every N weeks, K occurrences. Each occurrence is created in its own
-- subtransaction; conflicts are reported, never silently overlapped.
create or replace function public.create_appointment_series(
  p_business_id uuid, p_client_id uuid, p_first_starts_at timestamptz, p_every_weeks int, p_count int,
  p_service_ids uuid[] default '{}', p_staff_member_id uuid default null, p_duration_minutes int default null,
  p_price_minor bigint default null, p_note text default null
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_tz text;
  v_local timestamp;
  v_start timestamptz;
  v_created jsonb := '[]'::jsonb;
  v_conflicts jsonb := '[]'::jsonb;
  v_appt public.appointments;
begin
  perform app.require_user();
  if p_every_weeks not between 1 and 12 or p_count not between 1 and 26 then perform app.raise_error('NF_VALIDATION'); end if;
  select timezone into v_tz from public.businesses where id = p_business_id;
  v_local := p_first_starts_at at time zone v_tz; -- keep the same local wall-clock time across DST
  for i in 0 .. p_count - 1 loop
    v_start := (v_local + make_interval(weeks => i * p_every_weeks)) at time zone v_tz;
    begin
      v_appt := public.create_appointment(p_business_id, p_client_id, v_start, p_service_ids, p_staff_member_id,
                                          p_duration_minutes, p_price_minor, p_note, false, null);
      v_created := v_created || jsonb_build_object('id', v_appt.id, 'starts_at', v_appt.starts_at);
    exception when sqlstate 'P0001' then
      if sqlerrm in ('NF_APPOINTMENT_CONFLICT', 'NF_TIME_BLOCKED') then
        v_conflicts := v_conflicts || jsonb_build_object('starts_at', v_start, 'code', sqlerrm);
      else
        raise;
      end if;
    end;
  end loop;
  return jsonb_build_object('created', v_created, 'conflicts', v_conflicts);
end $$;

------------------------------------------------------------------------------
-- Appointment read models
------------------------------------------------------------------------------
create or replace function app.appointment_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', a.id, 'business_id', a.business_id, 'staff_member_id', a.staff_member_id, 'staff_name', m.display_name,
    'starts_at', a.starts_at, 'ends_at', a.ends_at, 'status', a.status, 'source', a.source,
    'price_minor', a.price_minor, 'currency', a.currency, 'note', a.note, 'client_comment', a.client_comment,
    'reschedule_note', a.reschedule_note, 'cancellation_reason', a.cancellation_reason,
    'payment_status', a.payment_status, 'allow_overlap', a.allow_overlap, 'confirmed_at', a.confirmed_at,
    'client', jsonb_build_object('id', c.id, 'first_name', c.first_name, 'last_name', c.last_name, 'phone', c.phone,
                                 'important_note', c.important_note),
    'preferences', (select jsonb_build_object('drink', p.drink, 'drink_preparation', p.drink_preparation, 'colors', p.colors,
                      'nail_shapes', p.nail_shapes, 'movie_preference', p.movie_preference, 'no_movies', p.no_movies,
                      'conversation', p.conversation)
                    from public.client_preferences p where p.client_id = c.id),
    'services', coalesce((select jsonb_agg(jsonb_build_object('service_id', s.service_id, 'name', s.name, 'price_minor', s.price_minor,
                      'duration_minutes', s.duration_minutes) order by s.sort_order)
                    from public.appointment_services s where s.appointment_id = a.id), '[]'::jsonb),
    'visit_id', (select v.id from public.client_visits v where v.appointment_id = a.id)
  )
  from public.appointments a
  join public.clients c on c.id = a.client_id
  join public.business_members m on m.id = a.staff_member_id
  where a.id = p_id
$$;

create or replace function public.get_appointment(p_appointment_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_business uuid;
begin
  perform app.require_user();
  select business_id into v_business from public.appointments where id = p_appointment_id and deleted_at is null;
  if v_business is null or not app.is_member(v_business) then perform app.raise_error('NF_NOT_FOUND'); end if;
  return app.appointment_json(p_appointment_id) || jsonb_build_object(
    'history', coalesce((select jsonb_agg(jsonb_build_object('from', h.from_status, 'to', h.to_status, 'actor', h.actor,
                 'reason', h.reason, 'at', h.created_at) order by h.created_at)
               from public.appointment_status_history h where h.appointment_id = p_appointment_id), '[]'::jsonb));
end $$;

-- Calendar for day / week / month views (spec §7.1): appointments, blocked time, working
-- intervals and closed days, all in one round-trip. Dates are business-local.
create or replace function public.get_calendar(p_business_id uuid, p_from date, p_to date, p_staff_member_id uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_tz text;
  v_from timestamptz; v_to timestamptz;
begin
  perform app.require_user();
  if not app.is_member(p_business_id) then perform app.raise_error('NF_FORBIDDEN'); end if;
  if p_to < p_from or p_to - p_from > 42 then perform app.raise_error('NF_VALIDATION', 'Range must be 0–42 days'); end if;
  select timezone into v_tz from public.businesses where id = p_business_id;
  v_from := p_from::timestamp at time zone v_tz;
  v_to := (p_to + 1)::timestamp at time zone v_tz;
  return jsonb_build_object(
    'timezone', v_tz,
    'appointments', coalesce((select jsonb_agg(app.appointment_json(a.id) order by a.starts_at)
       from public.appointments a
       where a.business_id = p_business_id and a.deleted_at is null and a.starts_at < v_to and a.ends_at > v_from
         and (p_staff_member_id is null or a.staff_member_id = p_staff_member_id)), '[]'::jsonb),
    'blocked', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'staff_member_id', t.staff_member_id, 'kind', t.kind,
         'starts_at', t.starts_at, 'ends_at', t.ends_at, 'reason', t.reason) order by t.starts_at)
       from public.blocked_time t
       where t.business_id = p_business_id and t.starts_at < v_to and t.ends_at > v_from
         and (p_staff_member_id is null or t.staff_member_id = p_staff_member_id)), '[]'::jsonb),
    'work', coalesce((select jsonb_agg(jsonb_build_object('staff_member_id', m.id, 'day', w.day, 'starts_at', w.starts_at, 'ends_at', w.ends_at)
         order by w.starts_at)
       from public.business_members m, app.staff_work_intervals(m.id, p_from, p_to) w
       where m.business_id = p_business_id and m.is_active and (p_staff_member_id is null or m.id = p_staff_member_id)), '[]'::jsonb),
    'exceptions', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'staff_member_id', x.staff_member_id, 'date', x.date,
         'is_closed', x.is_closed, 'start_time', x.start_time, 'end_time', x.end_time, 'note', x.note) order by x.date)
       from public.availability x
       where x.business_id = p_business_id and x.date between p_from and p_to
         and (p_staff_member_id is null or x.staff_member_id = p_staff_member_id)), '[]'::jsonb)
  );
end $$;

------------------------------------------------------------------------------
-- CRM: metrics & segments (spec §8.1, §8.2 «Метрики», §9)
------------------------------------------------------------------------------
create or replace function app.days_until_birthday(p_birth date, p_today date) returns int
language sql immutable as $$
  -- 29 Feb birthdays are celebrated on 28 Feb in non-leap years.
  select min(d - p_today)::int from (
    select make_date(y, extract(month from p_birth)::int,
             case when extract(month from p_birth) = 2 and extract(day from p_birth) = 29
                       and not (y % 4 = 0 and (y % 100 <> 0 or y % 400 = 0)) then 28 else extract(day from p_birth)::int end) as d
    from (values (extract(year from p_today)::int), (extract(year from p_today)::int + 1)) t(y)
  ) x where d >= p_today
$$;

create or replace function app.client_metrics(p_business_id uuid)
returns table (
  client_id uuid, visits_count int, total_paid_minor bigint, avg_check_minor bigint, avg_interval_days numeric,
  last_visit_at timestamptz, next_appointment_at timestamptz, cancellations int, no_shows int, segments text[]
)
language sql stable security definer set search_path = '' as $$
  with s as (select * from public.business_settings where business_id = p_business_id),
  v as (
    select cv.client_id, count(*)::int as n, avg(cv.price_minor)::bigint as avg_check, max(cv.visited_at) as last_at,
           case when count(*) > 1 then extract(epoch from max(cv.visited_at) - min(cv.visited_at)) / 86400 / (count(*) - 1) end as avg_int
    from public.client_visits cv where cv.business_id = p_business_id group by cv.client_id
  ),
  pay as (
    select t.client_id, sum(case when t.type = 'income' then t.amount_minor else -t.amount_minor end)::bigint as paid
    from public.financial_transactions t where t.business_id = p_business_id and t.deleted_at is null and t.client_id is not null
    group by t.client_id
  ),
  ap as (
    select a.client_id,
      min(a.starts_at) filter (where a.starts_at > now() and a.status in ('active', 'confirmed', 'reschedule_requested')) as next_at,
      count(*) filter (where a.status = 'cancelled')::int as cancels,
      count(*) filter (where a.status = 'no_show')::int as no_shows
    from public.appointments a where a.business_id = p_business_id and a.deleted_at is null group by a.client_id
  ),
  base as (
    select c.id, c.created_at, c.birth_date, coalesce(v.n, 0) as n, coalesce(pay.paid, 0) as paid, v.avg_check, round(v.avg_int, 1) as avg_int,
           v.last_at, ap.next_at, coalesce(ap.cancels, 0) as cancels, coalesce(ap.no_shows, 0) as no_shows,
           extract(epoch from now() - v.last_at) / 86400 as days_since
    from public.clients c
    left join v on v.client_id = c.id left join pay on pay.client_id = c.id left join ap on ap.client_id = c.id
    where c.business_id = p_business_id and c.deleted_at is null
  )
  select b.id, b.n, b.paid, b.avg_check, b.avg_int, b.last_at, b.next_at, b.cancels, b.no_shows,
    array_remove(array[
      case when (b.n = 0 and b.created_at > now() - interval '30 days') or (b.n = 1 and b.last_at > now() - interval '30 days') then 'new' end,
      case when b.n >= 3 and (b.days_since is null or b.days_since <= s.lapsed_after_days) then 'regular' end,
      case when b.n >= 2 and b.next_at is null and b.avg_int is not null and b.avg_int > 0
                and b.days_since > b.avg_int * s.time_to_book_factor and b.days_since <= s.lapsed_after_days then 'time_to_book' end,
      case when b.n >= 1 and b.next_at is null and b.days_since > s.lapsed_after_days then 'lapsed' end,
      case when b.no_shows > 0 then 'no_show' end,
      case when b.birth_date is not null and app.days_until_birthday(b.birth_date, (now() at time zone (select timezone from public.businesses where id = p_business_id))::date) <= 14 then 'birthday' end
    ], null)
  from base b cross join s
$$;

create or replace function public.search_clients(
  p_business_id uuid, p_query text default null, p_segment text default null,
  p_sort text default 'name', p_limit int default 50, p_offset int default 0
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_q text := nullif(trim(lower(coalesce(p_query, ''))), ''); v_digits text;
begin
  perform app.require_user();
  if not app.is_member(p_business_id) then perform app.raise_error('NF_FORBIDDEN'); end if;
  v_digits := nullif(regexp_replace(coalesce(v_q, ''), '[^0-9]', '', 'g'), '');
  return jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(row_to_json(r)::jsonb) from (
        select c.id, c.first_name, c.last_name, c.phone, c.instagram, c.birth_date, c.created_at,
               m.visits_count, m.total_paid_minor, m.last_visit_at, m.next_appointment_at, m.segments,
               exists (select 1 from public.client_business_links l where l.client_id = c.id and l.status = 'active') as has_app
        from public.clients c join app.client_metrics(p_business_id) m on m.client_id = c.id
        where (v_q is null or lower(c.first_name || ' ' || coalesce(c.last_name, '')) like '%' || v_q || '%'
               or lower(coalesce(c.last_name, '') || ' ' || c.first_name) like '%' || v_q || '%'
               or (v_digits is not null and length(v_digits) >= 3 and c.phone like '%' || v_digits || '%')
               or lower(coalesce(c.instagram, '')) like '%' || ltrim(v_q, '@') || '%')
          and (p_segment is null or p_segment = any(m.segments))
        order by
          case when p_sort = 'last_visit' then m.last_visit_at end desc nulls last,
          case when p_sort = 'visits' then m.visits_count end desc,
          case when p_sort = 'spent' then m.total_paid_minor end desc,
          case when p_sort = 'created' then c.created_at end desc,
          lower(c.first_name), lower(coalesce(c.last_name, '')), c.id
        limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)
      ) r), '[]'::jsonb),
    'segment_counts', (select jsonb_build_object(
        'all', count(*),
        'new', count(*) filter (where 'new' = any(segments)),
        'regular', count(*) filter (where 'regular' = any(segments)),
        'time_to_book', count(*) filter (where 'time_to_book' = any(segments)),
        'lapsed', count(*) filter (where 'lapsed' = any(segments)),
        'no_show', count(*) filter (where 'no_show' = any(segments)),
        'birthday', count(*) filter (where 'birthday' = any(segments)))
      from app.client_metrics(p_business_id))
  );
end $$;

-- Full client card (spec §8.2). Health notes only for those allowed (owner/admin or the master
-- who serves the client) and only while consent is active.
create or replace function public.get_client_card(p_client_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.clients; v_health boolean;
begin
  perform app.require_user();
  select * into c from public.clients where id = p_client_id and deleted_at is null;
  if c.id is null or not app.is_member(c.business_id) then perform app.raise_error('NF_NOT_FOUND'); end if;
  v_health := app.can_access_health(c.business_id, c.id);
  return jsonb_build_object(
    'client', to_jsonb(c),
    'has_app', exists (select 1 from public.client_business_links l where l.client_id = c.id and l.status = 'active'),
    'preferences', (select to_jsonb(p) from public.client_preferences p where p.client_id = c.id),
    'metrics', (select to_jsonb(m) from app.client_metrics(c.business_id) m where m.client_id = c.id),
    'notes', coalesce((select jsonb_agg(to_jsonb(n) order by n.is_pinned desc, n.created_at desc)
       from public.client_notes n where n.client_id = c.id and n.deleted_at is null), '[]'::jsonb),
    'health', jsonb_build_object(
       'can_access', v_health,
       'consent', app.client_has_consent(c.id, 'health_data'),
       'notes', case when v_health then coalesce((select jsonb_agg(to_jsonb(h) order by h.created_at desc)
          from public.client_health_notes h where h.client_id = c.id), '[]'::jsonb) else '[]'::jsonb end),
    'consents', coalesce((select jsonb_object_agg(t.consent_type, t.granted) from (
       select distinct on (r.consent_type) r.consent_type, r.granted from public.consent_records r
       where r.client_id = c.id order by r.consent_type, r.created_at desc) t), '{}'::jsonb),
    'visits', coalesce((select jsonb_agg(jsonb_build_object(
         'id', v.id, 'visited_at', v.visited_at, 'service_summary', v.service_summary, 'price_minor', v.price_minor,
         'currency', v.currency, 'duration_minutes', v.duration_minutes, 'master_note', v.master_note,
         'appointment_id', v.appointment_id, 'status', a.status,
         'photos', coalesce((select jsonb_agg(jsonb_build_object('id', ph.id, 'storage_path', ph.storage_path,
                      'is_shared_with_client', ph.is_shared_with_client) order by ph.created_at)
                    from public.visit_photos ph where ph.visit_id = v.id), '[]'::jsonb),
         'next_appointment_at', (select min(n.starts_at) from public.appointments n where n.client_id = c.id and n.deleted_at is null
                                 and n.starts_at > v.visited_at and n.status in ('active', 'confirmed', 'reschedule_requested', 'completed'))
       ) order by v.visited_at desc)
       from public.client_visits v left join public.appointments a on a.id = v.appointment_id where v.client_id = c.id), '[]'::jsonb),
    'upcoming', coalesce((select jsonb_agg(app.appointment_json(a.id) order by a.starts_at)
       from public.appointments a where a.client_id = c.id and a.deleted_at is null and a.ends_at > now()
         and a.status in ('active', 'confirmed', 'reschedule_requested')), '[]'::jsonb)
  );
end $$;

-- Autofill for the new-appointment form (spec §7.2): last services, price, usual duration, prefs.
create or replace function public.get_appointment_defaults(p_client_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.clients; v_last uuid;
begin
  perform app.require_user();
  select * into c from public.clients where id = p_client_id and deleted_at is null;
  if c.id is null or not app.is_member(c.business_id) then perform app.raise_error('NF_NOT_FOUND'); end if;
  select a.id into v_last from public.appointments a
  where a.client_id = c.id and a.deleted_at is null and a.status in ('completed', 'active', 'confirmed')
  order by a.starts_at desc limit 1;
  return jsonb_build_object(
    'last_appointment_id', v_last,
    'service_ids', coalesce((select jsonb_agg(s.service_id order by s.sort_order) from public.appointment_services s
                             join public.services sv on sv.id = s.service_id and sv.deleted_at is null and sv.is_active
                             where s.appointment_id = v_last), '[]'::jsonb),
    'price_minor', (select price_minor from public.appointments where id = v_last),
    'duration_minutes', (select (extract(epoch from ends_at - starts_at) / 60)::int from public.appointments where id = v_last),
    'staff_member_id', coalesce(c.preferred_staff_member_id, (select staff_member_id from public.appointments where id = v_last)),
    'preferences', (select to_jsonb(p) from public.client_preferences p where p.client_id = c.id),
    'important_note', c.important_note
  );
end $$;

------------------------------------------------------------------------------
-- Dashboard (spec §6)
------------------------------------------------------------------------------
create or replace function public.get_dashboard(p_business_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_tz text; v_currency char(3);
  v_today date; v_staff uuid;
  d0 timestamptz; d1 timestamptz; d2 timestamptz; dprev timestamptz;
  m0 timestamptz; m1 timestamptz; pm0 timestamptz; pm1 timestamptz;
begin
  perform app.require_user();
  if not app.is_member(p_business_id) then perform app.raise_error('NF_FORBIDDEN'); end if;
  select timezone, currency into v_tz, v_currency from public.businesses where id = p_business_id;
  -- Salon masters see their own day; owners, admins and receptionists see the whole business.
  if app.is_member(p_business_id, array['master']::public.business_role[]) then v_staff := app.my_member_id(p_business_id); end if;
  v_today := (now() at time zone v_tz)::date;
  d0 := v_today::timestamp at time zone v_tz;
  d1 := (v_today + 1)::timestamp at time zone v_tz;
  d2 := (v_today + 2)::timestamp at time zone v_tz;
  dprev := (v_today - 1)::timestamp at time zone v_tz;
  m0 := date_trunc('month', v_today)::timestamp at time zone v_tz;
  m1 := d1; -- month to date (inclusive of today)
  pm0 := (date_trunc('month', v_today) - interval '1 month')::timestamp at time zone v_tz;
  -- Same number of days in the previous month for a fair comparison.
  pm1 := least((date_trunc('month', v_today) - interval '1 month' + (v_today - date_trunc('month', v_today)::date + 1) * interval '1 day')::timestamp,
               date_trunc('month', v_today)::timestamp) at time zone v_tz;

  return jsonb_build_object(
    'today', v_today, 'timezone', v_tz, 'currency', v_currency,
    'display_name', (select display_name from public.business_members where business_id = p_business_id and user_id = auth.uid()),
    'revenue', jsonb_build_object(
      'today', app.income_between(p_business_id, d0, d1, v_staff),
      'yesterday', app.income_between(p_business_id, dprev, d0, v_staff),
      'month', app.income_between(p_business_id, m0, m1, v_staff),
      'prev_month', app.income_between(p_business_id, pm0, pm1, v_staff)),
    'visits', jsonb_build_object(
      'month', (select count(*) from public.client_visits v where v.business_id = p_business_id and v.visited_at >= m0 and v.visited_at < m1
                and (v_staff is null or v.staff_member_id = v_staff)),
      'prev_month', (select count(*) from public.client_visits v where v.business_id = p_business_id and v.visited_at >= pm0 and v.visited_at < pm1
                and (v_staff is null or v.staff_member_id = v_staff))),
    'net_profit', case when v_staff is null then jsonb_build_object(
      'month', app.income_between(p_business_id, m0, m1, null) - app.expenses_between(p_business_id, date_trunc('month', v_today)::date, v_today),
      'prev_month', app.income_between(p_business_id, pm0, pm1, null)
                    - app.expenses_between(p_business_id, (date_trunc('month', v_today) - interval '1 month')::date, ((pm1 at time zone v_tz)::date - 1))) end,
    'today_appointments', coalesce((select jsonb_agg(app.appointment_json(a.id) order by a.starts_at)
       from public.appointments a where a.business_id = p_business_id and a.deleted_at is null and a.starts_at >= d0 and a.starts_at < d1
         and a.status <> 'cancelled' and (v_staff is null or a.staff_member_id = v_staff)), '[]'::jsonb),
    'summary', (select jsonb_build_object(
        'today', count(*) filter (where a.starts_at < d1),
        'tomorrow', count(*) filter (where a.starts_at >= d1),
        'confirmed', count(*) filter (where a.status = 'confirmed'),
        'unanswered', count(*) filter (where a.status = 'active'),
        'reschedule_requested', count(*) filter (where a.status = 'reschedule_requested'),
        -- Tomorrow's unconfirmed visits whose client has not been reminded yet.
        'needs_reminder', count(*) filter (where a.starts_at >= d1 and a.status = 'active'
            and not exists (select 1 from public.notification_logs n where n.appointment_id = a.id and n.status in ('sent', 'delivered', 'read'))))
      from public.appointments a where a.business_id = p_business_id and a.deleted_at is null and a.starts_at >= d0 and a.starts_at < d2
        and a.status in ('active', 'confirmed', 'reschedule_requested') and (v_staff is null or a.staff_member_id = v_staff)),
    'reschedule_requests', coalesce((select jsonb_agg(app.appointment_json(a.id) order by a.starts_at)
       from public.appointments a where a.business_id = p_business_id and a.deleted_at is null and a.status = 'reschedule_requested'
         and a.ends_at > now() and (v_staff is null or a.staff_member_id = v_staff)), '[]'::jsonb)
  );
end $$;

create or replace function app.income_between(p_business_id uuid, p_from timestamptz, p_to timestamptz, p_staff uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(case when t.type = 'income' then t.amount_minor + t.tip_minor else -t.amount_minor end), 0)::bigint
  from public.financial_transactions t
  where t.business_id = p_business_id and t.deleted_at is null and t.occurred_at >= p_from and t.occurred_at < p_to
    and (p_staff is null or t.staff_member_id = p_staff)
$$;

create or replace function app.expenses_between(p_business_id uuid, p_from date, p_to date)
returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(e.amount_minor), 0)::bigint from public.expenses e
  where e.business_id = p_business_id and e.deleted_at is null and e.status = 'paid'
    and coalesce(e.paid_at, e.expense_date) between p_from and p_to
$$;

------------------------------------------------------------------------------
-- get_my_context v2: memberships also carry the business country (phone normalization default).
------------------------------------------------------------------------------
create or replace function public.get_my_context() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'profile', (select to_jsonb(p) from public.profiles p where p.id = auth.uid()),
    'memberships', coalesce((
      select jsonb_agg(jsonb_build_object(
        'member_id', m.id, 'business_id', b.id, 'business_name', b.name, 'role', m.role,
        'currency', b.currency, 'timezone', b.timezone, 'type', b.type, 'country', b.country,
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
-- Grants
------------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'get_available_slots(uuid, uuid, date, date, int, uuid)',
    'set_working_hours(uuid, jsonb)', 'set_day_exception(uuid, date, boolean, jsonb, text)',
    'create_appointment(uuid, uuid, timestamptz, uuid[], uuid, int, bigint, text, boolean, uuid)',
    'update_appointment(uuid, timestamptz, uuid, uuid[], int, bigint, text, boolean)',
    'change_appointment_status(uuid, public.appointment_status, text)',
    'complete_visit(uuid, bigint, public.payment_method, bigint, text)',
    'create_appointment_series(uuid, uuid, timestamptz, int, int, uuid[], uuid, int, bigint, text)',
    'get_appointment(uuid)', 'get_calendar(uuid, date, date, uuid)',
    'search_clients(uuid, text, text, text, int, int)', 'get_client_card(uuid)', 'get_appointment_defaults(uuid)',
    'get_dashboard(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
-- No blanket grant on schema app: service-only functions (e.g. Academy money functions) must stay revoked.
