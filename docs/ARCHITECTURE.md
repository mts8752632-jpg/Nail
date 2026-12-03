# NAILFLOW — Architecture

> Status: living document. Source of requirements: *NAILFLOW — Master Product & Development Specification* (the "spec", sections §1–§31).

## 0. Technical audit of the spec

### 0.1 What the spec asks for (condensed)

One Expo/React Native code base with two role-based UIs (Master/PRO and Client), a Supabase
(PostgreSQL + Auth + Storage + Edge Functions) backend with RLS-enforced multi-tenancy, an
admin web panel, and integrations: RevenueCat, APNs/FCM push, Telegram Bot API, SMSAPI.pl,
EventKit, Google Cloud Vision OCR, PostHog, Sentry. 10 delivery stages, 28 end-to-end scenarios.

### 0.2 Contradictions, gaps and the decisions taken

| # | Issue in the spec | Decision (recommended architecture) |
|---|---|---|
| A1 | §19 lists a `users` table, but Supabase Auth already owns `auth.users`. Two user tables would diverge. | `auth.users` is the single identity. `public.profiles` (1:1) holds app data. No `public.users` table. Doc refs to `users` = `auth.users`. |
| A2 | §19 `clients` is ambiguous: CRM record created by a master (client may have no app) vs. a person with an account who may visit several masters (§3.3). | `clients` = **business-scoped CRM record** (tenant data). `client_business_links` connects an `auth.users` account to a `clients` row of a given business. One account → many businesses → one CRM record each. Masters never see a client's records at other businesses. |
| A3 | "Business logic must not live only on the client" (§29) + "server transaction against double booking" (§11.2) + several clients (mobile, admin, Telegram bot). | Authoritative domain logic lives in **PostgreSQL functions (RPC)**: availability, booking, conflicts, status transitions, metrics, loyalty, referral, finance. Edge Functions only for things Postgres cannot do (calling external APIs, webhooks, file generation). The mobile app is a thin, cached client. |
| A4 | §7.4 forbids accidental overlaps but allows intentional ones. | `appointments.allow_overlap` + **GiST exclusion constraint** on `(staff_member_id, tstzrange)` for non-cancelled rows where `allow_overlap = false`. Override possible only via master RPC with explicit flag; online booking can never set it. Booking RPC additionally takes an advisory lock per staff member and re-validates availability. |
| A5 | Health data (§8.2) is special-category data (GDPR art. 9), but is stored in "notes". | Separate table `client_health_notes` with its own RLS (owner/admin/master only — never receptionist, never platform admin), rows are writable only if an explicit `health_data` consent exists for the client, hard delete supported. |
| A6 | §10.1 says "Push via APNs/FCM"; with Expo the standard is Expo Push Service (which itself talks to APNs/FCM). | `PushProvider` adapter interface. Default implementation: **Expo Push Service** (no APNs certificate handling in our backend, receipts supported). A direct APNs/FCM adapter can be swapped in later without schema change. Confirmed by the owner. |
| A7 | §22 "translation management in admin" vs. §23 "all strings in a translation system" bundled in the app. | Bundled JSON locales (offline, type-checked keys) + optional **remote overrides** in `translations` table, fetched and merged at runtime. Admin edits overrides; no app release needed to fix a string. |
| A8 | §2.1 prices/trial must be editable without code changes, but App Store prices are set in App Store Connect, not by us. | `subscription_plans` table (admin-editable) holds plan → RevenueCat entitlement/offering mapping, staff limits, displayed marketing price and trial length used by our own server-side trial. Actual charged price = store price (Apple rule); the paywall shows the localized store price from RevenueCat, the DB price is fallback/admin reference. |
| A9 | Trial: store trial (introductory offer) vs. app trial. Apple requires the purchase flow for store trials. | **Server-side trial** starts at business creation (length from `platform_settings.trial_days`, default 14). After it, a paid plan via RevenueCat is required. This lets masters try without entering payment data and keeps the entitlement check fully server-side. |
| A10 | "Entitlement checked by server" (§2.3) — must actually block writes. | `subscriptions` is written only by the RevenueCat webhook / service role. `business_has_access(business_id)` (SQL) is used in the RPCs and the RLS insert/update policies for PRO features. Expired → read-only + online booking disabled; client data is never locked away from export (GDPR). |
| A11 | §10.2 "no duplicate reminders across channels" + retries (§17). | **Outbox** model: one `notification_logs` row per (appointment, reminder kind) with a unique key; a dispatcher picks the *first available* channel in priority order and records each attempt. Idempotency keys prevent double sends; falls back to the next channel only on a hard failure. |
| A12 | Scheduling (reminders, morning summary, recurring expenses, retention). | `pg_cron` (available on Supabase) triggers SQL that enqueues work; `pg_net` / Supabase Cron calls the `dispatch-notifications` Edge Function every minute. All "time of day" rules are computed in the business time zone. |
| A13 | §11.4 waiting list must not auto-book. | On cancellation, matching waiting-list entries receive an *offer* (notification with a deep link). Booking still goes through the normal booking RPC, first-come-first-served. |
| A14 | §12 client-side "reschedule" — rules are said to be "after agreement on reschedule rules" (undefined). | Client may (a) request reschedule (status `reschedule_requested`), and (b) if the business enables `allow_client_self_reschedule` and the cancellation window has not passed, pick a new slot herself via `client_reschedule_appointment` RPC (atomic: frees old slot, books new). Otherwise the master proposes a slot. |
| A15 | §15.4 recurring expenses must not auto-confirm payment. | `expenses.status` = `planned` / `paid`. Recurring generator creates `planned` rows; analytics count only `paid` as actual expenses, `planned` feed the forecast. |
| A16 | §15.1 revenue = completed **and paid** visits. Payment collection not defined. | Completing a visit opens a "Payment received" step (method, amount, tip). This creates a `financial_transactions` (type `income`) row. Unpaid completed visits are shown as receivables, not revenue. |
| A17 | §20 salons: who "owns" a client and the calendar. | Everything is tenant = `business`. Staff = `business_members` (owner/admin/master/receptionist). Appointments carry `staff_member_id`. Masters in a salon see their own appointments + shared client base (minus health notes of clients they never served) according to role matrix in SECURITY.md. |
| A18 | §22 admin must not see private data by default. | Platform admins are a separate claim (`platform_admins` table). They get aggregate/admin views only. Access to a tenant's personal data requires a time-boxed `admin_access_grants` row (reason, approver, expiry), every read via an audited RPC. |
| A19 | §2.3 client payments (Stripe/P24/deposits) "architectural preparation only". | `financial_transactions` has `provider`, `provider_ref`, `payment_status`; `appointments.deposit_*` columns; `PaymentProvider` adapter interface. No live payment flow in this phase. |
| A20 | Instagram must not be used for sending, yet CRM stores Instagram username. | Username is stored and can open Instagram app via deep link manually by the master; no automation. |
| A21 | iOS first, Android "next", but Expo builds both. | Code is written cross-platform; iOS is the target for QA/release. Android-specific parts (Google Sign-In instead of Apple, Play Billing via RevenueCat, FCM key) are prepared and documented. |
| A22 | Typed text uses female forms ("клиентка"). | UI texts are written in the natural gendered form the product uses; data model is gender-neutral. |

### 0.3 Things the spec does not define (filled with defaults; can be changed)

* Default reminder: 24 h before at the same clock time, sent no earlier than 09:00 and no later than 21:00 business-local time (quiet hours). Extra reminder off by default.
* "Time to book" (§9.1): client needs ≥ 2 completed visits; trigger when `days_since_last ≥ avg_interval × 1.1` and no future appointment.
* Lapsed threshold 60 days (configurable), new = first visit ≤ 30 days ago, regular = ≥ 3 completed visits in 180 days.
* Slot granularity 15 min (configurable 5/10/15/30), buffer between appointments 0 min (configurable).
* Data retention: deleted accounts hard-deleted after 30 days; notification logs kept 13 months; audit logs 24 months; receipts per accounting needs (5 years in PL — user responsibility, we keep until deleted by user).

### 0.4 Owner decisions (all confirmed 2026-12-03; Academy decisions in ACADEMY.md)

1. **Push transport** — ✅ confirmed by the owner (2026-12-03): Expo Push Service.
2. **Server-side trial length** — ✅ confirmed by the owner (2026-12-03): 14 days, server-side, no card.
3. **Admin panel stack** — ✅ confirmed by the owner (2026-12-03): Next.js web app in this monorepo, Vercel (EU).
4. **Hosting region** — ✅ confirmed by the owner (2026-12-03): Supabase project in `eu-central-1` (Frankfurt).
5. **Free testing mode first** — ✅ requested by the owner (2026-12-03): the first version runs without any payments.
   `platform_settings.billing_mode = 'free'` (migration 1300, default): every business has full access with all features,
   no paywall; Academy lessons are free for professionals (`academy_claim_free`), videos are stored in the private
   Supabase Storage bucket `academy-videos`; purchase intents and payouts are refused by triggers (`NF_BILLING_DISABLED`),
   so no money row can appear. All paid flows (RevenueCat subscriptions, store purchases, commission ledger, Stripe Connect
   payouts, Cloudflare Stream) stay implemented and tested in `live` mode. Going live = `select app.enable_live_billing();`
   (service role only): sets `live` and gives every business without a paid plan a fresh trial from that day.
   Lessons claimed for free stay in their owners' libraries.

## 1. System overview

```
┌──────────────────────────┐        ┌──────────────────────────────────────────┐
│ apps/mobile (Expo, iOS)  │  HTTPS │ Supabase (EU)                            │
│  Master UI | Client UI   ├───────►│  Auth (email/pwd, Apple)                 │
│  TanStack Query cache    │        │  PostgREST → tables (RLS) + RPC (SQL)    │
│  Zustand (UI state)      │        │  Storage (private buckets, signed URLs)  │
│  SecureStore (tokens)    │        │  Edge Functions (Deno):                  │
└──────────────────────────┘        │   dispatch-notifications, telegram-webhook│
┌──────────────────────────┐        │   revenuecat-webhook, ocr-receipt,       │
│ apps/admin (Next.js)     ├───────►│   export-report, gdpr-export, ...        │
└──────────────────────────┘        │  pg_cron → enqueue jobs                  │
                                    └───────┬──────────────────────────────────┘
                                            │ adapters
            Expo Push / APNs / FCM · Telegram Bot API · SMSAPI.pl · Google Vision · RevenueCat
```

## 2. Repository layout (pnpm monorepo)

```
apps/
  mobile/                 Expo app (spec §29 folder layout lives here)
    app/                  expo-router routes: (auth) (master) (client) …
    components/ui/        design system primitives
    features/<module>/    api.ts (queries/mutations), components/, hooks/, schemas.ts
    hooks/ services/ store/ lib/ types/ constants/ locales/ assets/
  admin/                  Next.js admin panel (stage 10)
packages/
  shared/                 framework-free TS: zod schemas, domain types, money/date
                          formatting, template rendering, i18n resources
supabase/
  config.toml
  migrations/             ordered SQL migrations (schema, RLS, RPC, cron)
  seed.sql                local/dev seed only
  functions/              Edge Functions + _shared/ (adapters, http helpers)
tests/
  db/                     SQL/RLS/RPC tests against real Postgres (vitest + pg)
  e2e/                    Maestro flows for the iOS app
docs/                     README set required by §29
scripts/                  local DB bootstrap, CI helpers
```

### Module structure (mobile)

```
features/appointments/
  api.ts          # query keys, useQuery/useMutation hooks calling Supabase/RPC
  schemas.ts      # zod form schemas (shared rules imported from @nailflow/shared)
  components/     # AppointmentCard, StatusBadge … (feature-specific)
  screens/        # screen components; route files in app/ only compose them
```

Route files stay tiny; screens are composed of feature components; no component > ~300 lines.

## 3. Key cross-cutting mechanisms

* **Auth & roles:** Supabase Auth. `profiles.active_role` (`master`|`client`) selects the UI; an account can hold both (`business_members` rows ⇒ master capabilities, `client_business_links` ⇒ client capabilities).
* **Tenancy:** every tenant table has `business_id`; RLS helper functions `is_business_member(bid, roles[])`, `client_link_of(bid)` are `SECURITY DEFINER STABLE` and indexed.
* **Time:** all instants are `timestamptz` (UTC). Business has `timezone` (IANA). Working hours are stored as local `time` + weekday and converted with `AT TIME ZONE`, so DST transitions are handled by Postgres tzdata.
* **Money:** integer minor units (`amount_minor bigint`) + `currency char(3)`. No floats.
* **Idempotency:** mutating RPCs accept `client_request_id uuid`; repeats return the original result (protects against retries on bad networks).
* **Audit:** trigger-based `audit_logs` for critical tables (appointments status, financial, consent, members, subscriptions) + explicit audit in admin RPCs.
* **Soft delete:** `deleted_at` on clients, services, appointments, expenses, campaigns; RLS hides soft-deleted rows; GDPR erasure uses hard delete.
* **Offline:** TanStack Query persisted cache (read-only offline); queued mutations only for idempotent, conflict-free operations (notes, preferences). Booking/scheduling always requires connectivity (spec §24).
* **Errors:** RPCs raise `SQLSTATE 'P0001'` with stable `NF_*` codes; the app maps codes → localized messages.

## 4. Screen map

See [SCREENS.md](SCREENS.md).

## 5. Delivery plan & parallelism

See [ROADMAP.md](ROADMAP.md).
