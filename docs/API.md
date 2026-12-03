# API

The app talks to Supabase directly: PostgREST for table reads/writes (RLS-guarded) and RPC for
anything transactional. Edge Functions are used only for external providers and webhooks.

## RPC (stage 1)
| Function | Caller | Purpose |
|---|---|---|
| `create_business(p_name, p_type, p_country, p_city, p_currency, p_timezone, p_locale, p_display_name, p_phone)` | authenticated | Creates tenant + settings + owner membership + default hours (Mon–Fri 9–18) + server-side trial. Max 3 per account. |
| `set_active_role(p_role)` | authenticated | Switch UI role; `master` requires an active membership. |
| `get_my_context()` | authenticated | Boot payload: profile, memberships (with entitlement), client links, admin flag. |
| `record_my_consent(p_type, p_granted, p_business_id?, p_document_version?)` | authenticated | Append a consent statement (account-level or business-scoped). |

## Errors
RPCs raise `P0001` with message = `NF_*` code (see `packages/shared/src/errors.ts`); the app shows `errors.<code>` from the locale files.
Constraint violations are mapped too (`23P01` exclusion → `NF_APPOINTMENT_CONFLICT`, `42501` → `NF_FORBIDDEN`).

## Planned (by stage)
Stage 2: `get_calendar`, `get_available_slots`, `create_appointment`, `update_appointment`, `change_appointment_status`, `complete_visit`, `get_client_card`, `search_clients`, `get_dashboard`.
Stage 3: `get_business_public_profile`, `link_client_to_business`, `book_appointment` (race-safe), `client_request_reschedule`, `client_cancel`, `join_waiting_list`.
Stage 4: Edge `dispatch-notifications`, `telegram-webhook`, `push-receipts`; RPC `respond_to_reminder`, `register_device`, `create_telegram_link`.
Stages 5–9: segments, campaigns, loyalty, finance, analytics/export, RevenueCat webhook, team management.
