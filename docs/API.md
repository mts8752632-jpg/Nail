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

## RPC — Academy (stage 1b, see ACADEMY.md)
| Function | Caller | Purpose |
|---|---|---|
| `academy_become_creator(p_display_name, p_bio, p_terms_version)` | professional | Create/update creator profile, accept creator terms. |
| `academy_submit_for_review(p_course_id, p_change_summary?)` | creator | Snapshot the draft into a new version and send it to moderation (requires ready video, cover, category, tier, rights). |
| `academy_archive_course(p_course_id)` | creator | Remove from catalog; buyers keep access. |
| `academy_moderate_course(p_course_id, p_action, p_reason?)` | platform admin | `approved` / `rejected` / `changes_requested` / `unpublished` / `removed` (removed revokes access). |
| `academy_set_creator_status(p_creator_id, p_status, p_reason)` | platform admin | Suspend / ban / restore a creator. |
| `academy_create_purchase_intent(p_course_id, p_store)` | professional | Returns intent `{id, product_id}`; `id` is passed to the store as `appAccountToken` / `obfuscatedProfileId`. |
| `academy_save_progress(p_course_id, p_position_seconds, p_duration_seconds?)` | owner | Resume position; completed at 95 %. |
| `academy_request_payout(p_amount_minor, p_currency)` | creator | Reserve available balance for a payout (verified account, minimum). |
| `academy_reply_to_review(p_review_id, p_reply)` | creator | Public reply to a review. |
| `app.academy_grant_purchase(...)` | **service role only** (Edge `academy-verify`) | After store verification: purchase + entitlement + sale + commission + pending balance. Idempotent per store transaction. |
| `app.academy_process_refund(...)` | service role (store notifications) | Revoke entitlement, negative commission line, balance adjustment. Idempotent. |
| `app.academy_release_matured_sales(now)` | service role (daily cron) | pending → available after `academy_hold_days`. |
| `app.academy_settle_payout(...)` | service role (Stripe webhook) | paid / failed. Idempotent. |

## Errors
RPCs raise `P0001` with message = `NF_*` code (see `packages/shared/src/errors.ts`); the app shows `errors.<code>` from the locale files.
Constraint violations are mapped too (`23P01` exclusion → `NF_APPOINTMENT_CONFLICT`, `42501` → `NF_FORBIDDEN`).

## Planned (by stage)
Stage 2: `get_calendar`, `get_available_slots`, `create_appointment`, `update_appointment`, `change_appointment_status`, `complete_visit`, `get_client_card`, `search_clients`, `get_dashboard`.
Stage 3: `get_business_public_profile`, `link_client_to_business`, `book_appointment` (race-safe), `client_request_reschedule`, `client_cancel`, `join_waiting_list`.
Stage 4: Edge `dispatch-notifications`, `telegram-webhook`, `push-receipts`; RPC `respond_to_reminder`, `register_device`, `create_telegram_link`.
Stages 5–9: segments, campaigns, loyalty, finance, analytics/export, RevenueCat webhook, team management.
