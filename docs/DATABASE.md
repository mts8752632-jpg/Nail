# Database

PostgreSQL (Supabase). Migrations: `supabase/migrations/*.sql`, applied in filename order.

## Conventions
* UUID primary keys (`gen_random_uuid()`), `created_at`/`updated_at` (trigger `app.touch_updated_at`).
* Money: `bigint` minor units + `char(3)` currency. Instants: `timestamptz` (UTC). Business-local wall time (`time`) only for weekly working hours, converted with `AT TIME ZONE` (DST-safe).
* Soft delete (`deleted_at`) for clients, services, appointments, expenses, campaigns, income; hard delete for health notes and GDPR erasure.
* Helper functions live in schema `app` (not exposed via the API). Client-callable RPCs live in `public`.
* Errors: `app.raise_error('NF_*')` → SQLSTATE P0001, code in `message` (mapped in `@nailflow/shared/errors`).

## Migrations
| File | Content |
|---|---|
| 0100 foundation | extensions, enums, platform settings, plans, app versions, translations, profiles (+ auth trigger), businesses, members, settings, membership helpers |
| 0200 clients_crm | clients, client_business_links, preferences, notes, health notes, consent ledger |
| 0300 scheduling | services, service_staff, working_hours, availability (date exceptions), blocked_time, appointments (+ exclusion constraint), appointment_services, status history, waiting list, visits, photos |
| 0400 messaging | message templates (seeded ru/pl/en/uk), notification prefs, notification_logs (outbox), in-app notifications, telegram connections, user devices |
| 0500 marketing_loyalty | campaigns, recipients, loyalty programs, loyalty ledger (append-only, no negative balance), referral codes, referrals |
| 0600 finance | receipts (OCR), recurring expenses, expenses (planned/paid), financial_transactions (income/refunds, payment-provider ready) |
| 0700 subscriptions_audit_gdpr | subscriptions, subscription events, entitlement functions, audit log + triggers, GDPR requests, admin access grants, support tickets, integration errors |
| 0800 rls | RLS enabled + policies on every table, write helpers, protection triggers |
| 0900 storage | buckets `public-media`, `visit-photos`, `receipts`, `exports` + object policies |
| 1000 rpc_identity | `create_business`, `set_active_role`, `get_my_context`, `record_my_consent` |
| 1100 academy | NAILFLOW ACADEMY (§32, see ACADEMY.md): 18 spec tables + `academy_price_tiers`, `academy_purchase_intents`; 16 categories seeded in 4 languages; guards (status machine, counters, reviews), rating aggregates; purchase / refund / payout ledgers; Creator Studio, moderation, purchase, progress and payout RPCs; RLS on every table, `buyer_id` hidden from creators by column privileges |
| 1200 master_core | Stage 2: availability engine (`app.staff_work_intervals`, `app.staff_busy`, `app.compute_slots`), working hours / date exceptions, appointment write RPCs (idempotent create, update, status, complete visit, weekly series), calendar / appointment / CRM / dashboard read models, client metrics and segments (business time zone). No blanket grants: execute is granted per public RPC signature. |
| 1300 billing_mode | Free testing mode: `billing_mode` / `academy_video_provider` settings, `get_app_config()`, entitlement functions grant full access while free, triggers refuse purchase intents and payouts, `academy_claim_free`, Supabase-Storage lesson videos (`academy-videos` bucket + policies, `academy_register_storage_video`), service-only `app.enable_live_billing()`. |
| 1400 shop_catalog | NAILFLOW SHOP phase 1: suppliers (+ private legal data, members with roles, documents, shipping options), categories tree (seed 14, names in 4 languages, required documents), products (attributes jsonb, full-text + trigram search, moderation status machine, re-review on content edit), variants (stock/reserved, price history), images, product documents, favorites, back-in-stock alerts, moderation log, commission rules; RLS by supplier membership, buyers read via definer RPCs; storage `shop-media` / `shop-documents`; audit; `shop` notification category. |

## Spec §19 entity mapping
`users` → `auth.users` (decision A1). All other 36 entities exist under their spec names; additional tables:
`platform_settings`, `platform_admins`, `subscription_plans`, `app_versions`, `translations`, `service_staff`,
`client_health_notes`, `in_app_notifications`, `referrals`, `gdpr_requests`, `admin_access_grants`, `support_tickets`, `integration_errors`.
The test `tests/db/schema.test.ts` asserts that every spec entity exists.

## Key integrity rules (enforced in the DB, not the app)
* **No double booking:** `appointments_no_double_booking` GiST exclusion on `(staff_member_id, [starts_at, ends_at))` for blocking statuses unless `allow_overlap`.
* **Status machine:** `app.appointment_transition_allowed`; every change logged to `appointment_status_history`.
* **Tenant consistency:** trigger refuses appointments whose client/staff belong to another business.
* **Consent ledger:** append-only; withdrawing `health_data` erases health notes.
* **Loyalty ledger:** append-only; redemptions cannot exceed balance (advisory-locked check).
* **Entitlement:** `app.business_has_access()` gates every tenant write through RLS.

## Indexes
Every FK used in a filter is indexed; calendar queries use `(business_id, starts_at)` and `(staff_member_id, starts_at)`;
client search uses trigram GIN on name and phone; due-work queues use partial indexes (`notification_logs` scheduled, `recurring_expenses` active, `gdpr_requests` pending).
