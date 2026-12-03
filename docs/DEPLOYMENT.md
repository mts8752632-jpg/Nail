# Deployment

## Backend (Supabase)
```bash
npx supabase login
npx supabase link --project-ref <ref>          # EU region project
npx supabase db push                            # applies supabase/migrations
npx supabase secrets set TELEGRAM_BOT_TOKEN=... SMSAPI_TOKEN=... # see INTEGRATIONS.md
npx supabase functions deploy                   # stage 4+
```
Production checklist: enable PITR backups, set Auth SMTP + redirect URLs (`nailflow://auth/callback`),
enable `pg_cron` + `pg_net` extensions (scheduler, stage 4), restrict service-role key to Edge Functions.
Backups: PITR + nightly `pg_dump` to EU object storage (retention 30 days).

## Mobile (EAS)
```bash
cd apps/mobile
npx eas-cli@latest init
npx eas-cli@latest build --platform ios --profile production
npx eas-cli@latest submit --platform ios
```
Environment variables for builds are set as EAS environment variables (`EXPO_PUBLIC_*` only).

## App Store notes
* Digital subscriptions only via In-App Purchase (RevenueCat/StoreKit); no external payment links for PRO.
* Sign in with Apple offered next to email sign-in (guideline 4.8) — required once any third-party login is added.
* In-app account deletion (guideline 5.1.1(v)) — Account settings → Delete account (stage 10).
* Privacy nutrition labels: contact info, user content (photos), identifiers (push token), usage data (PostHog, no tracking).
