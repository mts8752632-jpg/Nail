-- LOCAL DEVELOPMENT SEED ONLY. Never run against production (spec §29: seed data separated from prod).
-- Creates a demo master (demo.master@nailflow.local / Demo1234) with a business and sample data.
do $$
declare
  v_user uuid := '00000000-0000-4000-8000-000000000001';
  v_business uuid;
begin
  if exists (select 1 from auth.users where id = v_user) then return; end if;
  insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
  values (v_user, 'demo.master@nailflow.local', '{"full_name": "Demo Master", "locale": "ru", "role": "master"}', now());
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  select id into v_business from public.create_business('Demo Nails Studio', 'solo', 'PL', 'Warszawa', 'PLN', 'Europe/Warsaw', 'pl');
  insert into public.services (business_id, name, price_minor, currency, duration_minutes, category, sort_order) values
    (v_business, 'Manicure hybrydowy', 12000, 'PLN', 90, 'manicure', 1),
    (v_business, 'Manicure klasyczny', 7000, 'PLN', 45, 'manicure', 2),
    (v_business, 'Przedłużanie paznokci', 20000, 'PLN', 150, 'extensions', 3),
    (v_business, 'Pedicure hybrydowy', 15000, 'PLN', 90, 'pedicure', 4);
  insert into public.clients (business_id, first_name, last_name, phone, birth_date, source) values
    (v_business, 'Anna', 'Kowalska', '+48500100201', '1994-05-14', 'manual'),
    (v_business, 'Olena', 'Shevchenko', '+48500100202', '1990-11-02', 'manual'),
    (v_business, 'Maria', 'Nowak', '+48500100203', null, 'manual');
  perform set_config('request.jwt.claims', '', true);
end $$;
