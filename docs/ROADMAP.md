# NAILFLOW — Implementation roadmap

All features are in scope; stages define order and test gates (spec §28). A stage is "done" only
when its test gate is green in CI.

| Stage | Scope | Test gate |
|---|---|---|
| 0 | Audit, architecture, screen map, DB design | Docs reviewed |
| 1 Foundation | Monorepo, design system, i18n (ru/pl/en/uk), auth, roles, full DB schema, RLS, audit, local DB harness, CI | Migrations apply on clean DB; RLS isolation tests; typecheck; unit tests for UI kit & shared |
| 2 Master core | Services, working hours, blocked time, availability engine, appointments (create/edit/status/conflicts/repeat), CRM (list, segments, card, preferences, notes, health notes), visits & photos, dashboard, EventKit | RPC tests (conflicts, DST, statuses), screen tests |
| 3 Client app | Invite link/QR, linking, master profile, online booking (race-safe), my visits, bonuses view, waiting list | Concurrency test: parallel bookings of one slot → exactly one succeeds |
| 4 Automation | Device tokens, push, Telegram bot linking + webhook, SMSAPI adapter, reminder scheduler, confirm/reschedule actions, delivery log, morning summary | Dispatcher unit tests with fake providers; channel-selection tests; idempotency |
| 5 Marketing | Segments engine, retention ("time to book", lapsed, birthdays), win-back templates, campaigns + recipients honoring consent, loyalty rules & ledger, referral codes | Consent filtering tests, loyalty/referral abuse tests |
| 6 Finance | Income from paid visits, manual income, expenses, receipt upload + OCR, recurring expenses (planned), budget | Money arithmetic tests; OCR parser tests on fixtures |
| 7 Analytics | KPI RPCs with period comparison, charts, top clients, export CSV/XLSX/PDF | KPI correctness on seeded dataset |
| 8 Monetization | Plans config, server trial, RevenueCat SDK + webhook, entitlement enforcement, paywall, restore | Webhook state-machine tests; RLS write-block when expired |
| 9 Salons | Team invites, roles matrix, shared/personal calendars, assignment, per-staff stats, Studio seat limits | Role matrix tests |
| 1b Academy backend | §32 schema, RLS, ledgers, purchase/refund/payout/moderation functions | 23 DB scenarios (visibility, server-only grant, idempotency, refunds, hold period, payouts, reviews, reports, blocking, versions) |
| 11 Academy apps | Edge `academy-verify`, `academy-store-notifications`, `academy-playback` (Cloudflare signed tokens), `academy-upload` (tus), Stream & Stripe Connect webhooks, daily release cron; UI: Discover, categories, search, lesson page, purchase/restore (StoreKit 2 / Play Billing via `react-native-iap`), My Library, player (`expo-video`, resume, screen-capture detection), Creator Studio (upload, draft, submit, sales, balance, payouts), reports; admin moderation queue | Verifier tests on signed fixtures; webhook idempotency; screen tests; E2E purchase in sandbox |
| 10 Release | Admin panel, GDPR export/delete, retention jobs, perf, Sentry/PostHog, EAS build, store metadata | E2E (Maestro) of 28 scenarios on iOS simulator |

While `billing_mode = 'free'`, stages 8 (paywall, RevenueCat) and 11 (store purchases, Cloudflare, Stripe payouts)
are built and tested against `live` mode but stay invisible to users; Academy UI ships first with free lessons and Storage video.

## Parallelizable work

* After Stage 1: **2 (master core)** and **6 (finance)** and **8 (monetization backend)** touch disjoint tables/RPCs.
* Integration adapters of Stage 4 (Telegram, SMSAPI, Expo push) can be built in parallel with Stage 3 UI.
* Admin panel (Next.js) can start any time after Stage 1 (reads admin RPCs only).
* Analytics SQL (Stage 7) can be written alongside Stage 6 once the finance tables exist (they are created in Stage 1).

## Status

| Stage | Status |
|---|---|
| 0 | ✅ done |
| 1 | ✅ done |
| 1b Academy backend | ✅ done |
| 2 Master core | ✅ done |
| Free testing mode (billing off, money flows prepared) | ✅ done |
| SHOP phase 1: suppliers, catalog, moderation, search (docs/SHOP.md) | ✅ done |
| SHOP phase 2–5: cart/orders, payments, shipping, reviews | planned (orders only in live mode) |
| 3 Client app | ⏳ next |
| 11 Academy apps | planned (after 8, shares the store/IAP plumbing) |
