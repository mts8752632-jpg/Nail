# Integrations & what the owner must provide

Every provider sits behind an adapter interface in `supabase/functions/_shared/adapters` (stage 4+).
If a key is missing the adapter returns `NF_INTEGRATION_NOT_CONFIGURED` and the delivery log shows
"not delivered — integration not configured". **Nothing ever pretends a message was sent.**

## Free testing mode (now)

While `billing_mode = 'free'` (default, see ARCHITECTURE.md §0.4 #5) **only items 1 and 3 are needed**:
a Supabase project (free tier is enough for testing) and a free Expo account to run the app in Expo Go /
a development build. Telegram (#5) is free if you want reminders there. Everything marked *(live billing)*
below is needed only when payments are switched on: RevenueCat (#4), store products (#14), store server
APIs (#15), Cloudflare Stream (#16), Stripe Connect (#17). Paid items with running costs — SMSAPI (#6),
Google Vision (#7) — stay "not configured" and the app says so honestly.
Note: on the Supabase free tier one uploaded file is limited to 50 MB, so test Academy videos must be short.

## Keys / accounts required from you

| # | Item | Where it goes | Needed for |
|---|---|---|---|
| 1 | **Supabase project** (EU region, Pro plan for PITR backups) → project URL, anon key, service-role key, DB password | `EXPO_PUBLIC_SUPABASE_URL/ANON_KEY` (app); service key only in Edge secrets | everything |
| 2 | **Apple Developer Program** account (Team ID), App ID `app.nailflow.ios`, Sign in with Apple key (Key ID + .p8), APNs key (.p8) | Supabase Auth (Apple provider), EAS credentials | iOS build, Apple sign-in, push |
| 3 | **Expo account** (EAS) + project ID | `eas.json`, `app.json` | builds, push tokens |
| 4 | **RevenueCat** project: iOS/Android public SDK keys, webhook auth header secret; App Store Connect subscription products `nailflow_solo_monthly`, `nailflow_pro_monthly`, `nailflow_studio_monthly` | app env (public keys), Edge secret `REVENUECAT_WEBHOOK_SECRET` | subscriptions (stage 8) *(live billing)* |
| 5 | **Telegram bot** via @BotFather → bot token, bot username | Edge secrets `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` | Telegram reminders (stage 4) |
| 6 | **SMSAPI.pl** account → OAuth token, registered sender name (approved by SMSAPI) | Edge secret `SMSAPI_TOKEN`, `SMSAPI_SENDER` | SMS reminders (stage 4) |
| 7 | **Google Cloud** project with Vision API → service-account JSON (EU) | Edge secret `GOOGLE_VISION_CREDENTIALS` | receipt OCR (stage 6) |
| 8 | **Sentry** project DSN (EU) | `EXPO_PUBLIC_SENTRY_DSN`, Edge `SENTRY_DSN` | error monitoring |
| 9 | **PostHog** EU project key | `EXPO_PUBLIC_POSTHOG_KEY` | product analytics |
| 10 | **Domain `nailflow.app`** (or yours) for invite links, `apple-app-site-association`, legal pages, email sender (SMTP, e.g. Resend/Postmark) | Supabase Auth SMTP, hosting | invites, emails, Terms/Privacy |
| 11 | **Legal texts**: Terms of Use, Privacy Policy (PL/EN/RU/UK), DPA for masters (they are data controllers of their clients' data) | website | App Store review, GDPR |
| 12 | Later: **Stripe / Przelewy24** accounts | Edge secrets | client payments & deposits (separate stage) |
| 13 | Google Play Console account + FCM (Firebase) project | EAS / Expo | Android release |
| 14 | **Academy IAP products**: App Store Connect + Play products `academy_tier_299 … academy_tier_4999` (8 price points, table `academy_price_tiers`); Apple Small Business Program enrolment (15 % fee) | store consoles | Academy purchases *(live billing)* |
| 15 | **App Store Server API** key (Issuer ID, Key ID, .p8) + App Store Server Notifications v2 URL → Edge `academy-store-notifications`; **Google Play** service account with Android Publisher API + Real-time developer notifications (Pub/Sub) | Edge secrets `APPSTORE_ISSUER_ID`, `APPSTORE_KEY_ID`, `APPSTORE_PRIVATE_KEY`, `PLAY_SERVICE_ACCOUNT` | server verification of Academy purchases & refunds *(live billing)* |
| 16 | **Cloudflare Stream** account → account ID, API token (Stream:Edit), signing key (for signed playback tokens), webhook secret | Edge secrets `CF_ACCOUNT_ID`, `CF_STREAM_TOKEN`, `CF_STREAM_SIGNING_KEY_ID/JWK`, `CF_STREAM_WEBHOOK_SECRET` | Academy video upload & protected playback *(live billing)* |
| 17 | **Stripe Connect** (Express) platform account, EU → secret key, Connect webhook secret | Edge secrets `STRIPE_SECRET_KEY`, `STRIPE_CONNECT_WEBHOOK_SECRET` | Academy creator onboarding (KYC) & payouts *(live billing)* |
| 18 | **Creator terms** (author agreement, rights warranty, 80/20 split, payout rules) + DAC7 notice in 4 languages | website | Academy Creator Studio |

## Providers
| Provider | Use | Notes |
|---|---|---|
| Supabase Auth | email/password, Apple | email confirmation on; PKCE deep link `nailflow://auth/callback` |
| Expo Push → APNs/FCM | push (decision A6) | receipts polled to set `delivered` |
| Telegram Bot API | reminders + inline buttons «Приду» / «Нужно перенести» | only after the client started the bot with a one-time link token |
| SMSAPI.pl | SMS fallback | only with SMS consent; GSM-7/UCS-2 segment estimate in `@nailflow/shared` |
| EventKit (`expo-calendar`) | one-way export of appointments to the iPhone calendar | external edits never change NAILFLOW data |
| Google Cloud Vision | OCR | result always goes to a review form before saving |
| RevenueCat | subscriptions | webhook is the source of truth for `subscriptions` |
| Instagram | **not used for sending** | username stored; manual deep link only |
