-- NAILFLOW · 0004 · Messaging: templates, notification preferences, delivery outbox/log,
-- in-app notification center, Telegram connections, user devices (push tokens).

create type public.message_kind as enum (
  'reminder_day_before', 'reminder_extra', 'booking_created', 'booking_confirmed_by_master',
  'appointment_rescheduled', 'appointment_cancelled', 'reschedule_offer',
  'waitlist_offer', 'win_back', 'birthday', 'campaign', 'review_request'
);
create type public.notification_channel as enum ('push', 'telegram', 'sms', 'in_app', 'email');
create type public.delivery_status as enum ('scheduled', 'sending', 'sent', 'delivered', 'read', 'failed', 'undeliverable', 'cancelled');
create type public.notification_category as enum (
  'new_booking', 'confirmation', 'reschedule', 'cancellation', 'reminder', 'new_client',
  'delivery', 'marketing', 'finance', 'subscription', 'summary', 'system'
);

------------------------------------------------------------------------------
-- Message templates. business_id NULL = system default (seeded below for 4 locales).
-- Variables: {name} {date} {time} {service} {master_name} {business_name} {link}
-- (Russian aliases {имя} {дата} {время} {услуга} {имя_мастера} are accepted by the renderer.)
------------------------------------------------------------------------------
create table public.message_templates (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.businesses(id) on delete cascade,
  kind public.message_kind not null,
  locale public.app_locale not null,
  title text check (char_length(title) <= 120),
  body text not null check (char_length(body) between 1 and 1000),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index uq_message_templates on public.message_templates
  (coalesce(business_id, '00000000-0000-0000-0000-000000000000'::uuid), kind, locale);
create trigger trg_message_templates_touch before update on public.message_templates
  for each row execute function app.touch_updated_at();

insert into public.message_templates (business_id, kind, locale, title, body) values
  (null, 'reminder_day_before', 'ru', 'Напоминание о записи', 'Привет, {name}! Напоминаю, что завтра, {date}, в {time} у тебя запись на {service} ❤️ Буду ждать!'),
  (null, 'reminder_day_before', 'pl', 'Przypomnienie o wizycie', 'Cześć, {name}! Przypominam, że jutro, {date}, o {time} masz wizytę: {service} ❤️ Do zobaczenia!'),
  (null, 'reminder_day_before', 'en', 'Appointment reminder', 'Hi {name}! Just a reminder: tomorrow, {date}, at {time} you have an appointment for {service} ❤️ See you!'),
  (null, 'reminder_day_before', 'uk', 'Нагадування про запис', 'Привіт, {name}! Нагадую, що завтра, {date}, о {time} у тебе запис на {service} ❤️ Чекаю на тебе!'),
  (null, 'reminder_extra', 'ru', 'Скоро визит', '{name}, ждём тебя сегодня в {time} — {service}. До встречи!'),
  (null, 'reminder_extra', 'pl', 'Wizyta wkrótce', '{name}, czekam na Ciebie dziś o {time} — {service}. Do zobaczenia!'),
  (null, 'reminder_extra', 'en', 'See you soon', '{name}, see you today at {time} — {service}!'),
  (null, 'reminder_extra', 'uk', 'Скоро візит', '{name}, чекаю на тебе сьогодні о {time} — {service}. До зустрічі!'),
  (null, 'win_back', 'ru', 'Давно не виделись', 'Привет, {name}! Давно не виделись ❤️ Буду рада снова тебя видеть. У меня появились свободные окошки на этой неделе. Хочешь подобрать удобное время?'),
  (null, 'win_back', 'pl', 'Dawno się nie widziałyśmy', 'Cześć, {name}! Dawno się nie widziałyśmy ❤️ Chętnie znów Cię zobaczę. W tym tygodniu mam wolne terminy. Chcesz wybrać dogodną godzinę?'),
  (null, 'win_back', 'en', 'Long time no see', 'Hi {name}! Long time no see ❤️ I''d love to see you again. I have some free slots this week. Want to pick a time that suits you?'),
  (null, 'win_back', 'uk', 'Давно не бачились', 'Привіт, {name}! Давно не бачились ❤️ Буду рада знову тебе бачити. У мене з''явились вільні віконця цього тижня. Хочеш підібрати зручний час?'),
  (null, 'birthday', 'ru', 'С днём рождения!', '{name}, с днём рождения! 🎉 Желаю красоты и вдохновения. Дарю тебе приятный бонус на следующий визит ❤️'),
  (null, 'birthday', 'pl', 'Wszystkiego najlepszego!', '{name}, wszystkiego najlepszego z okazji urodzin! 🎉 Mam dla Ciebie mały prezent na kolejną wizytę ❤️'),
  (null, 'birthday', 'en', 'Happy birthday!', 'Happy birthday, {name}! 🎉 Wishing you beauty and inspiration. A little gift is waiting for you at your next visit ❤️'),
  (null, 'birthday', 'uk', 'З днем народження!', '{name}, з днем народження! 🎉 Бажаю краси та натхнення. Дарую тобі приємний бонус на наступний візит ❤️'),
  (null, 'waitlist_offer', 'ru', 'Освободилось время', '{name}, освободилось окошко {date} в {time} ({service}). Хочешь записаться? {link}'),
  (null, 'waitlist_offer', 'pl', 'Zwolnił się termin', '{name}, zwolnił się termin {date} o {time} ({service}). Chcesz się zapisać? {link}'),
  (null, 'waitlist_offer', 'en', 'A slot opened up', '{name}, a slot opened up on {date} at {time} ({service}). Want to book it? {link}'),
  (null, 'waitlist_offer', 'uk', 'Звільнився час', '{name}, звільнилось віконце {date} о {time} ({service}). Бажаєш записатися? {link}'),
  (null, 'appointment_cancelled', 'ru', 'Запись отменена', '{name}, твоя запись {date} в {time} отменена.'),
  (null, 'appointment_cancelled', 'pl', 'Wizyta odwołana', '{name}, Twoja wizyta {date} o {time} została odwołana.'),
  (null, 'appointment_cancelled', 'en', 'Appointment cancelled', '{name}, your appointment on {date} at {time} has been cancelled.'),
  (null, 'appointment_cancelled', 'uk', 'Запис скасовано', '{name}, твій запис {date} о {time} скасовано.'),
  (null, 'appointment_rescheduled', 'ru', 'Запись перенесена', '{name}, твоя запись перенесена на {date} в {time} ({service}).'),
  (null, 'appointment_rescheduled', 'pl', 'Wizyta przeniesiona', '{name}, Twoja wizyta została przeniesiona na {date}, godz. {time} ({service}).'),
  (null, 'appointment_rescheduled', 'en', 'Appointment moved', '{name}, your appointment was moved to {date} at {time} ({service}).'),
  (null, 'appointment_rescheduled', 'uk', 'Запис перенесено', '{name}, твій запис перенесено на {date} о {time} ({service}).'),
  (null, 'booking_created', 'ru', 'Запись создана', '{name}, ты записана на {service}: {date} в {time}. До встречи!'),
  (null, 'booking_created', 'pl', 'Wizyta zarezerwowana', '{name}, masz wizytę: {service}, {date} o {time}. Do zobaczenia!'),
  (null, 'booking_created', 'en', 'Booked', '{name}, you are booked for {service} on {date} at {time}. See you!'),
  (null, 'booking_created', 'uk', 'Запис створено', '{name}, ти записана на {service}: {date} о {time}. До зустрічі!');

------------------------------------------------------------------------------
-- Per-user notification preferences for the notification center (spec §17)
------------------------------------------------------------------------------
create table public.notification_preferences (
  user_id uuid not null references auth.users(id) on delete cascade,
  category public.notification_category not null,
  push_enabled boolean not null default true,
  in_app_enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (user_id, category)
);

------------------------------------------------------------------------------
-- Outbox + delivery log (decision A11). One logical message = one row; attempts update it.
------------------------------------------------------------------------------
create table public.notification_logs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.businesses(id) on delete cascade,
  appointment_id uuid references public.appointments(id) on delete set null,
  client_id uuid references public.clients(id) on delete set null,
  recipient_user_id uuid references auth.users(id) on delete set null,
  recipient_address text, -- phone / chat id / token (masked in UI)
  kind public.message_kind,
  category public.notification_category not null default 'reminder',
  channel public.notification_channel,
  status public.delivery_status not null default 'scheduled',
  scheduled_for timestamptz not null default now(),
  sent_at timestamptz,
  delivered_at timestamptz,
  read_at timestamptz,
  title text,
  body text,
  payload jsonb not null default '{}'::jsonb,
  attempt_count int not null default 0,
  next_attempt_at timestamptz,
  error_code text,
  error_message text,
  provider_message_id text,
  channels_tried public.notification_channel[] not null default '{}',
  idempotency_key text not null unique,
  campaign_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_notification_logs_due on public.notification_logs (scheduled_for)
  where status in ('scheduled', 'sending');
create index idx_notification_logs_business on public.notification_logs (business_id, created_at desc);
create index idx_notification_logs_appt on public.notification_logs (appointment_id);
create index idx_notification_logs_provider on public.notification_logs (channel, provider_message_id) where provider_message_id is not null;
create trigger trg_notification_logs_touch before update on public.notification_logs
  for each row execute function app.touch_updated_at();

create table public.in_app_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete cascade,
  category public.notification_category not null,
  title text not null,
  body text,
  data jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index idx_in_app_notifications_user on public.in_app_notifications (user_id, created_at desc);
create index idx_in_app_notifications_unread on public.in_app_notifications (user_id) where read_at is null;

------------------------------------------------------------------------------
-- Telegram: a chat is linked only after the user started the bot with a one-time token.
------------------------------------------------------------------------------
create table public.telegram_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  client_id uuid references public.clients(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete cascade,
  link_token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  link_token_expires_at timestamptz not null default now() + interval '7 days',
  chat_id bigint,
  telegram_username text,
  status text not null default 'pending' check (status in ('pending', 'active', 'blocked', 'revoked')),
  linked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint telegram_subject check (user_id is not null or client_id is not null)
);
create index idx_telegram_user on public.telegram_connections (user_id) where status = 'active';
create index idx_telegram_client on public.telegram_connections (client_id) where status = 'active';
create index idx_telegram_chat on public.telegram_connections (chat_id) where chat_id is not null;
create trigger trg_telegram_touch before update on public.telegram_connections
  for each row execute function app.touch_updated_at();

------------------------------------------------------------------------------
-- Devices / push tokens
------------------------------------------------------------------------------
create table public.user_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  platform text not null check (platform in ('ios', 'android', 'web')),
  provider text not null default 'expo' check (provider in ('expo', 'apns', 'fcm')),
  push_token text not null unique,
  app_version text,
  device_model text,
  locale public.app_locale,
  is_active boolean not null default true,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_user_devices_user on public.user_devices (user_id) where is_active;
create trigger trg_user_devices_touch before update on public.user_devices
  for each row execute function app.touch_updated_at();
