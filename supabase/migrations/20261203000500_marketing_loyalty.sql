-- NAILFLOW · 0005 · Marketing campaigns, recipients, loyalty programs & ledger, referrals.

create type public.client_segment as enum ('all', 'new', 'regular', 'time_to_book', 'lapsed', 'no_show', 'birthday', 'custom');
create type public.campaign_status as enum ('draft', 'scheduled', 'sending', 'sent', 'cancelled');
create type public.discount_type as enum ('percent', 'fixed');
create type public.loyalty_program_kind as enum ('nth_visit_reward', 'points', 'visit_bonus');
create type public.loyalty_reward_kind as enum ('percent_discount', 'fixed_discount', 'points', 'gift');
create type public.loyalty_tx_kind as enum ('accrual', 'redemption', 'adjustment', 'referral_bonus', 'birthday_bonus', 'campaign_bonus', 'expiry', 'reversal');
create type public.referral_status as enum ('pending', 'qualified', 'rewarded', 'rejected');

create table public.marketing_campaigns (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  description text check (char_length(description) <= 2000),
  message_body text check (char_length(message_body) <= 1000),
  photo_path text,
  discount_type public.discount_type,
  discount_value numeric(12,2) check (discount_value is null or discount_value > 0),
  starts_on date,
  ends_on date,
  segment public.client_segment not null default 'all',
  custom_client_ids uuid[],
  status public.campaign_status not null default 'draft',
  scheduled_at timestamptz,
  sent_at timestamptz,
  stats jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint campaign_dates check (ends_on is null or starts_on is null or ends_on >= starts_on),
  constraint campaign_discount check ((discount_type is null) = (discount_value is null)),
  constraint campaign_percent_range check (discount_type is distinct from 'percent' or discount_value <= 100)
);
create index idx_campaigns_business on public.marketing_campaigns (business_id, created_at desc) where deleted_at is null;
create trigger trg_campaigns_touch before update on public.marketing_campaigns
  for each row execute function app.touch_updated_at();

create table public.campaign_recipients (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.marketing_campaigns(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  channel public.notification_channel,
  status text not null default 'pending' check (status in ('pending', 'queued', 'sent', 'failed', 'skipped')),
  skipped_reason text check (skipped_reason in ('no_consent', 'no_channel', 'opted_out', 'deleted')),
  notification_log_id uuid references public.notification_logs(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (campaign_id, client_id)
);
create index idx_campaign_recipients_campaign on public.campaign_recipients (campaign_id, status);

create table public.loyalty_programs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  kind public.loyalty_program_kind not null,
  name text not null check (char_length(name) between 1 and 120),
  description text check (char_length(description) <= 1000),
  every_n_visits int check (every_n_visits is null or every_n_visits between 2 and 50),
  reward_kind public.loyalty_reward_kind,
  reward_value numeric(12,2) check (reward_value is null or reward_value > 0),
  points_per_currency_unit numeric(8,4) check (points_per_currency_unit is null or points_per_currency_unit > 0),
  points_value_minor int check (points_value_minor is null or points_value_minor > 0), -- value of 1 point in minor units
  referral_reward_points int check (referral_reward_points is null or referral_reward_points > 0),
  referral_friend_reward_points int check (referral_friend_reward_points is null or referral_friend_reward_points > 0),
  birthday_bonus_points int check (birthday_bonus_points is null or birthday_bonus_points > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint loyalty_nth_rules check (kind <> 'nth_visit_reward' or (every_n_visits is not null and reward_kind is not null and reward_value is not null)),
  constraint loyalty_points_rules check (kind <> 'points' or points_per_currency_unit is not null),
  constraint loyalty_bonus_rules check (kind <> 'visit_bonus' or (every_n_visits is not null and reward_value is not null))
);
create unique index uq_loyalty_active_kind on public.loyalty_programs (business_id, kind) where is_active;
create trigger trg_loyalty_programs_touch before update on public.loyalty_programs
  for each row execute function app.touch_updated_at();

-- Ledger: never updated, never deleted by app users. Balance = sum(points).
create table public.loyalty_transactions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  program_id uuid references public.loyalty_programs(id) on delete set null,
  kind public.loyalty_tx_kind not null,
  points int not null check (points <> 0),
  appointment_id uuid references public.appointments(id) on delete set null,
  referral_id uuid,
  note text check (char_length(note) <= 300),
  idempotency_key text unique,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index idx_loyalty_tx_client on public.loyalty_transactions (client_id, created_at desc);

create or replace function app.loyalty_ledger_immutable() returns trigger
language plpgsql as $$
begin
  raise exception 'loyalty_transactions are append-only; post a reversal instead' using errcode = 'P0001';
end $$;
create trigger trg_loyalty_tx_no_update before update on public.loyalty_transactions
  for each row execute function app.loyalty_ledger_immutable();

-- Prevent negative balances (redemptions cannot exceed the balance).
create or replace function app.loyalty_balance_guard() returns trigger
language plpgsql as $$
declare v_balance bigint;
begin
  if new.points < 0 then
    perform pg_advisory_xact_lock(hashtext('loyalty:' || new.client_id::text));
    select coalesce(sum(points), 0) into v_balance from public.loyalty_transactions where client_id = new.client_id;
    if v_balance + new.points < 0 then
      perform app.raise_error('NF_LOYALTY_INSUFFICIENT_BALANCE');
    end if;
  end if;
  return new;
end $$;
create trigger trg_loyalty_tx_balance before insert on public.loyalty_transactions
  for each row execute function app.loyalty_balance_guard();

create table public.referral_codes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  code text not null unique default app.random_code(7),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, client_id)
);

create table public.referrals (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  referral_code_id uuid not null references public.referral_codes(id) on delete cascade,
  referrer_client_id uuid not null references public.clients(id) on delete cascade,
  referred_client_id uuid not null references public.clients(id) on delete cascade,
  status public.referral_status not null default 'pending',
  qualified_at timestamptz,
  rewarded_at timestamptz,
  rejection_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint referral_not_self check (referrer_client_id <> referred_client_id),
  unique (business_id, referred_client_id) -- a client can be referred only once per business
);
create index idx_referrals_referrer on public.referrals (referrer_client_id);
create trigger trg_referrals_touch before update on public.referrals
  for each row execute function app.touch_updated_at();
