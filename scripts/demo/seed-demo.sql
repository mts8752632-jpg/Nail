-- NAILFLOW · demo account for the PREVIEW project only (never run on production).
-- Placeholders {{DEMO_EMAIL}} / {{DEMO_PASSWORD}} are substituted by scripts/demo/seed-demo.sh; the password is not stored in git.
-- Business data is created through the same RPCs the app uses (as the demo user, RLS enforced).
-- Every demo row is visibly marked «демо»; re-running the script removes the previous demo account first.
begin;

-- 0. Clean previous demo run
delete from public.shop_products where supplier_id in (select id from public.shop_suppliers where slug like 'demo-%');
delete from public.shop_suppliers where slug like 'demo-%';
delete from public.businesses where id in (select business_id from public.business_members m join auth.users u on u.id = m.user_id
                                           where u.email in ('{{DEMO_EMAIL}}', 'demo-supplier@nailflow.test'));
delete from auth.users where email in ('{{DEMO_EMAIL}}', 'demo-supplier@nailflow.test');

-- 1. Demo users (email confirmed, password login)
do $$
declare u record;
begin
  for u in select * from (values ('{{DEMO_EMAIL}}', 'Ольга (демо)'), ('demo-supplier@nailflow.test', 'Новый поставщик (демо)')) v(email, name) loop
    with nu as (
      insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                              created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
      values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', u.email,
              extensions.crypt('{{DEMO_PASSWORD}}', extensions.gen_salt('bf')), now(),
              '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', u.name, 'locale', 'ru', 'role', 'master'),
              now(), now(), '', '', '', '')
      returning id, email)
    insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    select id::text, id, jsonb_build_object('sub', id::text, 'email', email, 'email_verified', true), 'email', now(), now(), now() from nu;
  end loop;
end $$;

insert into public.platform_admins (user_id) select id from auth.users where email = '{{DEMO_EMAIL}}' on conflict do nothing;

-- 2. Master business, as the demo user
select set_config('request.jwt.claims', json_build_object('sub', (select id from auth.users where email = '{{DEMO_EMAIL}}'), 'role', 'authenticated')::text, true);
set local role authenticated;

do $$
declare
  b public.businesses; m uuid; uid uuid := auth.uid();
  s_gel uuid; s_ext uuid; s_cor uuid; s_ped uuid; s_rem uuid;
  c uuid[] := '{}'; cid uuid; a public.appointments; d int; i int;
  tz text := 'Europe/Warsaw'; today date := (now() at time zone 'Europe/Warsaw')::date;
  names text[][] := array[['Анна','Ковальская','+48501100201'],['Мария','Новак','+48501100202'],['Катажина','Вишневская','+48501100203'],
                         ['Ирина','Шевченко','+48501100204'],['Юлия','Лис','+48501100205'],['Ольга','Мазур','+48501100206'],
                         ['Наталья','Зайонц','+48501100207'],['Виктория','Каминьская','+48501100208']];
begin
  b := public.create_business('Ola Nails Studio (демо)', 'solo', 'PL', 'Warszawa', 'PLN', tz, 'ru', 'Ольга', '+48500100200');
  select id into m from public.business_members where business_id = b.id and user_id = uid;
  update public.profiles set active_role = 'master', locale = 'ru' where id = uid;

  insert into public.services (business_id, name, category, price_minor, currency, duration_minutes, sort_order) values
    (b.id, 'Маникюр + гель-лак', 'Маникюр', 15000, 'PLN', 90, 1) returning id into s_gel;
  insert into public.services (business_id, name, category, price_minor, currency, duration_minutes, sort_order, price_is_from) values
    (b.id, 'Наращивание ногтей', 'Маникюр', 22000, 'PLN', 150, 2, true) returning id into s_ext;
  insert into public.services (business_id, name, category, price_minor, currency, duration_minutes, sort_order) values
    (b.id, 'Коррекция наращивания', 'Маникюр', 18000, 'PLN', 120, 3) returning id into s_cor;
  insert into public.services (business_id, name, category, price_minor, currency, duration_minutes, sort_order) values
    (b.id, 'Педикюр + гель-лак', 'Педикюр', 17000, 'PLN', 90, 4) returning id into s_ped;
  insert into public.services (business_id, name, category, price_minor, currency, duration_minutes, sort_order) values
    (b.id, 'Снятие покрытия', 'Другое', 4000, 'PLN', 30, 5) returning id into s_rem;

  perform public.set_working_hours(m, '[{"weekday":1,"start":"09:00","end":"18:00"},{"weekday":2,"start":"09:00","end":"18:00"},
    {"weekday":3,"start":"09:00","end":"18:00"},{"weekday":4,"start":"10:00","end":"19:00"},{"weekday":5,"start":"09:00","end":"18:00"},
    {"weekday":6,"start":"10:00","end":"15:00"}]');

  for i in 1..array_length(names, 1) loop
    insert into public.clients (business_id, first_name, last_name, phone, source, created_by)
    values (b.id, names[i][1], names[i][2], names[i][3], 'manual', uid) returning id into cid;
    c := c || cid;
  end loop;
  update public.clients set important_note = 'Аллергия на акрил — только гель (демо)' where id = c[3];
  update public.clients set birth_date = today - interval '30 years' + interval '3 days' where id = c[5];

  -- History: completed and paid visits over the last ~2 months (income, metrics, segments)
  for d in reverse 60..1 loop
    if d % 3 = 0 and extract(isodow from today - d) < 7 then
      a := public.create_appointment(b.id, c[1 + (d % 8)], ((today - d) + time '10:00') at time zone tz,
                                     array[(array[s_gel, s_ped, s_cor, s_gel])[1 + (d % 4)]]);
      perform public.complete_visit(a.id, null, (array['card','cash','transfer']::public.payment_method[])[1 + (d % 3)], case when d % 6 = 0 then 2000 else 0 end, null);
    end if;
  end loop;
  -- Today and the coming days
  perform public.create_appointment(b.id, c[1], (today + time '10:00') at time zone tz, array[s_gel]);
  a := public.create_appointment(b.id, c[2], (today + time '12:00') at time zone tz, array[s_ext]);
  perform public.change_appointment_status(a.id, 'confirmed');
  perform public.create_appointment(b.id, c[4], (today + time '15:30') at time zone tz, array[s_ped]);
  perform public.create_appointment(b.id, c[6], ((today + 1) + time '11:00') at time zone tz, array[s_cor]);
  perform public.create_appointment(b.id, c[7], ((today + 1) + time '14:00') at time zone tz, array[s_gel, s_rem]);
  perform public.create_appointment(b.id, c[8], ((today + 2) + time '10:00') at time zone tz, array[s_gel]);
  perform public.create_appointment(b.id, c[3], ((today + 4) + time '13:00') at time zone tz, array[s_ext]);

  insert into public.expenses (business_id, amount_minor, currency, expense_date, category, vendor, description, payment_method)
  values (b.id, 180000, 'PLN', today - 20, 'rent', 'Аренда кабинета (демо)', null, 'transfer'),
         (b.id, 42000, 'PLN', today - 12, 'materials', 'Гель-лаки и базы (демо)', null, 'card'),
         (b.id, 15000, 'PLN', today - 5, 'advertising', 'Реклама в Instagram (демо)', null, 'card');
end $$;

reset role;

-- Demo history: book the paid visits on the day they happened (in real use payment time = when it was recorded)
update public.financial_transactions t set occurred_at = a.ends_at
  from public.appointments a
 where t.appointment_id = a.id and a.business_id in (select business_id from public.business_members m join auth.users u on u.id = m.user_id where u.email = '{{DEMO_EMAIL}}');

-- 3. SHOP: the demo user's approved store with published products (photos are added from the app)
do $$
declare uid uuid := (select id from auth.users where email = '{{DEMO_EMAIL}}'); s uuid; p uuid; cat uuid; r record;
begin
  perform set_config('nailflow.shop_rpc', 'on', true);
  insert into public.shop_suppliers (owner_id, status, display_name, slug, description, email, phone, ships_from_country, ship_to_countries,
       handling_days, return_policy, return_address, show_stock, terms_version, terms_accepted_at, verified_at)
  values (uid, 'approved', 'Nail Pro Supply (демо)', 'demo-nail-pro-supply', 'Демо-магазин профессиональных материалов для маникюра.',
          'shop@example.com', '+48500100300', 'PL', '{PL,DE,CZ}', 1, '14 дней на возврат неоткрытых товаров (демо-текст).',
          '{"line1":"ul. Prosta 1","postal_code":"00-001","city":"Warszawa","country":"PL"}', true, '2026-12', now(), now())
  returning id into s;
  insert into public.shop_supplier_members (supplier_id, user_id, role) values (s, uid, 'owner');
  insert into public.shop_supplier_private (supplier_id, legal_name, tax_id, country, registered_address)
  values (s, 'Nail Pro Supply sp. z o.o. (демо)', '0000000000', 'PL', '{"line1":"ul. Prosta 1","postal_code":"00-001","city":"Warszawa","country":"PL"}');
  insert into public.shop_shipping_options (supplier_id, name, carrier, price_minor, free_from_minor, min_days, max_days) values
    (s, 'InPost Paczkomat', 'inpost_locker', 1299, 20000, 1, 2), (s, 'Kurier DPD', 'dpd', 1999, 30000, 1, 3);

  for r in select * from (values
    ('gel-polish', 'Semilac', 'Гель-лак #23 Nude Rose', 'Плотный гель-лак, ложится в 2 слоя, стойкость до 3 недель.', 2990, 3490, 25, 120, '{"finish":"glossy","volume_ml":"7"}'),
    ('gel-polish', 'Indigo', 'Гель-лак Red Velvet', 'Насыщенный красный, самовыравнивающийся.', 3290, null, 40, 80, '{"finish":"glossy","volume_ml":"7"}'),
    ('base-top', 'Neonail', 'Каучуковая база Rubber Base 15 мл', 'Эластичная база для укрепления натуральных ногтей.', 4990, null, 0, 300, '{"volume_ml":"15"}'),
    ('builder-gel', 'Semilac', 'Моделирующий гель Clear 50 г', 'Прозрачный гель средней вязкости для наращивания.', 8900, 9900, 12, 60, '{"volume_ml":"50","viscosity":"medium"}'),
    ('drill-bits', 'Staleks', 'Фреза алмазная «Пламя» 2.1 мм', 'Для обработки кутикулы, средняя абразивность.', 2400, null, 60, 210, '{"material":"diamond","shape":"flame","diameter_mm":"2.1"}'),
    ('files-buffers', 'Staleks', 'Пилки 180/240, 50 шт.', 'Одноразовые сменные файлы для пилок.', 1990, null, 200, 400, '{"grit":"180/240"}'),
    ('lamps-equipment', 'SUN', 'UV/LED лампа 48 Вт', 'Таймеры 10/30/60 с, датчик движения.', 18900, 24900, 5, 35, '{"power_w":"48","light_type":"UV/LED","warranty_months":"12"}'),
    ('sterilization', 'Microstop', 'Сухожаровой шкаф', 'Стерилизация металлических инструментов.', 59900, null, 3, 8, '{"power_w":"300"}')
  ) t(cat_slug, brand, title, descr, price, old_price, stock, sales, attrs) loop
    select id into cat from public.shop_categories where slug = r.cat_slug;
    insert into public.shop_products (supplier_id, category_id, status, brand, title, description, attributes, sales_count, published_at, submitted_at)
    values (s, cat, 'approved', r.brand, r.title || ' (демо)', r.descr, r.attrs::jsonb, r.sales, now() - (r.sales || ' minutes')::interval, now())
    returning id into p;
    insert into public.shop_product_variants (product_id, sku, name, price_minor, compare_at_price_minor, stock)
    values (p, 'DEMO-' || upper(substr(md5(r.title), 1, 6)), null, r.price, r.old_price, r.stock);
  end loop;
  perform set_config('nailflow.shop_rpc', 'off', true);
end $$;

-- 4. Moderation queue: another store waiting for verification and one product waiting for review
do $$
declare uid uuid := (select id from auth.users where email = 'demo-supplier@nailflow.test'); s uuid; p uuid;
begin
  perform set_config('nailflow.shop_rpc', 'on', true);
  insert into public.shop_suppliers (owner_id, status, display_name, slug, email, phone, return_policy, return_address, terms_version, terms_accepted_at)
  values (uid, 'pending_review', 'Beauty Hurt (демо)', 'demo-beauty-hurt', 'hurt@example.com', '+48500100400', '14 дней (демо-текст).',
          '{"line1":"ul. Długa 5","postal_code":"30-001","city":"Kraków","country":"PL"}', '2026-12', now())
  returning id into s;
  insert into public.shop_supplier_members (supplier_id, user_id, role) values (s, uid, 'owner');
  insert into public.shop_supplier_private (supplier_id, legal_name, tax_id, country, registered_address)
  values (s, 'Beauty Hurt Jan Kowalski (демо)', '0000000001', 'PL', '{"line1":"ul. Długa 5","postal_code":"30-001","city":"Kraków","country":"PL"}');
  insert into public.shop_shipping_options (supplier_id, name, carrier, price_minor) values (s, 'InPost Paczkomat', 'inpost_locker', 1399);
  insert into public.shop_products (supplier_id, category_id, status, brand, title, description, submitted_at)
  values ((select id from public.shop_suppliers where slug = 'demo-nail-pro-supply'), (select id from public.shop_categories where slug = 'nail-art'),
          'pending_review', 'Born Pretty', 'Слайдеры для дизайна «Цветы» (демо)', 'Набор водных наклеек, 20 листов.', now())
  returning id into p;
  insert into public.shop_product_variants (product_id, sku, price_minor, stock) values (p, 'DEMO-SLIDER', 1590, 100);
  perform set_config('nailflow.shop_rpc', 'off', true);
end $$;

commit;
