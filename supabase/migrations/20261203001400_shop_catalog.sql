-- NAILFLOW · 1400 · SHOP phase 1: suppliers, catalog, moderation, commission rules, favorites (docs/SHOP.md).
-- Buyers read the catalog only through SECURITY DEFINER RPCs that return public fields; table RLS gives
-- rows to the supplier's own members and platform admins. Money: bigint minor units + ISO currency.

alter type public.notification_category add value if not exists 'shop';

create type public.shop_supplier_status as enum ('draft', 'pending_review', 'approved', 'rejected', 'suspended');
create type public.shop_supplier_role as enum ('owner', 'manager', 'catalog', 'orders', 'finance');
create type public.shop_product_status as enum ('draft', 'pending_review', 'approved', 'rejected', 'blocked', 'archived');
create type public.shop_document_kind as enum ('registration', 'vat', 'sds', 'technical', 'cpnp', 'safety', 'other');
create type public.shop_document_status as enum ('pending', 'accepted', 'rejected');

insert into public.platform_settings (key, value, description) values
  ('shop_default_commission_bps', '1200', 'Default SHOP commission (basis points); test rate 12 %'),
  ('shop_max_suppliers_per_user', '3', 'How many supplier companies one account may own'),
  ('shop_payout_hold_days', '14', 'Days after delivery before supplier money becomes available (phase 3)')
on conflict (key) do nothing;

------------------------------------------------------------------------------
-- Suppliers
------------------------------------------------------------------------------
create table public.shop_suppliers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete restrict,
  status public.shop_supplier_status not null default 'draft',
  display_name text not null check (char_length(display_name) between 2 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,80}$'),
  description text check (char_length(description) <= 3000),
  logo_path text,
  email text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text check (phone is null or phone ~ '^\+[1-9][0-9]{6,14}$'),
  website text check (char_length(website) <= 200),
  ships_from_country char(2) not null default 'PL' check (ships_from_country ~ '^[A-Z]{2}$'),
  ship_to_countries text[] not null default '{PL}',
  handling_days int not null default 2 check (handling_days between 0 and 30),
  return_policy text check (char_length(return_policy) <= 5000),
  return_address jsonb,
  show_stock boolean not null default false,
  terms_version text,
  terms_accepted_at timestamptz,
  verified_at timestamptz,
  rejection_reason text,
  rating_avg numeric(3,2),
  rating_count int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_shop_suppliers_status on public.shop_suppliers (status);
create trigger trg_shop_suppliers_touch before update on public.shop_suppliers for each row execute function app.touch_updated_at();

-- Legal / tax data (DSA art. 30 trader traceability, DAC7, invoices). Never returned to buyers.
create table public.shop_supplier_private (
  supplier_id uuid primary key references public.shop_suppliers(id) on delete cascade,
  legal_name text check (char_length(legal_name) <= 200),
  legal_form text check (char_length(legal_form) <= 60),
  country char(2) not null default 'PL' check (country ~ '^[A-Z]{2}$'),
  tax_id text check (char_length(tax_id) <= 32),       -- NIP
  vat_id text check (char_length(vat_id) <= 32),       -- PL1234567890
  registry_id text check (char_length(registry_id) <= 32), -- KRS / CEIDG / REGON
  registered_address jsonb,                            -- {line1, line2, postal_code, city, country}
  contact_person text check (char_length(contact_person) <= 120),
  payout_provider text,                                -- phase 3: 'stripe_connect' …
  payout_account_id text,                              -- provider account id, never bank/card numbers
  updated_at timestamptz not null default now()
);
create trigger trg_shop_supplier_private_touch before update on public.shop_supplier_private for each row execute function app.touch_updated_at();

create table public.shop_supplier_members (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.shop_suppliers(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.shop_supplier_role not null,
  created_at timestamptz not null default now(),
  unique (supplier_id, user_id)
);
create index idx_shop_supplier_members_user on public.shop_supplier_members (user_id);

create table public.shop_supplier_documents (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.shop_suppliers(id) on delete cascade,
  kind public.shop_document_kind not null,
  storage_path text not null unique,
  file_name text check (char_length(file_name) <= 200),
  status public.shop_document_status not null default 'pending',
  review_note text check (char_length(review_note) <= 500),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index idx_shop_supplier_documents on public.shop_supplier_documents (supplier_id);

create table public.shop_shipping_options (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.shop_suppliers(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 80),
  carrier text check (carrier in ('inpost_locker', 'inpost_courier', 'dpd', 'dhl', 'gls', 'poczta_polska', 'ups', 'fedex', 'own', 'other')),
  price_minor bigint not null check (price_minor >= 0),
  currency char(3) not null default 'PLN' check (currency ~ '^[A-Z]{3}$'),
  free_from_minor bigint check (free_from_minor is null or free_from_minor > 0),
  min_days int not null default 1 check (min_days between 0 and 60),
  max_days int not null default 3 check (max_days between 0 and 60),
  countries text[] not null default '{PL}',
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint shop_shipping_days check (max_days >= min_days)
);
create index idx_shop_shipping_supplier on public.shop_shipping_options (supplier_id);
create trigger trg_shop_shipping_touch before update on public.shop_shipping_options for each row execute function app.touch_updated_at();

------------------------------------------------------------------------------
-- Catalog
------------------------------------------------------------------------------
create table public.shop_categories (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.shop_categories(id) on delete set null,
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,60}$'),
  names jsonb not null, -- {ru, pl, en, uk}
  image_path text,
  required_documents public.shop_document_kind[] not null default '{}',
  is_featured boolean not null default true,
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trg_shop_categories_touch before update on public.shop_categories for each row execute function app.touch_updated_at();

insert into public.shop_categories (slug, names, required_documents, sort_order) values
  ('gel-polish', '{"en":"Gel Polish","pl":"Lakiery hybrydowe","ru":"Гель-лаки","uk":"Гель-лаки"}', '{sds}', 1),
  ('base-top', '{"en":"Base & Top","pl":"Bazy i topy","ru":"Базы и топы","uk":"Бази та топи"}', '{sds}', 2),
  ('builder-gel', '{"en":"Builder Gel","pl":"Żele budujące","ru":"Моделирующие гели","uk":"Моделюючі гелі"}', '{sds}', 3),
  ('polygel', '{"en":"Polygel","pl":"Akrylożele","ru":"Полигели","uk":"Полігелі"}', '{sds}', 4),
  ('nail-art', '{"en":"Nail Art","pl":"Zdobienia","ru":"Дизайн ногтей","uk":"Дизайн нігтів"}', '{}', 5),
  ('nail-tools', '{"en":"Nail Tools","pl":"Narzędzia","ru":"Инструменты","uk":"Інструменти"}', '{}', 6),
  ('files-buffers', '{"en":"Files & Buffers","pl":"Pilniki i polerki","ru":"Пилки и бафы","uk":"Пилки та бафи"}', '{}', 7),
  ('drill-bits', '{"en":"Drill Bits","pl":"Frezy","ru":"Фрезы","uk":"Фрези"}', '{}', 8),
  ('lamps-equipment', '{"en":"Lamps & Equipment","pl":"Lampy i sprzęt","ru":"Лампы и оборудование","uk":"Лампи та обладнання"}', '{}', 9),
  ('sterilization', '{"en":"Sterilization","pl":"Sterylizacja","ru":"Стерилизация","uk":"Стерилізація"}', '{}', 10),
  ('hygiene-disposables', '{"en":"Hygiene & Disposable Supplies","pl":"Higiena i jednorazówki","ru":"Гигиена и расходники","uk":"Гігієна та витратні матеріали"}', '{}', 11),
  ('furniture-workspace', '{"en":"Furniture & Workspace","pl":"Meble i stanowisko","ru":"Мебель и рабочее место","uk":"Меблі та робоче місце"}', '{}', 12),
  ('accessories', '{"en":"Accessories","pl":"Akcesoria","ru":"Аксессуары","uk":"Аксесуари"}', '{}', 13),
  ('professional-cosmetics', '{"en":"Professional Cosmetics","pl":"Kosmetyki profesjonalne","ru":"Профессиональная косметика","uk":"Професійна косметика"}', '{sds}', 14);

create table public.shop_products (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.shop_suppliers(id) on delete restrict,
  category_id uuid references public.shop_categories(id) on delete set null,
  status public.shop_product_status not null default 'draft',
  brand text check (char_length(brand) <= 80),
  title text not null check (char_length(title) between 3 and 160),
  description text check (char_length(description) <= 8000),
  usage_instructions text check (char_length(usage_instructions) <= 5000),
  composition text check (char_length(composition) <= 5000),
  safety_info text check (char_length(safety_info) <= 5000),
  attributes jsonb not null default '{}'::jsonb, -- category-specific specs: {finish, color_number, shape, grit, material, diameter_mm, …}
  video_path text,
  return_policy text check (char_length(return_policy) <= 3000), -- overrides the supplier policy
  -- Maintained by triggers / server
  currency char(3) not null default 'PLN' check (currency ~ '^[A-Z]{3}$'),
  min_price_minor bigint,
  in_stock boolean not null default false,
  rating_avg numeric(3,2),
  rating_count int not null default 0,
  sales_count int not null default 0,
  featured_until timestamptz,
  rejection_reason text,
  submitted_at timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search tsvector generated always as (
    setweight(to_tsvector('simple', coalesce(title, '')), 'A')
    || setweight(to_tsvector('simple', coalesce(brand, '')), 'A')
    || setweight(to_tsvector('simple', coalesce(description, '')), 'C')
  ) stored
);
create index idx_shop_products_supplier on public.shop_products (supplier_id, status);
create index idx_shop_products_category on public.shop_products (category_id) where status = 'approved';
create index idx_shop_products_search on public.shop_products using gin (search);
create index idx_shop_products_title_trgm on public.shop_products using gin (title extensions.gin_trgm_ops);
create index idx_shop_products_attributes on public.shop_products using gin (attributes jsonb_path_ops);
create trigger trg_shop_products_touch before update on public.shop_products for each row execute function app.touch_updated_at();

create table public.shop_product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.shop_products(id) on delete cascade,
  supplier_id uuid not null references public.shop_suppliers(id) on delete cascade, -- filled by trigger
  sku text not null check (char_length(sku) between 1 and 64),
  name text check (char_length(name) <= 120),           -- e.g. «15 ml · #23 Nude»
  options jsonb not null default '{}'::jsonb,           -- {volume: '15 ml', color: 'nude', color_hex: '#E3BFAE', grit: '180'}
  price_minor bigint not null check (price_minor > 0),
  compare_at_price_minor bigint check (compare_at_price_minor is null or compare_at_price_minor > 0),
  currency char(3) not null default 'PLN' check (currency ~ '^[A-Z]{3}$'),
  stock int not null default 0 check (stock >= 0),
  reserved int not null default 0 check (reserved >= 0),
  low_stock_threshold int not null default 3 check (low_stock_threshold >= 0),
  weight_grams int check (weight_grams is null or weight_grams > 0),
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (supplier_id, sku),
  constraint shop_variant_reserved check (reserved <= stock)
);
create index idx_shop_variants_product on public.shop_product_variants (product_id);
create index idx_shop_variants_options on public.shop_product_variants using gin (options jsonb_path_ops);
create trigger trg_shop_variants_touch before update on public.shop_product_variants for each row execute function app.touch_updated_at();

create table public.shop_product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.shop_products(id) on delete cascade,
  variant_id uuid references public.shop_product_variants(id) on delete set null,
  storage_path text not null unique,
  alt text check (char_length(alt) <= 200),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create index idx_shop_images_product on public.shop_product_images (product_id, sort_order);

create table public.shop_product_documents (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.shop_products(id) on delete cascade,
  kind public.shop_document_kind not null,
  storage_path text not null unique,
  file_name text check (char_length(file_name) <= 200),
  language public.app_locale,
  is_public boolean not null default true, -- SDS / safety sheets are shown to buyers
  created_at timestamptz not null default now()
);
create index idx_shop_product_documents on public.shop_product_documents (product_id);

create table public.shop_price_history (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid not null references public.shop_product_variants(id) on delete cascade,
  price_minor bigint not null,
  compare_at_price_minor bigint,
  currency char(3) not null,
  changed_by uuid,
  changed_at timestamptz not null default now()
);
create index idx_shop_price_history on public.shop_price_history (variant_id, changed_at desc);

create table public.shop_favorites (
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references public.shop_products(id) on delete cascade,
  notify_price_drop boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, product_id)
);

create table public.shop_stock_alerts (
  user_id uuid not null references auth.users(id) on delete cascade,
  variant_id uuid not null references public.shop_product_variants(id) on delete cascade,
  created_at timestamptz not null default now(),
  notified_at timestamptz,
  primary key (user_id, variant_id)
);

create table public.shop_moderation_log (
  id uuid primary key default gen_random_uuid(),
  entity text not null check (entity in ('supplier', 'product', 'document')),
  entity_id uuid not null,
  supplier_id uuid references public.shop_suppliers(id) on delete cascade,
  action text not null,
  reason text check (char_length(reason) <= 1000),
  actor_id uuid,
  created_at timestamptz not null default now()
);
create index idx_shop_moderation_entity on public.shop_moderation_log (entity, entity_id, created_at desc);

create table public.shop_commission_rules (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('default', 'category', 'supplier', 'product')),
  scope_id uuid,
  commission_bps int not null check (commission_bps between 0 and 5000),
  valid_from timestamptz not null default now(),
  valid_to timestamptz,
  note text check (char_length(note) <= 300),
  created_by uuid,
  created_at timestamptz not null default now(),
  constraint shop_commission_scope check ((scope = 'default') = (scope_id is null)),
  constraint shop_commission_validity check (valid_to is null or valid_to > valid_from)
);
create index idx_shop_commission_scope on public.shop_commission_rules (scope, scope_id, valid_from desc);
insert into public.shop_commission_rules (scope, commission_bps, valid_from, note)
  values ('default', 1200, '2026-01-01', 'Default marketplace commission (test rate)');

------------------------------------------------------------------------------
-- Access helpers
------------------------------------------------------------------------------
create or replace function app.shop_role(p_supplier_id uuid) returns public.shop_supplier_role
language sql stable security definer set search_path = '' as $$
  select role from public.shop_supplier_members where supplier_id = p_supplier_id and user_id = auth.uid()
$$;

-- perm: 'any' | 'catalog' | 'orders' | 'finance' | 'settings' | 'members'
create or replace function app.shop_can(p_supplier_id uuid, p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case app.shop_role(p_supplier_id)
    when 'owner' then true
    when 'manager' then p_perm <> 'members'
    when 'catalog' then p_perm in ('any', 'catalog')
    when 'orders' then p_perm in ('any', 'orders')
    when 'finance' then p_perm in ('any', 'finance')
    else false end
$$;

create or replace function app.shop_product_visible(p_product_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.shop_products p join public.shop_suppliers s on s.id = p.supplier_id
                 where p.id = p_product_id and p.status = 'approved' and s.status = 'approved')
$$;

create or replace function app.shop_require_buyer() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_user();
  if not (app.is_professional() or app.is_platform_admin()) then perform app.raise_error('NF_SHOP_PRO_ONLY'); end if;
end $$;

-- Commission priority: product > supplier > category > default; inside one scope the latest valid rule wins.
create or replace function app.shop_commission_bps(p_product_id uuid, p_at timestamptz default now()) returns int
language sql stable security definer set search_path = '' as $$
  select r.commission_bps
  from public.shop_products p
  join public.shop_commission_rules r on
       (r.scope = 'product' and r.scope_id = p.id)
    or (r.scope = 'supplier' and r.scope_id = p.supplier_id)
    or (r.scope = 'category' and r.scope_id = p.category_id)
    or r.scope = 'default'
  where p.id = p_product_id and r.valid_from <= p_at and (r.valid_to is null or r.valid_to > p_at)
  order by case r.scope when 'product' then 1 when 'supplier' then 2 when 'category' then 3 else 4 end, r.valid_from desc
  limit 1
$$;

create or replace function app.shop_supplier_commission_bps(p_supplier_id uuid, p_at timestamptz default now()) returns int
language sql stable security definer set search_path = '' as $$
  select r.commission_bps from public.shop_commission_rules r
  where ((r.scope = 'supplier' and r.scope_id = p_supplier_id) or r.scope = 'default')
    and r.valid_from <= p_at and (r.valid_to is null or r.valid_to > p_at)
  order by case r.scope when 'supplier' then 1 else 2 end, r.valid_from desc limit 1
$$;

-- Localized texts for server-generated notifications.
create or replace function app.shop_t(p_key text, p_locale text) returns text
language sql immutable as $$
  with t as (select (jsonb_build_object(
      'supplier_submitted', '{"en":"New supplier application","pl":"Nowe zgłoszenie dostawcy","ru":"Новая заявка поставщика","uk":"Нова заявка постачальника"}'::jsonb,
      'product_submitted', '{"en":"Product awaiting moderation","pl":"Produkt czeka na moderację","ru":"Товар ждёт модерации","uk":"Товар чекає на модерацію"}'::jsonb,
      'supplier_approved', '{"en":"Your store is approved","pl":"Twój sklep został zatwierdzony","ru":"Ваш магазин одобрен","uk":"Ваш магазин схвалено"}'::jsonb,
      'supplier_rejected', '{"en":"Store application rejected","pl":"Zgłoszenie sklepu odrzucone","ru":"Заявка магазина отклонена","uk":"Заявку магазину відхилено"}'::jsonb,
      'supplier_suspended', '{"en":"Your store is suspended","pl":"Twój sklep został zawieszony","ru":"Ваш магазин приостановлен","uk":"Ваш магазин призупинено"}'::jsonb,
      'product_approved', '{"en":"Product published","pl":"Produkt opublikowany","ru":"Товар опубликован","uk":"Товар опубліковано"}'::jsonb,
      'product_rejected', '{"en":"Product rejected","pl":"Produkt odrzucony","ru":"Товар отклонён","uk":"Товар відхилено"}'::jsonb,
      'product_blocked', '{"en":"Product blocked","pl":"Produkt zablokowany","ru":"Товар заблокирован","uk":"Товар заблоковано"}'::jsonb,
      'back_in_stock', '{"en":"Back in stock","pl":"Znów dostępne","ru":"Снова в наличии","uk":"Знову в наявності"}'::jsonb
    ) -> p_key) as v)
  select coalesce((select v ->> p_locale from t), (select v ->> 'en' from t), p_key)
$$;

create or replace function app.shop_notify(p_user uuid, p_key text, p_body text, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_locale text;
begin
  select locale::text into v_locale from public.profiles where id = p_user;
  insert into public.in_app_notifications (user_id, category, title, body, data)
  values (p_user, 'shop', app.shop_t(p_key, coalesce(v_locale, 'en')), p_body, p_data || jsonb_build_object('kind', p_key));
end $$;

create or replace function app.shop_notify_admins(p_key text, p_body text, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare a record;
begin
  for a in select user_id from public.platform_admins loop perform app.shop_notify(a.user_id, p_key, p_body, p_data); end loop;
end $$;

create or replace function app.shop_notify_supplier(p_supplier_id uuid, p_roles public.shop_supplier_role[], p_key text, p_body text, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare m record;
begin
  for m in select user_id from public.shop_supplier_members where supplier_id = p_supplier_id and role = any(p_roles) loop
    perform app.shop_notify(m.user_id, p_key, p_body, p_data || jsonb_build_object('supplier_id', p_supplier_id));
  end loop;
end $$;

------------------------------------------------------------------------------
-- Guards (server-owned fields can change only inside RPCs or by admins)
------------------------------------------------------------------------------
create or replace function app.shop_rpc() returns boolean language sql stable as $$
  select coalesce(current_setting('nailflow.shop_rpc', true), '') = 'on'
$$;

create or replace function app.shop_suppliers_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if app.shop_rpc() or app.is_platform_admin() or auth.uid() is null then return new; end if;
  new.status := old.status; new.verified_at := old.verified_at; new.rejection_reason := old.rejection_reason;
  new.rating_avg := old.rating_avg; new.rating_count := old.rating_count; new.owner_id := old.owner_id;
  new.slug := old.slug; new.terms_version := old.terms_version; new.terms_accepted_at := old.terms_accepted_at;
  return new;
end $$;
create trigger trg_shop_suppliers_guard before update on public.shop_suppliers for each row execute function app.shop_suppliers_guard();

create or replace function app.shop_products_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if app.shop_rpc() or auth.uid() is null then return new; end if;
  if tg_op = 'INSERT' then
    if not app.is_platform_admin() then
      new.status := 'draft'; new.rating_avg := null; new.rating_count := 0; new.sales_count := 0; new.featured_until := null;
      new.rejection_reason := null; new.submitted_at := null; new.published_at := null; new.min_price_minor := null; new.in_stock := false;
    end if;
    return new;
  end if;
  if app.is_platform_admin() then return new; end if;
  new.supplier_id := old.supplier_id; new.rating_avg := old.rating_avg; new.rating_count := old.rating_count;
  new.sales_count := old.sales_count; new.featured_until := old.featured_until; new.rejection_reason := old.rejection_reason;
  new.submitted_at := old.submitted_at; new.published_at := old.published_at; new.min_price_minor := old.min_price_minor; new.in_stock := old.in_stock;
  -- Status changes only through RPCs (submit / moderate / archive).
  new.status := old.status;
  -- Content edits of a published product go back to moderation.
  if old.status = 'approved' and (new.category_id, new.brand, new.title, new.description, new.usage_instructions, new.composition,
      new.safety_info, new.attributes, new.video_path, new.return_policy)
      is distinct from (old.category_id, old.brand, old.title, old.description, old.usage_instructions, old.composition,
      old.safety_info, old.attributes, old.video_path, old.return_policy) then
    new.status := 'pending_review'; new.submitted_at := now();
    insert into public.shop_moderation_log (entity, entity_id, supplier_id, action, actor_id) values ('product', new.id, new.supplier_id, 'resubmitted_after_edit', auth.uid());
    perform app.shop_notify_admins('product_submitted', new.title, jsonb_build_object('product_id', new.id));
  end if;
  return new;
end $$;
create trigger trg_shop_products_guard before insert or update on public.shop_products for each row execute function app.shop_products_guard();

-- Images / documents of a published product are content too.
create or replace function app.shop_product_content_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_product uuid := coalesce(new.product_id, old.product_id); p public.shop_products;
begin
  if app.shop_rpc() or app.is_platform_admin() or auth.uid() is null then return null; end if;
  select * into p from public.shop_products where id = v_product;
  if p.status = 'approved' then
    perform set_config('nailflow.shop_rpc', 'on', true);
    update public.shop_products set status = 'pending_review', submitted_at = now() where id = v_product;
    perform set_config('nailflow.shop_rpc', 'off', true);
    insert into public.shop_moderation_log (entity, entity_id, supplier_id, action, actor_id) values ('product', v_product, p.supplier_id, 'resubmitted_after_edit', auth.uid());
    perform app.shop_notify_admins('product_submitted', p.title, jsonb_build_object('product_id', v_product));
  end if;
  return null;
end $$;
create trigger trg_shop_images_content after insert or delete on public.shop_product_images for each row execute function app.shop_product_content_changed();
create trigger trg_shop_documents_content after insert or delete on public.shop_product_documents for each row execute function app.shop_product_content_changed();

-- Variants: supplier id from the product, price history, product aggregates, back-in-stock alerts.
create or replace function app.shop_variants_before() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select supplier_id into new.supplier_id from public.shop_products where id = new.product_id;
  if tg_op = 'UPDATE' and not app.shop_rpc() then new.reserved := old.reserved; end if; -- reservations are server-owned
  if new.compare_at_price_minor is not null and new.compare_at_price_minor <= new.price_minor then new.compare_at_price_minor := null; end if;
  return new;
end $$;
create trigger trg_shop_variants_before before insert or update on public.shop_product_variants for each row execute function app.shop_variants_before();

create or replace function app.shop_refresh_product(p_product_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_min bigint; v_cur char(3); v_stock boolean;
begin
  select v.price_minor, v.currency into v_min, v_cur from public.shop_product_variants v
   where v.product_id = p_product_id and v.is_active order by v.price_minor limit 1;
  select exists (select 1 from public.shop_product_variants v where v.product_id = p_product_id and v.is_active and v.stock - v.reserved > 0) into v_stock;
  perform set_config('nailflow.shop_rpc', 'on', true);
  update public.shop_products set min_price_minor = v_min, currency = coalesce(v_cur, currency), in_stock = v_stock where id = p_product_id;
  perform set_config('nailflow.shop_rpc', 'off', true);
end $$;

create or replace function app.shop_variants_after() returns trigger
language plpgsql security definer set search_path = '' as $$
declare a record; v_title text;
begin
  if tg_op = 'DELETE' then perform app.shop_refresh_product(old.product_id); return null; end if;
  if tg_op = 'INSERT' or new.price_minor is distinct from old.price_minor or new.compare_at_price_minor is distinct from old.compare_at_price_minor then
    insert into public.shop_price_history (variant_id, price_minor, compare_at_price_minor, currency, changed_by)
    values (new.id, new.price_minor, new.compare_at_price_minor, new.currency, auth.uid());
  end if;
  perform app.shop_refresh_product(new.product_id);
  if tg_op = 'UPDATE' and new.is_active and old.stock - old.reserved <= 0 and new.stock - new.reserved > 0 and app.shop_product_visible(new.product_id) then
    select title into v_title from public.shop_products where id = new.product_id;
    for a in select user_id from public.shop_stock_alerts where variant_id = new.id and notified_at is null loop
      perform app.shop_notify(a.user_id, 'back_in_stock', concat_ws(' · ', v_title, new.name), jsonb_build_object('product_id', new.product_id, 'variant_id', new.id));
    end loop;
    update public.shop_stock_alerts set notified_at = now() where variant_id = new.id and notified_at is null;
  end if;
  return null;
end $$;
create trigger trg_shop_variants_after after insert or update or delete on public.shop_product_variants for each row execute function app.shop_variants_after();

------------------------------------------------------------------------------
-- RLS
------------------------------------------------------------------------------
alter table public.shop_suppliers enable row level security;
alter table public.shop_supplier_private enable row level security;
alter table public.shop_supplier_members enable row level security;
alter table public.shop_supplier_documents enable row level security;
alter table public.shop_shipping_options enable row level security;
alter table public.shop_categories enable row level security;
alter table public.shop_products enable row level security;
alter table public.shop_product_variants enable row level security;
alter table public.shop_product_images enable row level security;
alter table public.shop_product_documents enable row level security;
alter table public.shop_price_history enable row level security;
alter table public.shop_favorites enable row level security;
alter table public.shop_stock_alerts enable row level security;
alter table public.shop_moderation_log enable row level security;
alter table public.shop_commission_rules enable row level security;

create policy shop_suppliers_read on public.shop_suppliers for select to authenticated using (app.shop_can(id, 'any') or app.is_platform_admin());
create policy shop_suppliers_update on public.shop_suppliers for update to authenticated
  using (app.shop_can(id, 'settings') or app.is_platform_admin()) with check (app.shop_can(id, 'settings') or app.is_platform_admin());

create policy shop_private_read on public.shop_supplier_private for select to authenticated using (app.shop_can(supplier_id, 'settings') or app.is_platform_admin());
create policy shop_private_update on public.shop_supplier_private for update to authenticated
  using (app.shop_can(supplier_id, 'settings')) with check (app.shop_can(supplier_id, 'settings'));

create policy shop_members_read on public.shop_supplier_members for select to authenticated using (app.shop_can(supplier_id, 'any') or app.is_platform_admin());

create policy shop_documents_read on public.shop_supplier_documents for select to authenticated using (app.shop_can(supplier_id, 'settings') or app.is_platform_admin());
create policy shop_documents_insert on public.shop_supplier_documents for insert to authenticated
  with check (app.shop_can(supplier_id, 'settings') and status = 'pending' and reviewed_by is null and reviewed_at is null);
create policy shop_documents_delete on public.shop_supplier_documents for delete to authenticated using (app.shop_can(supplier_id, 'settings') and status <> 'accepted');

create policy shop_shipping_read on public.shop_shipping_options for select to authenticated using (app.shop_can(supplier_id, 'any') or app.is_platform_admin());
create policy shop_shipping_write on public.shop_shipping_options for all to authenticated
  using (app.shop_can(supplier_id, 'settings')) with check (app.shop_can(supplier_id, 'settings'));

create policy shop_categories_read on public.shop_categories for select to authenticated using (is_active or app.is_platform_admin());
create policy shop_categories_admin on public.shop_categories for all to authenticated using (app.is_platform_admin()) with check (app.is_platform_admin());

create policy shop_products_read on public.shop_products for select to authenticated using (app.shop_can(supplier_id, 'any') or app.is_platform_admin());
create policy shop_products_insert on public.shop_products for insert to authenticated with check (app.shop_can(supplier_id, 'catalog'));
create policy shop_products_update on public.shop_products for update to authenticated
  using (app.shop_can(supplier_id, 'catalog') or app.is_platform_admin()) with check (app.shop_can(supplier_id, 'catalog') or app.is_platform_admin());

create or replace function app.shop_product_supplier(p_product_id uuid) returns uuid
language sql stable security definer set search_path = '' as $$ select supplier_id from public.shop_products where id = p_product_id $$;

create policy shop_variants_read on public.shop_product_variants for select to authenticated using (app.shop_can(supplier_id, 'any') or app.is_platform_admin());
create policy shop_variants_write on public.shop_product_variants for all to authenticated
  using (app.shop_can(app.shop_product_supplier(product_id), 'catalog')) with check (app.shop_can(app.shop_product_supplier(product_id), 'catalog'));
create policy shop_images_read on public.shop_product_images for select to authenticated using (app.shop_can(app.shop_product_supplier(product_id), 'any') or app.is_platform_admin());
create policy shop_images_write on public.shop_product_images for all to authenticated
  using (app.shop_can(app.shop_product_supplier(product_id), 'catalog')) with check (app.shop_can(app.shop_product_supplier(product_id), 'catalog'));
create policy shop_pdocs_read on public.shop_product_documents for select to authenticated using (app.shop_can(app.shop_product_supplier(product_id), 'any') or app.is_platform_admin());
create policy shop_pdocs_write on public.shop_product_documents for all to authenticated
  using (app.shop_can(app.shop_product_supplier(product_id), 'catalog')) with check (app.shop_can(app.shop_product_supplier(product_id), 'catalog'));
create policy shop_price_history_read on public.shop_price_history for select to authenticated
  using (exists (select 1 from public.shop_product_variants v where v.id = variant_id and (app.shop_can(v.supplier_id, 'any') or app.is_platform_admin())));

create policy shop_favorites_own on public.shop_favorites for select to authenticated using (user_id = auth.uid());
create policy shop_favorites_insert on public.shop_favorites for insert to authenticated
  with check (user_id = auth.uid() and app.is_professional() and app.shop_product_visible(product_id));
create policy shop_favorites_update on public.shop_favorites for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy shop_favorites_delete on public.shop_favorites for delete to authenticated using (user_id = auth.uid());

create policy shop_alerts_own on public.shop_stock_alerts for select to authenticated using (user_id = auth.uid());
create or replace function app.shop_variant_alertable(p_variant_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.shop_product_variants v where v.id = p_variant_id and v.is_active
                 and v.stock - v.reserved <= 0 and app.shop_product_visible(v.product_id))
$$;
create policy shop_alerts_insert on public.shop_stock_alerts for insert to authenticated with check (
  user_id = auth.uid() and app.is_professional() and notified_at is null and app.shop_variant_alertable(variant_id));
create policy shop_alerts_delete on public.shop_stock_alerts for delete to authenticated using (user_id = auth.uid());

create policy shop_moderation_read on public.shop_moderation_log for select to authenticated using (app.shop_can(supplier_id, 'any') or app.is_platform_admin());
create policy shop_commission_admin on public.shop_commission_rules for all to authenticated using (app.is_platform_admin()) with check (app.is_platform_admin());

-- Audit of everything that affects money, publication or legal identity.
do $$
declare t text;
begin
  foreach t in array array['shop_suppliers', 'shop_supplier_private', 'shop_supplier_members', 'shop_supplier_documents',
                           'shop_products', 'shop_product_variants', 'shop_commission_rules', 'shop_categories'] loop
    execute format('create trigger trg_audit_%1$s after insert or update or delete on public.%1$I
                    for each row execute function app.audit_trigger()', t);
  end loop;
end $$;

------------------------------------------------------------------------------
-- Supplier lifecycle
------------------------------------------------------------------------------
create or replace function public.shop_register_supplier(p_display_name text, p_legal_name text, p_tax_id text, p_country char(2) default 'PL')
returns public.shop_suppliers
language plpgsql security definer set search_path = '' as $$
declare s public.shop_suppliers; v_slug text;
begin
  perform app.require_user();
  if (select count(*) from public.shop_suppliers where owner_id = auth.uid()) >= app.setting_int('shop_max_suppliers_per_user', 3) then
    perform app.raise_error('NF_SHOP_SUPPLIER_LIMIT');
  end if;
  if coalesce(trim(p_display_name), '') = '' then perform app.raise_error('NF_VALIDATION', 'Store name is required'); end if;
  v_slug := trim(both '-' from regexp_replace(lower(translate(trim(p_display_name),
    'ąćęłńóśźżäöüßéèàçа', 'acelnoszzaousseeaca')), '[^a-z0-9]+', '-', 'g'));
  if char_length(v_slug) < 3 then v_slug := 'store'; end if;
  v_slug := left(v_slug, 60) || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
  insert into public.shop_suppliers (owner_id, display_name, slug, ships_from_country, ship_to_countries)
  values (auth.uid(), trim(p_display_name), v_slug, upper(p_country), array[upper(p_country)::text]) returning * into s;
  insert into public.shop_supplier_members (supplier_id, user_id, role) values (s.id, auth.uid(), 'owner');
  insert into public.shop_supplier_private (supplier_id, legal_name, tax_id, country) values (s.id, nullif(trim(p_legal_name), ''), nullif(trim(p_tax_id), ''), upper(p_country));
  return s;
end $$;

create or replace function public.shop_submit_supplier(p_supplier_id uuid, p_terms_version text) returns public.shop_suppliers
language plpgsql security definer set search_path = '' as $$
declare s public.shop_suppliers; p public.shop_supplier_private; v_missing text[] := '{}';
begin
  perform app.require_user();
  if not app.shop_can(p_supplier_id, 'settings') then perform app.raise_error('NF_FORBIDDEN'); end if;
  select * into s from public.shop_suppliers where id = p_supplier_id for update;
  if s.status not in ('draft', 'rejected') then perform app.raise_error('NF_INVALID_STATUS_TRANSITION'); end if;
  select * into p from public.shop_supplier_private where supplier_id = s.id;
  if coalesce(p.legal_name, '') = '' then v_missing := array_append(v_missing, 'legal_name'); end if;
  if coalesce(p.tax_id, '') = '' then v_missing := array_append(v_missing, 'tax_id'); end if;
  if p.registered_address is null or coalesce(p.registered_address ->> 'city', '') = '' then v_missing := array_append(v_missing, 'registered_address'); end if;
  if s.email is null or s.phone is null then v_missing := array_append(v_missing, 'contacts'); end if;
  if coalesce(s.return_policy, '') = '' or s.return_address is null then v_missing := array_append(v_missing, 'returns'); end if;
  if not exists (select 1 from public.shop_shipping_options o where o.supplier_id = s.id and o.is_active) then v_missing := array_append(v_missing, 'shipping'); end if;
  if not exists (select 1 from public.shop_supplier_documents d where d.supplier_id = s.id and d.kind = 'registration' and d.status <> 'rejected') then
    v_missing := array_append(v_missing, 'registration_document');
  end if;
  if coalesce(trim(p_terms_version), '') = '' then v_missing := array_append(v_missing, 'terms'); end if;
  if cardinality(v_missing) > 0 then perform app.raise_error('NF_SHOP_INCOMPLETE', array_to_string(v_missing, ','), jsonb_build_object('missing', v_missing)); end if;
  perform set_config('nailflow.shop_rpc', 'on', true);
  update public.shop_suppliers set status = 'pending_review', terms_version = p_terms_version, terms_accepted_at = now(), rejection_reason = null
   where id = s.id returning * into s;
  perform set_config('nailflow.shop_rpc', 'off', true);
  insert into public.shop_moderation_log (entity, entity_id, supplier_id, action, actor_id) values ('supplier', s.id, s.id, 'submitted', auth.uid());
  perform app.shop_notify_admins('supplier_submitted', s.display_name, jsonb_build_object('supplier_id', s.id));
  return s;
end $$;

create or replace function public.shop_review_supplier(p_supplier_id uuid, p_action text, p_reason text default null) returns public.shop_suppliers
language plpgsql security definer set search_path = '' as $$
declare s public.shop_suppliers; v_to public.shop_supplier_status; v_key text;
begin
  perform app.require_user();
  if not app.is_platform_admin() then perform app.raise_error('NF_FORBIDDEN'); end if;
  select * into s from public.shop_suppliers where id = p_supplier_id for update;
  if s.id is null then perform app.raise_error('NF_NOT_FOUND'); end if;
  if p_action = 'approve' and s.status in ('pending_review', 'suspended') then v_to := 'approved'; v_key := 'supplier_approved';
  elsif p_action = 'reject' and s.status = 'pending_review' then v_to := 'rejected'; v_key := 'supplier_rejected';
  elsif p_action = 'suspend' and s.status = 'approved' then v_to := 'suspended'; v_key := 'supplier_suspended';
  else perform app.raise_error('NF_INVALID_STATUS_TRANSITION');
  end if;
  if v_to in ('rejected', 'suspended') and coalesce(trim(p_reason), '') = '' then perform app.raise_error('NF_VALIDATION', 'Reason is required'); end if;
  perform set_config('nailflow.shop_rpc', 'on', true);
  update public.shop_suppliers set status = v_to, rejection_reason = case when v_to = 'approved' then null else p_reason end,
         verified_at = case when v_to = 'approved' then coalesce(verified_at, now()) else verified_at end
   where id = s.id returning * into s;
  perform set_config('nailflow.shop_rpc', 'off', true);
  insert into public.shop_moderation_log (entity, entity_id, supplier_id, action, reason, actor_id) values ('supplier', s.id, s.id, p_action, p_reason, auth.uid());
  perform app.shop_notify_supplier(s.id, '{owner,manager}', v_key, coalesce(p_reason, s.display_name), '{}'::jsonb);
  return s;
end $$;

create or replace function public.shop_review_document(p_document_id uuid, p_status public.shop_document_status, p_note text default null)
returns public.shop_supplier_documents
language plpgsql security definer set search_path = '' as $$
declare d public.shop_supplier_documents;
begin
  perform app.require_user();
  if not app.is_platform_admin() then perform app.raise_error('NF_FORBIDDEN'); end if;
  if p_status = 'pending' then perform app.raise_error('NF_VALIDATION'); end if;
  update public.shop_supplier_documents set status = p_status, review_note = p_note, reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_document_id returning * into d;
  if d.id is null then perform app.raise_error('NF_NOT_FOUND'); end if;
  insert into public.shop_moderation_log (entity, entity_id, supplier_id, action, reason, actor_id) values ('document', d.id, d.supplier_id, p_status::text, p_note, auth.uid());
  return d;
end $$;

create or replace function public.shop_add_member(p_supplier_id uuid, p_email text, p_role public.shop_supplier_role) returns public.shop_supplier_members
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; m public.shop_supplier_members;
begin
  perform app.require_user();
  if not app.shop_can(p_supplier_id, 'members') then perform app.raise_error('NF_FORBIDDEN'); end if;
  if p_role = 'owner' then perform app.raise_error('NF_OWNER_IMMUTABLE'); end if;
  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  if v_user is null then perform app.raise_error('NF_NOT_FOUND', 'No NAILFLOW account with this email'); end if;
  insert into public.shop_supplier_members (supplier_id, user_id, role) values (p_supplier_id, v_user, p_role)
  on conflict (supplier_id, user_id) do update set role = excluded.role where shop_supplier_members.role <> 'owner'
  returning * into m;
  if m.id is null then perform app.raise_error('NF_OWNER_IMMUTABLE'); end if;
  return m;
end $$;

create or replace function public.shop_list_members(p_supplier_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_user();
  if not app.shop_can(p_supplier_id, 'any') then perform app.raise_error('NF_FORBIDDEN'); end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'user_id', m.user_id, 'role', m.role, 'created_at', m.created_at,
      'name', p.full_name, 'email', u.email) order by m.role = 'owner' desc, m.created_at)
    from public.shop_supplier_members m join auth.users u on u.id = m.user_id left join public.profiles p on p.id = m.user_id
    where m.supplier_id = p_supplier_id), '[]'::jsonb);
end $$;

create or replace function public.shop_remove_member(p_member_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.shop_supplier_members;
begin
  perform app.require_user();
  select * into m from public.shop_supplier_members where id = p_member_id;
  if m.id is null or not app.shop_can(m.supplier_id, 'members') then perform app.raise_error('NF_FORBIDDEN'); end if;
  if m.role = 'owner' then perform app.raise_error('NF_OWNER_IMMUTABLE'); end if;
  delete from public.shop_supplier_members where id = m.id;
end $$;

------------------------------------------------------------------------------
-- Product lifecycle
------------------------------------------------------------------------------
create or replace function public.shop_submit_product(p_product_id uuid) returns public.shop_products
language plpgsql security definer set search_path = '' as $$
declare p public.shop_products; s public.shop_suppliers; c public.shop_categories; v_missing text[] := '{}'; k public.shop_document_kind;
begin
  perform app.require_user();
  select * into p from public.shop_products where id = p_product_id for update;
  if p.id is null or not app.shop_can(p.supplier_id, 'catalog') then perform app.raise_error('NF_NOT_FOUND'); end if;
  if p.status not in ('draft', 'rejected') then perform app.raise_error('NF_INVALID_STATUS_TRANSITION'); end if;
  select * into s from public.shop_suppliers where id = p.supplier_id;
  if s.status not in ('pending_review', 'approved') then perform app.raise_error('NF_SHOP_SUPPLIER_NOT_APPROVED'); end if;
  select * into c from public.shop_categories where id = p.category_id;
  if c.id is null then v_missing := array_append(v_missing, 'category'); end if;
  if coalesce(p.brand, '') = '' then v_missing := array_append(v_missing, 'brand'); end if;
  if char_length(coalesce(p.description, '')) < 20 then v_missing := array_append(v_missing, 'description'); end if;
  if not exists (select 1 from public.shop_product_images i where i.product_id = p.id) then v_missing := array_append(v_missing, 'images'); end if;
  if not exists (select 1 from public.shop_product_variants v where v.product_id = p.id and v.is_active) then v_missing := array_append(v_missing, 'variants'); end if;
  if c.id is not null then
    foreach k in array c.required_documents loop
      if not exists (select 1 from public.shop_product_documents d where d.product_id = p.id and d.kind = k) then v_missing := array_append(v_missing, ('document_' || k::text)); end if;
    end loop;
  end if;
  if cardinality(v_missing) > 0 then perform app.raise_error('NF_SHOP_INCOMPLETE', array_to_string(v_missing, ','), jsonb_build_object('missing', v_missing)); end if;
  perform set_config('nailflow.shop_rpc', 'on', true);
  update public.shop_products set status = 'pending_review', submitted_at = now(), rejection_reason = null where id = p.id returning * into p;
  perform set_config('nailflow.shop_rpc', 'off', true);
  insert into public.shop_moderation_log (entity, entity_id, supplier_id, action, actor_id) values ('product', p.id, p.supplier_id, 'submitted', auth.uid());
  perform app.shop_notify_admins('product_submitted', p.title, jsonb_build_object('product_id', p.id));
  return p;
end $$;

create or replace function public.shop_moderate_product(p_product_id uuid, p_action text, p_reason text default null) returns public.shop_products
language plpgsql security definer set search_path = '' as $$
declare p public.shop_products; v_to public.shop_product_status; v_key text;
begin
  perform app.require_user();
  if not app.is_platform_admin() then perform app.raise_error('NF_FORBIDDEN'); end if;
  select * into p from public.shop_products where id = p_product_id for update;
  if p.id is null then perform app.raise_error('NF_NOT_FOUND'); end if;
  if p_action = 'approve' and p.status in ('pending_review', 'blocked') then
    if not exists (select 1 from public.shop_suppliers s where s.id = p.supplier_id and s.status = 'approved') then perform app.raise_error('NF_SHOP_SUPPLIER_NOT_APPROVED'); end if;
    v_to := 'approved'; v_key := 'product_approved';
  elsif p_action = 'reject' and p.status = 'pending_review' then v_to := 'rejected'; v_key := 'product_rejected';
  elsif p_action = 'block' and p.status in ('approved', 'pending_review') then v_to := 'blocked'; v_key := 'product_blocked';
  else perform app.raise_error('NF_INVALID_STATUS_TRANSITION');
  end if;
  if v_to <> 'approved' and coalesce(trim(p_reason), '') = '' then perform app.raise_error('NF_VALIDATION', 'Reason is required'); end if;
  perform set_config('nailflow.shop_rpc', 'on', true);
  update public.shop_products set status = v_to, rejection_reason = case when v_to = 'approved' then null else p_reason end,
         published_at = case when v_to = 'approved' then coalesce(published_at, now()) else published_at end
   where id = p.id returning * into p;
  perform set_config('nailflow.shop_rpc', 'off', true);
  insert into public.shop_moderation_log (entity, entity_id, supplier_id, action, reason, actor_id) values ('product', p.id, p.supplier_id, p_action, p_reason, auth.uid());
  perform app.shop_notify_supplier(p.supplier_id, '{owner,manager,catalog}', v_key, case when p_reason is null then p.title else p.title || ': ' || p_reason end,
    jsonb_build_object('product_id', p.id));
  return p;
end $$;

create or replace function public.shop_set_product_archived(p_product_id uuid, p_archived boolean) returns public.shop_products
language plpgsql security definer set search_path = '' as $$
declare p public.shop_products;
begin
  perform app.require_user();
  select * into p from public.shop_products where id = p_product_id for update;
  if p.id is null or not app.shop_can(p.supplier_id, 'catalog') then perform app.raise_error('NF_NOT_FOUND'); end if;
  if p.status = 'blocked' then perform app.raise_error('NF_INVALID_STATUS_TRANSITION'); end if;
  if p_archived = (p.status = 'archived') then return p; end if;
  perform set_config('nailflow.shop_rpc', 'on', true);
  update public.shop_products set status = case when p_archived then 'archived' else 'draft' end::public.shop_product_status where id = p.id returning * into p;
  perform set_config('nailflow.shop_rpc', 'off', true);
  insert into public.shop_moderation_log (entity, entity_id, supplier_id, action, actor_id)
  values ('product', p.id, p.supplier_id, case when p_archived then 'archived' else 'unarchived' end, auth.uid());
  return p;
end $$;

------------------------------------------------------------------------------
-- Buyer read models
------------------------------------------------------------------------------
create or replace function app.shop_category_name(p_names jsonb) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(p_names ->> (select locale::text from public.profiles where id = auth.uid()), p_names ->> 'en')
$$;

create or replace function app.shop_card(p_product_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'title', p.title, 'brand', p.brand, 'category_id', p.category_id,
    'supplier', jsonb_build_object('id', s.id, 'name', s.display_name),
    'image', (select i.storage_path from public.shop_product_images i where i.product_id = p.id order by i.sort_order, i.created_at limit 1),
    'price_minor', p.min_price_minor, 'currency', p.currency,
    'compare_at_price_minor', (select v.compare_at_price_minor from public.shop_product_variants v
                               where v.product_id = p.id and v.is_active order by v.price_minor limit 1),
    'rating_avg', p.rating_avg, 'rating_count', p.rating_count, 'in_stock', p.in_stock,
    'is_favorite', exists (select 1 from public.shop_favorites f where f.product_id = p.id and f.user_id = auth.uid()))
  from public.shop_products p join public.shop_suppliers s on s.id = p.supplier_id
  where p.id = p_product_id
$$;

create or replace function public.shop_search(
  p_query text default null, p_category_id uuid default null, p_brands text[] default null,
  p_price_min bigint default null, p_price_max bigint default null, p_min_rating numeric default null,
  p_in_stock boolean default false, p_supplier_id uuid default null, p_ship_from text default null,
  p_max_days int default null, p_attributes jsonb default '{}'::jsonb, p_sort text default 'popular',
  p_limit int default 24, p_offset int default 0
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_q text := nullif(trim(coalesce(p_query, '')), '');
  v_ts tsquery;
  v_result jsonb;
begin
  perform app.shop_require_buyer();
  if p_limit not between 1 and 60 or p_offset < 0 then perform app.raise_error('NF_VALIDATION'); end if;
  if v_q is not null then
    v_ts := (select to_tsquery('simple', string_agg(regexp_replace(w, '[^[:alnum:]]', '', 'g') || ':*', ' & '))
             from regexp_split_to_table(lower(v_q), '\s+') w where regexp_replace(w, '[^[:alnum:]]', '', 'g') <> '');
  end if;
  with recursive cats as (
    select id from public.shop_categories where id = p_category_id
    union all select c.id from public.shop_categories c join cats on c.parent_id = cats.id
  ),
  base as (
    select p.*, s.display_name as supplier_name,
           s.handling_days + coalesce((select min(o.max_days) from public.shop_shipping_options o where o.supplier_id = s.id and o.is_active), 99) as delivery_days
    from public.shop_products p join public.shop_suppliers s on s.id = p.supplier_id
    where p.status = 'approved' and s.status = 'approved'
      and (p_category_id is null or p.category_id in (select id from cats))
      and (p_supplier_id is null or p.supplier_id = p_supplier_id)
      and (p_ship_from is null or s.ships_from_country = upper(p_ship_from))
      and (p_min_rating is null or coalesce(p.rating_avg, 0) >= p_min_rating)
      and (not coalesce(p_in_stock, false) or p.in_stock)
      and (p_price_min is null or p.min_price_minor >= p_price_min)
      and (p_price_max is null or p.min_price_minor <= p_price_max)
      and (coalesce(p_attributes, '{}'::jsonb) = '{}'::jsonb or p.attributes @> p_attributes
           or exists (select 1 from public.shop_product_variants v where v.product_id = p.id and v.is_active and v.options @> p_attributes))
      and (v_q is null
           or (v_ts is not null and p.search @@ v_ts)
           or p.title ilike '%' || v_q || '%'
           or s.display_name ilike '%' || v_q || '%'
           or exists (select 1 from public.shop_product_variants v where v.product_id = p.id and lower(v.sku) = lower(v_q)))
  ),
  filtered as (
    select * from base
    where (p_brands is null or cardinality(p_brands) = 0 or brand = any(p_brands))
      and (p_max_days is null or delivery_days <= p_max_days)
  ),
  page as (
    select id from filtered
    order by
      case when p_sort = 'price_asc' then min_price_minor end asc nulls last,
      case when p_sort = 'price_desc' then min_price_minor end desc nulls last,
      case when p_sort = 'new' then published_at end desc nulls last,
      case when p_sort = 'rating' then coalesce(rating_avg, 0) end desc,
      case when v_ts is not null and p_sort = 'relevance' then ts_rank(search, v_ts) end desc,
      sales_count desc, coalesce(rating_avg, 0) desc, published_at desc, id
    limit p_limit offset p_offset
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(app.shop_card(pg.id) order by ord) from (select id, row_number() over () as ord from page) pg), '[]'::jsonb),
    'total', (select count(*) from filtered),
    'facets', jsonb_build_object(
      'brands', coalesce((select jsonb_agg(jsonb_build_object('brand', brand, 'count', n) order by n desc, brand)
                          from (select brand, count(*) n from base where brand is not null group by brand) b), '[]'::jsonb),
      'price', (select jsonb_build_object('min', min(min_price_minor), 'max', max(min_price_minor)) from base)))
  into v_result;
  return v_result;
end $$;

create or replace function public.shop_home() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  perform app.shop_require_buyer();
  with visible as (
    select p.* from public.shop_products p join public.shop_suppliers s on s.id = p.supplier_id
    where p.status = 'approved' and s.status = 'approved'
  ),
  fav_cats as (
    select distinct p.category_id from public.shop_favorites f join public.shop_products p on p.id = f.product_id where f.user_id = auth.uid()
  )
  select jsonb_build_object(
    'commerce_enabled', app.billing_live(),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'slug', c.slug, 'name', app.shop_category_name(c.names), 'image', c.image_path,
                              'products', (select count(*) from visible v where v.category_id = c.id)) order by c.sort_order)
                            from public.shop_categories c where c.is_active and c.is_featured and c.parent_id is null), '[]'::jsonb),
    'best_sellers', coalesce((select jsonb_agg(app.shop_card(x.id) order by x.sales_count desc)
                              from (select id, sales_count from visible where sales_count > 0 order by sales_count desc limit 10) x), '[]'::jsonb),
    'new_arrivals', coalesce((select jsonb_agg(app.shop_card(x.id) order by x.published_at desc)
                              from (select id, published_at from visible order by published_at desc nulls last limit 10) x), '[]'::jsonb),
    'special_offers', coalesce((select jsonb_agg(app.shop_card(x.id))
                                from (select v.id from visible v where exists (select 1 from public.shop_product_variants pv
                                      where pv.product_id = v.id and pv.is_active and pv.compare_at_price_minor > pv.price_minor)
                                      order by v.sales_count desc limit 10) x), '[]'::jsonb),
    'recommended', coalesce((select jsonb_agg(app.shop_card(x.id))
                             from (select v.id from visible v
                                   where v.category_id in (select category_id from fav_cats)
                                     and not exists (select 1 from public.shop_favorites f where f.product_id = v.id and f.user_id = auth.uid())
                                   order by v.sales_count desc, v.rating_avg desc nulls last limit 10) x), '[]'::jsonb),
    'recommended_reason', case when exists (select 1 from fav_cats) then 'favorites' end,
    'trusted_suppliers', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.display_name, 'logo', s.logo_path,
                                     'rating_avg', s.rating_avg, 'products', (select count(*) from visible v where v.supplier_id = s.id)) order by s.rating_avg desc nulls last, s.verified_at)
                                   from public.shop_suppliers s
                                   where s.status = 'approved' and s.verified_at is not null and exists (select 1 from visible v where v.supplier_id = s.id)), '[]'::jsonb)
  ) into v;
  return v;
end $$;

create or replace function public.shop_get_product(p_product_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.shop_products; s public.shop_suppliers; v_own boolean; c public.shop_categories;
begin
  perform app.require_user();
  select * into p from public.shop_products where id = p_product_id;
  if p.id is null then perform app.raise_error('NF_NOT_FOUND'); end if;
  v_own := app.shop_can(p.supplier_id, 'any') or app.is_platform_admin();
  if not v_own then
    perform app.shop_require_buyer();
    if not app.shop_product_visible(p.id) then perform app.raise_error('NF_NOT_FOUND'); end if;
  end if;
  select * into s from public.shop_suppliers where id = p.supplier_id;
  select * into c from public.shop_categories where id = p.category_id;
  return jsonb_build_object(
    'id', p.id, 'status', p.status, 'title', p.title, 'brand', p.brand, 'description', p.description,
    'usage_instructions', p.usage_instructions, 'composition', p.composition, 'safety_info', p.safety_info,
    'attributes', p.attributes, 'video_path', p.video_path, 'currency', p.currency,
    'rating_avg', p.rating_avg, 'rating_count', p.rating_count, 'in_stock', p.in_stock,
    'return_policy', coalesce(p.return_policy, s.return_policy),
    'category', case when c.id is null then null else jsonb_build_object('id', c.id, 'name', app.shop_category_name(c.names)) end,
    'is_favorite', exists (select 1 from public.shop_favorites f where f.product_id = p.id and f.user_id = auth.uid()),
    'commerce_enabled', app.billing_live(),
    'variants', coalesce((select jsonb_agg(jsonb_build_object(
        'id', v.id, 'sku', v.sku, 'name', v.name, 'options', v.options, 'price_minor', v.price_minor,
        'compare_at_price_minor', v.compare_at_price_minor, 'currency', v.currency,
        'available', v.stock - v.reserved > 0,
        'stock', case when s.show_stock or v_own then v.stock - v.reserved end,
        'alert_subscribed', exists (select 1 from public.shop_stock_alerts a where a.variant_id = v.id and a.user_id = auth.uid() and a.notified_at is null))
        order by v.sort_order, v.price_minor)
      from public.shop_product_variants v where v.product_id = p.id and v.is_active), '[]'::jsonb),
    'images', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'path', i.storage_path, 'alt', i.alt, 'variant_id', i.variant_id) order by i.sort_order, i.created_at)
      from public.shop_product_images i where i.product_id = p.id), '[]'::jsonb),
    'documents', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'path', d.storage_path, 'file_name', d.file_name, 'language', d.language))
      from public.shop_product_documents d where d.product_id = p.id and (d.is_public or v_own)), '[]'::jsonb),
    'supplier', jsonb_build_object('id', s.id, 'name', s.display_name, 'logo', s.logo_path, 'rating_avg', s.rating_avg, 'rating_count', s.rating_count,
      'ships_from_country', s.ships_from_country, 'handling_days', s.handling_days, 'verified', s.verified_at is not null),
    'shipping', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'carrier', o.carrier, 'price_minor', o.price_minor, 'currency', o.currency,
        'free_from_minor', o.free_from_minor, 'min_days', o.min_days + s.handling_days, 'max_days', o.max_days + s.handling_days, 'countries', o.countries) order by o.sort_order, o.price_minor)
      from public.shop_shipping_options o where o.supplier_id = s.id and o.is_active), '[]'::jsonb)
  );
end $$;

create or replace function public.shop_get_supplier(p_supplier_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.shop_suppliers;
begin
  perform app.shop_require_buyer();
  select * into s from public.shop_suppliers where id = p_supplier_id;
  if s.id is null or (s.status <> 'approved' and not app.shop_can(s.id, 'any') and not app.is_platform_admin()) then perform app.raise_error('NF_NOT_FOUND'); end if;
  return jsonb_build_object('id', s.id, 'name', s.display_name, 'description', s.description, 'logo', s.logo_path, 'website', s.website,
    'ships_from_country', s.ships_from_country, 'ship_to_countries', s.ship_to_countries, 'handling_days', s.handling_days,
    'return_policy', s.return_policy, 'rating_avg', s.rating_avg, 'rating_count', s.rating_count, 'verified', s.verified_at is not null,
    'member_since', s.created_at,
    'products', (select count(*) from public.shop_products p where p.supplier_id = s.id and p.status = 'approved'));
end $$;

create or replace function public.shop_my_favorites() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.shop_require_buyer();
  return coalesce((select jsonb_agg(app.shop_card(f.product_id) order by f.created_at desc)
                   from public.shop_favorites f where f.user_id = auth.uid() and app.shop_product_visible(f.product_id)), '[]'::jsonb);
end $$;

------------------------------------------------------------------------------
-- Supplier dashboard & admin read models
------------------------------------------------------------------------------
create or replace function public.shop_my_suppliers() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.display_name, 'status', s.status, 'role', m.role, 'logo', s.logo_path) order by s.created_at), '[]'::jsonb)
  from public.shop_supplier_members m join public.shop_suppliers s on s.id = m.supplier_id where m.user_id = auth.uid()
$$;

create or replace function public.shop_supplier_overview(p_supplier_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.shop_suppliers;
begin
  perform app.require_user();
  if not app.shop_can(p_supplier_id, 'any') then perform app.raise_error('NF_FORBIDDEN'); end if;
  select * into s from public.shop_suppliers where id = p_supplier_id;
  return jsonb_build_object(
    'supplier', jsonb_build_object('id', s.id, 'name', s.display_name, 'status', s.status, 'rejection_reason', s.rejection_reason,
                                   'verified', s.verified_at is not null, 'role', app.shop_role(s.id)),
    'commerce_enabled', app.billing_live(),
    'commission_bps', app.shop_supplier_commission_bps(s.id),
    'products', (select jsonb_build_object(
        'total', count(*) filter (where status <> 'archived'),
        'approved', count(*) filter (where status = 'approved'),
        'pending_review', count(*) filter (where status = 'pending_review'),
        'draft', count(*) filter (where status = 'draft'),
        'rejected', count(*) filter (where status in ('rejected', 'blocked')))
      from public.shop_products where supplier_id = s.id),
    'low_stock', coalesce((select jsonb_agg(jsonb_build_object('product_id', p.id, 'variant_id', v.id, 'title', p.title, 'variant', v.name, 'sku', v.sku,
        'available', v.stock - v.reserved) order by v.stock - v.reserved, p.title)
      from public.shop_product_variants v join public.shop_products p on p.id = v.product_id
      where v.supplier_id = s.id and v.is_active and p.status <> 'archived' and v.stock - v.reserved <= v.low_stock_threshold), '[]'::jsonb),
    'checklist', jsonb_build_object(
      'legal', exists (select 1 from public.shop_supplier_private x where x.supplier_id = s.id and x.legal_name is not null and x.tax_id is not null
                       and x.registered_address ->> 'city' is not null),
      'contacts', s.email is not null and s.phone is not null,
      'returns', s.return_policy is not null and s.return_address is not null,
      'shipping', exists (select 1 from public.shop_shipping_options o where o.supplier_id = s.id and o.is_active),
      'documents', exists (select 1 from public.shop_supplier_documents d where d.supplier_id = s.id and d.kind = 'registration' and d.status <> 'rejected'))
  );
end $$;

create or replace function public.shop_supplier_products(p_supplier_id uuid, p_status public.shop_product_status default null, p_query text default null,
  p_limit int default 50, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_user();
  if not app.shop_can(p_supplier_id, 'any') then perform app.raise_error('NF_FORBIDDEN'); end if;
  return coalesce((select jsonb_agg(x order by x ->> 'updated_at' desc) from (
    select jsonb_build_object('id', p.id, 'title', p.title, 'brand', p.brand, 'status', p.status, 'rejection_reason', p.rejection_reason,
      'price_minor', p.min_price_minor, 'currency', p.currency, 'in_stock', p.in_stock, 'updated_at', p.updated_at,
      'image', (select i.storage_path from public.shop_product_images i where i.product_id = p.id order by i.sort_order limit 1),
      'variants', (select count(*) from public.shop_product_variants v where v.product_id = p.id and v.is_active),
      'stock', (select coalesce(sum(v.stock - v.reserved), 0) from public.shop_product_variants v where v.product_id = p.id and v.is_active)) as x
    from public.shop_products p
    where p.supplier_id = p_supplier_id and (p_status is null or p.status = p_status)
      and (p_query is null or p.title ilike '%' || p_query || '%' or exists (select 1 from public.shop_product_variants v where v.product_id = p.id and v.sku ilike p_query || '%'))
    order by p.updated_at desc limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0)) q), '[]'::jsonb);
end $$;

create or replace function public.shop_admin_queue() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_user();
  if not app.is_platform_admin() then perform app.raise_error('NF_FORBIDDEN'); end if;
  return jsonb_build_object(
    'suppliers', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.display_name, 'status', s.status, 'submitted_at', s.updated_at,
        'legal_name', x.legal_name, 'tax_id', x.tax_id, 'vat_id', x.vat_id, 'registry_id', x.registry_id, 'country', x.country,
        'address', x.registered_address, 'email', s.email, 'phone', s.phone,
        'documents', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'path', d.storage_path, 'file_name', d.file_name, 'status', d.status)), '[]'::jsonb)
                      from public.shop_supplier_documents d where d.supplier_id = s.id)) order by s.updated_at)
      from public.shop_suppliers s join public.shop_supplier_private x on x.supplier_id = s.id where s.status = 'pending_review'), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(app.shop_card(p.id) || jsonb_build_object('status', p.status, 'submitted_at', p.submitted_at,
        'supplier_status', (select status from public.shop_suppliers where id = p.supplier_id)) order by p.submitted_at)
      from public.shop_products p where p.status = 'pending_review'), '[]'::jsonb));
end $$;

------------------------------------------------------------------------------
-- Storage: shop-media (public images) and shop-documents (private). Path: suppliers/<supplier_id>/…
------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('shop-media', 'shop-media', true, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic']),
  ('shop-documents', 'shop-documents', false, 20971520, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

create or replace function app.shop_path_supplier(p_name text) returns uuid
language sql immutable as $$
  select case when (storage.foldername(p_name))[1] = 'suppliers' then app.try_uuid((storage.foldername(p_name))[2]) end
$$;

create or replace function app.shop_document_public(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.shop_product_documents d where d.storage_path = p_name and d.is_public and app.shop_product_visible(d.product_id))
$$;

create policy "shop-media read" on storage.objects for select to anon, authenticated using (bucket_id = 'shop-media');
create policy "shop-media write" on storage.objects for insert to authenticated with check (
  bucket_id = 'shop-media' and (app.shop_can(app.shop_path_supplier(name), 'catalog') or app.shop_can(app.shop_path_supplier(name), 'settings')
    or ((storage.foldername(name))[1] = 'categories' and app.is_platform_admin())));
create policy "shop-media delete" on storage.objects for delete to authenticated using (
  bucket_id = 'shop-media' and (app.shop_can(app.shop_path_supplier(name), 'catalog') or app.shop_can(app.shop_path_supplier(name), 'settings')
    or app.is_platform_admin()));

create policy "shop-documents read" on storage.objects for select to authenticated using (
  bucket_id = 'shop-documents' and (app.shop_can(app.shop_path_supplier(name), 'any') or app.is_platform_admin()
    or (app.is_professional() and app.shop_document_public(name))));
create policy "shop-documents write" on storage.objects for insert to authenticated with check (
  bucket_id = 'shop-documents' and (app.shop_can(app.shop_path_supplier(name), 'catalog') or app.shop_can(app.shop_path_supplier(name), 'settings')));
create policy "shop-documents delete" on storage.objects for delete to authenticated using (
  bucket_id = 'shop-documents' and (app.shop_can(app.shop_path_supplier(name), 'catalog') or app.shop_can(app.shop_path_supplier(name), 'settings')));

------------------------------------------------------------------------------
-- Grants (explicit per function; no blanket grant on schema app)
------------------------------------------------------------------------------
grant select, insert, update, delete on public.shop_suppliers, public.shop_supplier_private, public.shop_supplier_members, public.shop_supplier_documents,
  public.shop_shipping_options, public.shop_categories, public.shop_products, public.shop_product_variants, public.shop_product_images,
  public.shop_product_documents, public.shop_price_history, public.shop_favorites, public.shop_stock_alerts, public.shop_moderation_log,
  public.shop_commission_rules to authenticated;
grant execute on function app.shop_role(uuid), app.shop_can(uuid, text), app.shop_product_visible(uuid), app.shop_product_supplier(uuid),
  app.shop_path_supplier(text), app.shop_document_public(text), app.shop_rpc(), app.shop_variant_alertable(uuid) to authenticated;
revoke execute on function app.shop_notify(uuid, text, text, jsonb), app.shop_notify_admins(text, text, jsonb),
  app.shop_notify_supplier(uuid, public.shop_supplier_role[], text, text, jsonb), app.shop_refresh_product(uuid) from public, anon, authenticated;
