-- NAILFLOW · 0008 · Row Level Security for every table in public.
-- Role matrix: docs/SECURITY.md. service_role bypasses RLS (Edge Functions only, never shipped to devices).

------------------------------------------------------------------------------
-- Write-capability helpers
------------------------------------------------------------------------------
-- A member may write tenant data only while the business has an active entitlement (trial/paid).
create or replace function app.can_write(p_business_id uuid, p_roles public.business_role[] default null)
returns boolean language sql stable as $$
  select app.is_member(p_business_id, p_roles) and app.business_has_access(p_business_id)
$$;

-- Staff may write an appointment if manager/receptionist, or it is their own calendar.
create or replace function app.can_write_staff_calendar(p_business_id uuid, p_staff_member_id uuid)
returns boolean language sql stable as $$
  select app.can_write(p_business_id, array['owner', 'admin', 'receptionist']::public.business_role[])
      or (app.can_write(p_business_id, array['master']::public.business_role[])
          and p_staff_member_id = app.my_member_id(p_business_id))
$$;

-- Health notes: owner/admin, or a master who has served / is serving this client. Never receptionist.
create or replace function app.can_access_health(p_business_id uuid, p_client_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_member(p_business_id, array['owner', 'admin']::public.business_role[])
      or (app.is_member(p_business_id, array['master']::public.business_role[])
          and exists (select 1 from public.appointments a
                      where a.client_id = p_client_id
                        and a.staff_member_id = app.my_member_id(p_business_id)))
$$;

create or replace function app.can_see_appointment(p_appointment_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.appointments a
    where a.id = p_appointment_id
      and (app.is_member(a.business_id) or app.is_my_client(a.client_id) or app.admin_has_grant(a.business_id))
  )
$$;

grant execute on all functions in schema app to authenticated, service_role;

------------------------------------------------------------------------------
-- Enable RLS on every public table (and fail loudly if one is ever forgotten — see test).
------------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', r.tablename);
  end loop;
end $$;

------------------------------------------------------------------------------
-- Platform tables
------------------------------------------------------------------------------
create policy platform_settings_read on public.platform_settings for select to authenticated using (true);
create policy platform_settings_admin on public.platform_settings for all to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());

create policy platform_admins_self on public.platform_admins for select to authenticated
  using (user_id = auth.uid() or app.is_platform_admin());

create policy plans_read on public.subscription_plans for select to authenticated using (is_active or app.is_platform_admin());
create policy plans_admin on public.subscription_plans for all to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());

grant select on public.app_versions, public.translations to anon;
create policy app_versions_read on public.app_versions for select to anon, authenticated using (true);
create policy app_versions_admin on public.app_versions for all to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());

create policy translations_read on public.translations for select to anon, authenticated using (true);
create policy translations_admin on public.translations for all to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());

------------------------------------------------------------------------------
-- Profiles
------------------------------------------------------------------------------
create policy profiles_select on public.profiles for select to authenticated using (
  id = auth.uid()
  or exists (select 1 from public.business_members m
             where m.user_id = profiles.id and m.business_id in (select app.my_business_ids()))
);
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- Users may not change server-managed profile fields directly.
create or replace function app.profiles_protect() returns trigger
language plpgsql as $$
begin
  if auth.uid() is not null and not app.is_platform_admin() then
    new.email := old.email;
    new.deletion_requested_at := old.deletion_requested_at;
    new.created_at := old.created_at;
  end if;
  return new;
end $$;
create trigger trg_profiles_protect before update on public.profiles
  for each row execute function app.profiles_protect();

------------------------------------------------------------------------------
-- Businesses & members & settings
------------------------------------------------------------------------------
create policy businesses_select on public.businesses for select to authenticated using (
  deleted_at is null and (app.is_member(id) or app.is_linked_business(id) or app.admin_has_grant(id))
  or app.is_platform_admin()
);
create policy businesses_update on public.businesses for update to authenticated
  using (app.is_member(id, array['owner', 'admin']::public.business_role[]))
  with check (app.is_member(id, array['owner', 'admin']::public.business_role[]));

create or replace function app.businesses_protect() returns trigger
language plpgsql as $$
begin
  if auth.uid() is not null then
    new.owner_id := old.owner_id;
    new.trial_ends_at := old.trial_ends_at;
    new.created_at := old.created_at;
    if new.deleted_at is distinct from old.deleted_at and app.my_role(old.id) <> 'owner' then
      perform app.raise_error('NF_FORBIDDEN', 'Only the owner can delete a business');
    end if;
  end if;
  return new;
end $$;
create trigger trg_businesses_protect before update on public.businesses
  for each row execute function app.businesses_protect();

create policy members_select on public.business_members for select to authenticated using (
  app.is_member(business_id) or user_id = auth.uid() or app.admin_has_grant(business_id)
);
create policy members_insert on public.business_members for insert to authenticated
  with check (app.can_write(business_id, array['owner', 'admin']::public.business_role[]) and role <> 'owner');
create policy members_update on public.business_members for update to authenticated
  using (app.is_member(business_id, array['owner', 'admin']::public.business_role[]))
  with check (app.is_member(business_id, array['owner', 'admin']::public.business_role[]));
create policy members_delete on public.business_members for delete to authenticated
  using (app.is_member(business_id, array['owner', 'admin']::public.business_role[]) and role <> 'owner');

create or replace function app.members_protect() returns trigger
language plpgsql as $$
begin
  if auth.uid() is null then return new; end if;
  if old.role = 'owner' and (new.role <> 'owner' or not new.is_active or new.user_id is distinct from old.user_id) then
    perform app.raise_error('NF_OWNER_IMMUTABLE', 'The owner membership cannot be changed this way');
  end if;
  if new.role = 'owner' and old.role <> 'owner' then
    perform app.raise_error('NF_OWNER_IMMUTABLE', 'Ownership transfer requires the transfer_ownership RPC');
  end if;
  if new.role = 'admin' and old.role <> 'admin' and app.my_role(new.business_id) <> 'owner' then
    perform app.raise_error('NF_FORBIDDEN', 'Only the owner can grant the admin role');
  end if;
  return new;
end $$;
create trigger trg_members_protect before update on public.business_members
  for each row execute function app.members_protect();

create policy settings_select on public.business_settings for select to authenticated
  using (app.is_member(business_id) or app.admin_has_grant(business_id));
create policy settings_update on public.business_settings for update to authenticated
  using (app.is_member(business_id, array['owner', 'admin']::public.business_role[]))
  with check (app.can_write(business_id, array['owner', 'admin']::public.business_role[]));

------------------------------------------------------------------------------
-- CRM
------------------------------------------------------------------------------
create policy clients_select on public.clients for select to authenticated using (
  (deleted_at is null and app.is_member(business_id))
  or app.is_my_client(id)
  or app.admin_has_grant(business_id)
);
create policy clients_insert on public.clients for insert to authenticated
  with check (app.can_write(business_id));
create policy clients_update on public.clients for update to authenticated
  using (app.is_member(business_id)) with check (app.can_write(business_id));
create policy clients_delete on public.clients for delete to authenticated
  using (app.is_member(business_id, array['owner', 'admin']::public.business_role[]));

create policy client_links_select on public.client_business_links for select to authenticated
  using (user_id = auth.uid() or app.is_member(business_id));
create policy client_links_revoke_own on public.client_business_links for update to authenticated
  using (user_id = auth.uid() or app.is_member(business_id, array['owner', 'admin']::public.business_role[]))
  with check (status = 'revoked');

create policy client_prefs_all on public.client_preferences for all to authenticated
  using (app.is_member(business_id)) with check (app.can_write(business_id));

create policy client_notes_all on public.client_notes for all to authenticated
  using (app.is_member(business_id) and (deleted_at is null or app.is_manager(business_id)))
  with check (app.can_write(business_id));

create policy health_select on public.client_health_notes for select to authenticated
  using (app.can_access_health(business_id, client_id));
create policy health_insert on public.client_health_notes for insert to authenticated
  with check (app.can_access_health(business_id, client_id)
              and app.business_has_access(business_id)
              and app.client_has_consent(client_id, 'health_data'));
create policy health_update on public.client_health_notes for update to authenticated
  using (app.can_access_health(business_id, client_id))
  with check (app.can_access_health(business_id, client_id) and app.client_has_consent(client_id, 'health_data'));
-- Deletion is always allowed to those with access (right to erasure).
create policy health_delete on public.client_health_notes for delete to authenticated
  using (app.can_access_health(business_id, client_id));

-- Withdrawing health consent erases health notes immediately (GDPR art. 7(3), 17).
create or replace function app.consent_side_effects() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.consent_type = 'health_data' and not new.granted and new.client_id is not null then
    delete from public.client_health_notes where client_id = new.client_id;
  end if;
  return null;
end $$;
create trigger trg_consent_side_effects after insert on public.consent_records
  for each row execute function app.consent_side_effects();

create policy consent_select on public.consent_records for select to authenticated using (
  user_id = auth.uid()
  or (business_id is not null and app.is_member(business_id))
);
create policy consent_insert_self on public.consent_records for insert to authenticated with check (
  user_id = auth.uid() and source = 'app'
  and (client_id is null or (app.is_my_client(client_id)
       and business_id = (select c.business_id from public.clients c where c.id = client_id)))
);
create policy consent_insert_master on public.consent_records for insert to authenticated with check (
  user_id is null and client_id is not null and business_id is not null
  and source in ('master_recorded', 'import')
  and recorded_by = auth.uid()
  and app.is_member(business_id)
  and exists (select 1 from public.clients c where c.id = client_id and c.business_id = consent_records.business_id)
);

------------------------------------------------------------------------------
-- Services & schedule
------------------------------------------------------------------------------
create policy services_select on public.services for select to authenticated using (
  app.is_member(business_id)
  or (deleted_at is null and is_active and app.is_linked_business(business_id))
);
create policy services_write on public.services for insert to authenticated
  with check (app.can_write(business_id, array['owner', 'admin']::public.business_role[]));
create policy services_update on public.services for update to authenticated
  using (app.is_member(business_id, array['owner', 'admin']::public.business_role[]))
  with check (app.can_write(business_id, array['owner', 'admin']::public.business_role[]));
create policy services_delete on public.services for delete to authenticated
  using (app.is_member(business_id, array['owner', 'admin']::public.business_role[]));

create policy service_staff_select on public.service_staff for select to authenticated
  using (app.is_member(business_id) or app.is_linked_business(business_id));
create policy service_staff_write on public.service_staff for all to authenticated
  using (app.is_member(business_id, array['owner', 'admin']::public.business_role[]))
  with check (app.can_write(business_id, array['owner', 'admin']::public.business_role[]));

create policy working_hours_select on public.working_hours for select to authenticated using (app.is_member(business_id));
create policy working_hours_write on public.working_hours for all to authenticated
  using (app.can_write_staff_calendar(business_id, staff_member_id))
  with check (app.can_write_staff_calendar(business_id, staff_member_id));

create policy availability_select on public.availability for select to authenticated using (app.is_member(business_id));
create policy availability_write on public.availability for all to authenticated
  using (app.can_write_staff_calendar(business_id, staff_member_id))
  with check (app.can_write_staff_calendar(business_id, staff_member_id));

create policy blocked_time_select on public.blocked_time for select to authenticated using (app.is_member(business_id));
create policy blocked_time_write on public.blocked_time for all to authenticated
  using (app.can_write_staff_calendar(business_id, staff_member_id))
  with check (app.can_write_staff_calendar(business_id, staff_member_id));

------------------------------------------------------------------------------
-- Appointments
------------------------------------------------------------------------------
create policy appointments_select on public.appointments for select to authenticated using (
  (app.is_member(business_id) and deleted_at is null)
  or (app.is_my_client(client_id) and deleted_at is null)
  or app.admin_has_grant(business_id)
);
create policy appointments_insert on public.appointments for insert to authenticated
  with check (app.can_write_staff_calendar(business_id, staff_member_id) and source <> 'online');
create policy appointments_update on public.appointments for update to authenticated
  using (app.can_write_staff_calendar(business_id, staff_member_id))
  with check (app.can_write_staff_calendar(business_id, staff_member_id));
-- No DELETE policy: appointments are soft-deleted/cancelled; erasure goes through GDPR RPCs.

create policy appointment_services_select on public.appointment_services for select to authenticated
  using (app.can_see_appointment(appointment_id));
create policy appointment_services_write on public.appointment_services for all to authenticated
  using (exists (select 1 from public.appointments a where a.id = appointment_id
                 and app.can_write_staff_calendar(a.business_id, a.staff_member_id)))
  with check (exists (select 1 from public.appointments a where a.id = appointment_id and a.business_id = appointment_services.business_id
                      and app.can_write_staff_calendar(a.business_id, a.staff_member_id)));

create policy appt_history_select on public.appointment_status_history for select to authenticated
  using (app.can_see_appointment(appointment_id));

create policy waiting_list_select on public.waiting_list for select to authenticated
  using (app.is_member(business_id) or app.is_my_client(client_id));
create policy waiting_list_member_write on public.waiting_list for all to authenticated
  using (app.is_member(business_id)) with check (app.can_write(business_id));
create policy waiting_list_client_cancel on public.waiting_list for update to authenticated
  using (app.is_my_client(client_id)) with check (app.is_my_client(client_id) and status = 'cancelled');

create policy visits_select on public.client_visits for select to authenticated
  using (app.is_member(business_id) or app.is_my_client(client_id) or app.admin_has_grant(business_id));
create policy visits_write on public.client_visits for all to authenticated
  using (app.is_member(business_id)) with check (app.can_write(business_id));

create policy visit_photos_select on public.visit_photos for select to authenticated
  using (app.is_member(business_id) or (is_shared_with_client and app.is_my_client(client_id)));
create policy visit_photos_insert on public.visit_photos for insert to authenticated
  with check (app.can_write(business_id));
create policy visit_photos_update on public.visit_photos for update to authenticated
  using (app.is_member(business_id)) with check (app.can_write(business_id));
create policy visit_photos_delete on public.visit_photos for delete to authenticated
  using (app.is_member(business_id));

------------------------------------------------------------------------------
-- Messaging
------------------------------------------------------------------------------
create policy templates_select on public.message_templates for select to authenticated
  using (business_id is null or app.is_member(business_id));
create policy templates_write on public.message_templates for all to authenticated
  using (business_id is not null and app.is_member(business_id, array['owner', 'admin']::public.business_role[]))
  with check (business_id is not null and app.can_write(business_id, array['owner', 'admin']::public.business_role[]));

create policy notif_prefs_own on public.notification_preferences for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy notif_logs_select on public.notification_logs for select to authenticated
  using ((business_id is not null and app.is_member(business_id)) or recipient_user_id = auth.uid());
-- Writes: service_role only (dispatcher / RPCs with SECURITY DEFINER).

create policy in_app_select on public.in_app_notifications for select to authenticated using (user_id = auth.uid());
create policy in_app_mark_read on public.in_app_notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy in_app_delete on public.in_app_notifications for delete to authenticated using (user_id = auth.uid());

create policy telegram_select on public.telegram_connections for select to authenticated
  using (user_id = auth.uid() or (business_id is not null and app.is_member(business_id)));
create policy telegram_revoke on public.telegram_connections for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and status = 'revoked');

create policy devices_own on public.user_devices for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

------------------------------------------------------------------------------
-- Marketing & loyalty
------------------------------------------------------------------------------
create or replace function app.is_campaign_recipient(p_campaign_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.campaign_recipients r
                 where r.campaign_id = p_campaign_id and r.client_id in (select app.my_client_ids()))
$$;
grant execute on function app.is_campaign_recipient(uuid) to authenticated;

create policy campaigns_manage on public.marketing_campaigns for all to authenticated
  using (app.is_member(business_id, array['owner', 'admin']::public.business_role[]))
  with check (app.can_write(business_id, array['owner', 'admin']::public.business_role[]));
create policy campaigns_client_view on public.marketing_campaigns for select to authenticated using (
  deleted_at is null and status = 'sent'
  and (ends_on is null or ends_on >= current_date)
  and app.is_linked_business(business_id)
  and (segment = 'all' or app.is_campaign_recipient(id))
);

create policy campaign_recipients_manage on public.campaign_recipients for select to authenticated
  using (app.is_member(business_id, array['owner', 'admin']::public.business_role[]));

create policy loyalty_programs_select on public.loyalty_programs for select to authenticated
  using (app.is_member(business_id) or (is_active and app.is_linked_business(business_id)));
create policy loyalty_programs_write on public.loyalty_programs for all to authenticated
  using (app.is_member(business_id, array['owner', 'admin']::public.business_role[]))
  with check (app.can_write(business_id, array['owner', 'admin']::public.business_role[]));

create policy loyalty_tx_select on public.loyalty_transactions for select to authenticated
  using (app.is_member(business_id) or app.is_my_client(client_id));
create policy loyalty_tx_adjust on public.loyalty_transactions for insert to authenticated
  with check (kind = 'adjustment' and created_by = auth.uid()
              and app.can_write(business_id, array['owner', 'admin']::public.business_role[])
              and exists (select 1 from public.clients c where c.id = client_id and c.business_id = loyalty_transactions.business_id));

create policy referral_codes_select on public.referral_codes for select to authenticated
  using (app.is_member(business_id) or app.is_my_client(client_id));
create policy referrals_select on public.referrals for select to authenticated
  using (app.is_member(business_id) or app.is_my_client(referrer_client_id));

------------------------------------------------------------------------------
-- Finance (owner/admin; masters see their own income only)
------------------------------------------------------------------------------
create policy receipts_manage on public.receipts for all to authenticated
  using (app.is_member(business_id, array['owner', 'admin']::public.business_role[]))
  with check (app.can_write(business_id, array['owner', 'admin']::public.business_role[]));
create policy expenses_manage on public.expenses for all to authenticated
  using (app.is_member(business_id, array['owner', 'admin']::public.business_role[]))
  with check (app.can_write(business_id, array['owner', 'admin']::public.business_role[]));
create policy recurring_manage on public.recurring_expenses for all to authenticated
  using (app.is_member(business_id, array['owner', 'admin']::public.business_role[]))
  with check (app.can_write(business_id, array['owner', 'admin']::public.business_role[]));

create policy fin_tx_select on public.financial_transactions for select to authenticated using (
  app.is_member(business_id, array['owner', 'admin']::public.business_role[])
  or (app.is_member(business_id, array['master']::public.business_role[]) and staff_member_id = app.my_member_id(business_id))
);
create policy fin_tx_manage on public.financial_transactions for insert to authenticated
  with check (app.can_write(business_id, array['owner', 'admin']::public.business_role[]) and provider is null);
create policy fin_tx_update on public.financial_transactions for update to authenticated
  using (app.is_member(business_id, array['owner', 'admin']::public.business_role[]))
  with check (app.can_write(business_id, array['owner', 'admin']::public.business_role[]) and provider is null);

------------------------------------------------------------------------------
-- Subscriptions, audit, GDPR, admin, support
------------------------------------------------------------------------------
create policy subscriptions_select on public.subscriptions for select to authenticated
  using (app.is_member(business_id) or app.is_platform_admin());
-- Writes: service_role only (RevenueCat webhook, create_business RPC).

create policy subscription_events_admin on public.subscription_events for select to authenticated
  using (app.is_platform_admin());

create policy audit_select on public.audit_logs for select to authenticated using (
  (business_id is not null and app.is_member(business_id, array['owner', 'admin']::public.business_role[]))
  or app.is_platform_admin()
);

create policy gdpr_own_select on public.gdpr_requests for select to authenticated using (user_id = auth.uid());
create policy gdpr_own_insert on public.gdpr_requests for insert to authenticated
  with check (user_id = auth.uid() and status = 'pending');
create policy gdpr_own_cancel on public.gdpr_requests for update to authenticated
  using (user_id = auth.uid() and status = 'pending') with check (user_id = auth.uid() and status = 'cancelled');

create policy admin_grants_select on public.admin_access_grants for select to authenticated
  using (app.is_platform_admin());
create policy admin_grants_request on public.admin_access_grants for insert to authenticated
  with check (app.is_platform_admin() and admin_user_id = auth.uid() and approved_by is null);

create policy support_own on public.support_tickets for select to authenticated
  using (user_id = auth.uid() or app.is_platform_admin());
create policy support_create on public.support_tickets for insert to authenticated
  with check (user_id = auth.uid() and status = 'open');
create policy support_admin_update on public.support_tickets for update to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());

create policy integration_errors_admin on public.integration_errors for select to authenticated
  using (app.is_platform_admin());

-- Defense in depth: the anon role has no table access except the two public read-only tables.
do $$
declare r record;
begin
  for r in select tablename from pg_tables where schemaname = 'public'
           and tablename not in ('app_versions', 'translations') loop
    execute format('revoke all on public.%I from anon', r.tablename);
  end loop;
end $$;
