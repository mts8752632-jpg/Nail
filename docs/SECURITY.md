# Security & GDPR

## Principles
* **Server is the authority.** Every row is protected by RLS (`tests/db/schema.test.ts` fails if any table lacks RLS or policies). Business rules live in SQL/RPC, the app only renders.
* **No secrets in the app.** Only `EXPO_PUBLIC_*` (Supabase URL + anon key, RevenueCat public SDK keys, Sentry DSN) ship in the bundle. Provider secrets live in Supabase Edge Function secrets.
* **Tokens** are stored in iOS Keychain / Android Keystore via `expo-secure-store` (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`), chunked (`lib/secureStorage.ts`).
* **Anon role** has no table access except `app_versions` and `translations`.
* `SECURITY DEFINER` functions pin `search_path` (asserted by tests) and check `auth.uid()` + membership themselves.

## Role matrix (tenant = business)
| Data | Owner | Admin | Master | Receptionist | Client (own) | Platform admin |
|---|---|---|---|---|---|---|
| Business settings | RW | RW | R | R | public profile via RPC | aggregates only |
| Team members | RW (admin role: owner only) | RW (no admin grant) | R | R | — | — |
| Services / schedule | RW | RW | R; own schedule RW | R | via booking RPC | — |
| Appointments | RW | RW | R all; RW own calendar | RW | R own; create via RPC | with grant |
| Clients, preferences, notes | RW | RW | RW | RW | own record R | with grant |
| Health notes | RW | RW | RW if served the client | — | — | never |
| Income | RW | RW | R own | — | — | — |
| Expenses, receipts | RW | RW | — | — | — | — |
| Campaigns, loyalty config | RW | RW | R | R | active promos / own balance | — |
| Audit log | R | R | — | — | — | R |

All tenant writes additionally require an active entitlement (trial or paid): expired businesses are read-only.

## GDPR
* **Lawful basis & consent:** `consent_records` is an append-only ledger (who, what, when, source, document version). Business-scoped consents never leak between businesses.
* **Special-category data:** health notes in a separate table, only with explicit `health_data` consent, never visible to receptionists or platform admins, erased on consent withdrawal.
* **Photos:** private bucket, per-business paths, clients see only photos shared with them; signed URLs only.
* **Rights:** export and account deletion via `gdpr_requests` (processed by Edge Function, stage 10); deletion grace period 30 days (`platform_settings`), then hard delete.
* **Admin access:** platform admins see aggregates; tenant personal data requires an approved, time-boxed (≤ 72 h) `admin_access_grants` row; all access audited.
* **Retention:** notification logs 13 months, audit 24 months (scheduled cleanup, stage 10).
* **No model training** on user data; no third-party ad SDKs; PostHog runs in EU with no PII properties.
* **Marketing (PL/EU):** marketing SMS/Telegram/push only with explicit per-channel marketing consent (Polish Electronic Communications Law 2024 / ePrivacy); transactional reminders separate from marketing.
* **Hosting:** Supabase EU region (recommended `eu-central-1`), backups: Supabase PITR (Pro plan) + daily logical dump (DEPLOYMENT.md).
