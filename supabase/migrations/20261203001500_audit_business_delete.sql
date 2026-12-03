-- NAILFLOW · 1500 · Fix: deleting a business failed because the audit trigger wrote an audit row
-- referencing the business being deleted (FK audit_logs.business_id). Erasure (GDPR) needs this delete.
-- The row keeps the business id inside old_data / record_id; only the FK column becomes null.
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
  if v_business is not null and not exists (select 1 from public.businesses b where b.id = v_business) then
    v_business := null; -- the business itself is being deleted (directly or by cascade)
  end if;
  insert into public.audit_logs (business_id, actor_user_id, actor, action, table_name, record_id, old_data, new_data)
  values (v_business, auth.uid(),
          case when auth.uid() is null then 'system'
               when app.is_platform_admin() then 'admin'
               when v_business is not null and app.is_member(v_business) then 'master'
               else 'client' end::public.actor_type,
          lower(tg_op), tg_table_name, v_record, app.redact(v_old), app.redact(v_new));
  return null;
end $$;
