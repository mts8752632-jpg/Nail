-- NAILFLOW · 0006 · Finance: income ledger, expenses, recurring expenses, receipts (OCR).
-- Money = bigint minor units + ISO currency. Decision A15/A16 (docs/ARCHITECTURE.md).
-- financial_transactions = money IN (income/refunds); expenses = money OUT. No duplication.

create type public.payment_method as enum ('cash', 'card', 'transfer', 'online', 'other');
create type public.expense_category as enum ('materials', 'rent', 'taxes_zus', 'advertising', 'equipment', 'education', 'other');
create type public.expense_status as enum ('planned', 'paid');
create type public.recurrence_frequency as enum ('weekly', 'monthly', 'yearly');
create type public.ocr_status as enum ('pending', 'processing', 'done', 'failed', 'not_configured');
create type public.fin_tx_type as enum ('income', 'refund');

create table public.receipts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  storage_path text not null unique,
  ocr_status public.ocr_status not null default 'pending',
  ocr_provider text,
  ocr_text text,
  parsed jsonb not null default '{}'::jsonb, -- {amount_minor, currency, date, vendor, document_number, tax_id, vat:[{rate, amount_minor}]}
  error_message text,
  confirmed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_receipts_business on public.receipts (business_id, created_at desc);
create trigger trg_receipts_touch before update on public.receipts
  for each row execute function app.touch_updated_at();

create table public.recurring_expenses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  category public.expense_category not null,
  vendor text check (char_length(vendor) <= 120),
  payment_method public.payment_method,
  frequency public.recurrence_frequency not null,
  interval_count int not null default 1 check (interval_count between 1 and 12),
  start_date date not null,
  end_date date,
  next_occurrence date not null,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint recurring_dates check (end_date is null or end_date >= start_date)
);
create index idx_recurring_due on public.recurring_expenses (next_occurrence) where is_active;
create trigger trg_recurring_touch before update on public.recurring_expenses
  for each row execute function app.touch_updated_at();

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  expense_date date not null,
  category public.expense_category not null,
  vendor text check (char_length(vendor) <= 120),
  description text check (char_length(description) <= 1000),
  document_number text check (char_length(document_number) <= 60),
  tax_rate numeric(5,2) check (tax_rate is null or tax_rate between 0 and 100),
  tax_minor bigint check (tax_minor is null or tax_minor >= 0),
  payment_method public.payment_method,
  status public.expense_status not null default 'paid',
  paid_at date,
  receipt_id uuid references public.receipts(id) on delete set null,
  recurring_expense_id uuid references public.recurring_expenses(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint expenses_tax_le_amount check (tax_minor is null or tax_minor <= amount_minor)
);
create index idx_expenses_business_date on public.expenses (business_id, expense_date) where deleted_at is null;
create unique index uq_expenses_recurring_occurrence on public.expenses (recurring_expense_id, expense_date) where recurring_expense_id is not null;
create trigger trg_expenses_touch before update on public.expenses
  for each row execute function app.touch_updated_at();

alter table public.receipts add column expense_id uuid references public.expenses(id) on delete set null;

create table public.financial_transactions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  type public.fin_tx_type not null default 'income',
  amount_minor bigint not null check (amount_minor > 0),
  tip_minor bigint not null default 0 check (tip_minor >= 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  occurred_at timestamptz not null default now(),
  payment_method public.payment_method not null,
  appointment_id uuid references public.appointments(id) on delete set null,
  client_id uuid references public.clients(id) on delete set null,
  staff_member_id uuid references public.business_members(id) on delete set null,
  description text check (char_length(description) <= 500),
  -- Prepared for Stripe / Przelewy24 / deposits (decision A19)
  provider text check (provider in ('stripe', 'przelewy24')),
  provider_ref text,
  provider_status text check (provider_status in ('pending', 'succeeded', 'failed', 'refunded')),
  is_deposit boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_fin_tx_business_time on public.financial_transactions (business_id, occurred_at) where deleted_at is null;
create index idx_fin_tx_appointment on public.financial_transactions (appointment_id);
create unique index uq_fin_tx_provider_ref on public.financial_transactions (provider, provider_ref) where provider_ref is not null;
create trigger trg_fin_tx_touch before update on public.financial_transactions
  for each row execute function app.touch_updated_at();
