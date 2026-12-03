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

## RPC — Master core (stage 2, migration 1200)
All write RPCs are `SECURITY INVOKER` (RLS + entitlement apply); aggregate reads are `SECURITY DEFINER` with an explicit `app.is_member` check. Times are instants (`timestamptz`); local dates and the slot grid use the **business** time zone (DST-safe).

| Function | Purpose |
|---|---|
| `get_available_slots(p_business_id, p_staff_member_id, p_date_from, p_date_to, p_duration_minutes, p_exclude_appointment_id?)` | Free start times `[{starts_at, ends_at}]`: weekly hours or date exceptions − appointments (+ buffer) − blocked time; grid step from business settings; never in the past. |
| `set_working_hours(p_staff_member_id, p_hours [{weekday, start, end}])` | Replace the weekly template; overlaps → `NF_HOURS_OVERLAP`. |
| `set_day_exception(p_staff_member_id, p_date, p_closed, p_intervals, p_note)` | Day off or special hours for one date (replaces the weekly template for that date). |
| `create_appointment(p_business_id, p_client_id, p_starts_at, p_service_ids, p_staff_member_id?, p_duration_minutes?, p_price_minor?, p_note?, p_allow_overlap, p_client_request_id?)` | Idempotent per `p_client_request_id`. Without `p_allow_overlap`: `NF_APPOINTMENT_CONFLICT` / `NF_TIME_BLOCKED`. Duration/price default to the services' sum. |
| `update_appointment(p_appointment_id, …)` | Move / change services, price, note; clears a reschedule request when the time changes; closed → `NF_APPOINTMENT_CLOSED`. |
| `change_appointment_status(p_appointment_id, p_status, p_reason?)` | confirm / cancel / no-show; owner or admin may correct completed ↔ no-show within 48 h; history row with actor. |
| `complete_visit(p_appointment_id, p_price_minor, p_payment_method?, p_tip_minor?, p_note?)` | Completed status + visit (upsert) + exactly one income transaction (when paid). |
| `create_appointment_series(…, p_every_weeks 1–12, p_count 1–26, …)` | Weekly repeat keeping the local time across DST → `{created, conflicts}`. |
| `get_appointment(p_appointment_id)` | Appointment view + status history. |
| `get_calendar(p_business_id, p_from, p_to, p_staff_member_id?)` | `{timezone, appointments, blocked, work, exceptions}` for ≤ 42 days. |
| `search_clients(p_business_id, p_query, p_segment, p_sort, p_limit, p_offset)` | Clients with metrics and segments (`new`, `regular`, `time_to_book`, `lapsed`, `no_show`, `birthday`) + `segment_counts`. |
| `get_client_card(p_client_id)` | Contacts, preferences, metrics, notes, health notes (only with consent and access), visits with photos, upcoming appointments. |
| `get_appointment_defaults(p_client_id)` | Autofill for a new appointment: last services, price, usual duration, preferences. |
| `get_dashboard(p_business_id)` | Revenue today/yesterday/month/previous, visits, net profit (owner/admin only), today's appointments, summary, reschedule requests. |

Direct table access (RLS) is used for simple CRUD: `clients`, `services`, `client_preferences`, `client_notes`, `client_health_notes`, `blocked_time`, `availability` (delete), `visit_photos` (+ storage `visit-photos`).

## RPC — Billing mode (migration 1300)
| Function | Caller | Purpose |
|---|---|---|
| `get_app_config()` | anon, authenticated | `{billing_mode: 'free'|'live', academy_video_provider, trial_days}` |
| `academy_claim_free(p_course_id)` | professional, free mode | Adds a published lesson to the library without payment (`source = 'free_access'`). |
| `academy_register_storage_video(p_course_id, p_path, p_duration_seconds)` | course creator | Registers a file uploaded to `academy-videos/<course_id>/…` as the ready lesson video. |
| `app.enable_live_billing()` | **service role only** | Switch to paid mode; fresh trial for every business without a paid plan. |

In free mode `academy_create_purchase_intent` and `academy_request_payout` answer `NF_BILLING_DISABLED`; lessons need no price tier to be submitted.

## RPC — NAILFLOW SHOP, phase 1 (migration 1400, docs/SHOP.md)
| Function | Caller | Purpose |
|---|---|---|
| `shop_home()` | professional | Featured categories (localized), best sellers, new arrivals, special offers, recommendations (from favorite categories), trusted suppliers, `commerce_enabled`. |
| `shop_search(p_query, p_category_id, p_brands, p_price_min, p_price_max, p_min_rating, p_in_stock, p_supplier_id, p_ship_from, p_max_days, p_attributes, p_sort, p_limit ≤ 60, p_offset)` | professional | Full-text (prefix) + title/supplier/SKU search, subcategories included, filters, sort `popular|relevance|price_asc|price_desc|new|rating`, `{items, total, facets: {brands, price}}`. |
| `shop_get_product(p_product_id)` | professional (approved products), supplier team / admin (any status) | Product page: variants (stock number only if `show_stock`), images, public documents, supplier card, shipping with handling time added. |
| `shop_get_supplier(p_supplier_id)`, `shop_my_favorites()` | professional | Public supplier profile; favorite cards of still-visible products. |
| `shop_register_supplier(p_display_name, p_legal_name, p_tax_id, p_country)` | any user (≤ `shop_max_suppliers_per_user`) | Creates a draft store, owner membership and private legal row. |
| `shop_submit_supplier(p_supplier_id, p_terms_version)` | owner/manager | Checks legal data, contacts, returns, shipping, registry document → `pending_review`; `NF_SHOP_INCOMPLETE` lists what is missing. |
| `shop_review_supplier(p_supplier_id, approve|reject|suspend, p_reason)`, `shop_review_document(p_document_id, accepted|rejected, p_note)` | platform admin | Verification; reason required for reject/suspend; supplier notified. |
| `shop_add_member(p_supplier_id, p_email, p_role)`, `shop_remove_member(p_member_id)`, `shop_list_members(p_supplier_id)` | owner (list: any member) | Store team; owner is immutable. |
| `shop_submit_product(p_product_id)` | catalog role | Requires brand, description, photo, active variant and the category's required documents (e.g. SDS). |
| `shop_moderate_product(p_product_id, approve|reject|block, p_reason)` | platform admin | Publication; reason required for reject/block. |
| `shop_set_product_archived(p_product_id, p_archived)` | catalog role | Archive / restore (restored products return to draft). |
| `shop_my_suppliers()`, `shop_supplier_overview(p_supplier_id)`, `shop_supplier_products(p_supplier_id, p_status, p_query, …)` | supplier team | Dashboard: status, checklist, counters, low stock, commission rate. |
| `shop_admin_queue()` | platform admin | Suppliers (with legal data and documents) and products waiting for review. |

Direct table access (RLS, own store only): `shop_suppliers` (profile fields; status/rating/slug are server-owned), `shop_supplier_private`, `shop_shipping_options`, `shop_supplier_documents`,
`shop_products` (content; status changes only via RPC; content edits of a published product send it back to review), `shop_product_variants` (price/stock; `reserved` is server-owned),
`shop_product_images`, `shop_product_documents`; buyers: `shop_favorites`, `shop_stock_alerts`. Storage: `shop-media` (public), `shop-documents` (private; public SDS of approved products readable by professionals).
Commission: `app.shop_commission_bps(product)` — product > supplier > category > default rule.

## Errors
RPCs raise `P0001` with message = `NF_*` code (see `packages/shared/src/errors.ts`); the app shows `errors.<code>` from the locale files.
Constraint violations are mapped too (`23P01` exclusion → `NF_APPOINTMENT_CONFLICT`, `42501` → `NF_FORBIDDEN`).

## Planned (by stage)
Stage 3: `get_business_public_profile`, `link_client_to_business`, `book_appointment` (race-safe), `client_request_reschedule`, `client_cancel`, `join_waiting_list`.
Stage 4: Edge `dispatch-notifications`, `telegram-webhook`, `push-receipts`; RPC `respond_to_reminder`, `register_device`, `create_telegram_link`.
SHOP phase 2 (live mode only): cart, checkout, parent order + supplier suborders, stock reservation; phase 3: payments, ledgers, payouts (docs/SHOP.md).
Stages 5–9: segments, campaigns, loyalty, finance, analytics/export, RevenueCat webhook, team management.
