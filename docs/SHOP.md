# NAILFLOW SHOP — professional nail supplies marketplace

Supplier-fulfilled B2B marketplace inside NAILFLOW: professionals (business members) buy, independent
suppliers list, store, pack and ship their own goods, NAILFLOW provides catalog, checkout, payments
infrastructure, communication and earns a commission per successful sale. NAILFLOW never owns stock.

## 1. Audit of the current NAILFLOW (2026-12-03)

| Existing piece | Reused for SHOP |
|---|---|
| Supabase Auth, `profiles`, `get_my_context` | Buyers use their NAILFLOW account; no separate sign-up. Suppliers are NAILFLOW accounts with a supplier membership. |
| `business_members` / `app.is_professional()` (Academy decision AC8) | **Buyer = professional** (any business membership). Staff purchase permission: owner/admin always; other roles only if the business allows it (`shop_staff_can_buy`, phase 2). |
| `platform_admins` / `app.is_platform_admin()` | Marketplace admin. Moderation screens are in the app for platform admins until the Next.js admin panel (stage 10). |
| `platform_settings`, `billing_mode` (migration 1300) | Free testing mode = **catalog without orders** (owner decision 2026-12-03). Cart/checkout/payments are built and tested in `live` mode. |
| `audit_logs` + `app.audit_trigger()` | Audit of suppliers, products, variants (prices/stock), commission rules, orders, payments, payouts — no second audit table. |
| `in_app_notifications` (+ push in stage 4) | Shop notifications (category `shop`). |
| Storage + path-based policies | `shop-media` (public images), `shop-documents` (private: company documents, SDS). |
| Money convention: `bigint` minor units + ISO currency | Same in SHOP. Integer minor units are exact (no float) and consistent with finance/academy; documented here as the answer to "use decimal/numeric". |
| Stripe Connect chosen for Academy payouts (AC6) | Same provider for SHOP charges/transfers, behind a provider abstraction (§4). |
| `expenses` (finance) | "Add purchase to business expenses" — user-confirmed, never automatic (phase 5). |
| Design system (`components/ui`, palette in DESIGN_SYSTEM.md) | All SHOP screens. |

**Conflicts found and how they are avoided**
* Generic names (`orders`, `products`, `payment_transactions`, `product_categories`) would collide with future
  booking/payments tables → every SHOP table is prefixed `shop_`.
* Academy already has `academy_*` ledgers with the same shape (sales → commission → balance → payout).
  SHOP has its own ledgers; nothing is shared at table level so a refund in one module cannot touch the other.
* Bottom tab bar already has 5 tabs (Home, Calendar, Clients, Finance, More) → SHOP is a **full section**
  opened from a prominent Home card and from More, with its own header (search, favorites, cart) — not a 6th tab.
* NAILFLOW MAP is mentioned in the brief but does not exist in this codebase; nothing in SHOP depends on it.
* `billing_mode = 'free'`: no order may be created (server-enforced), so testing needs no payment accounts.

## 2. Roles

| Role | How | Can |
|---|---|---|
| Buyer | any business member (`app.is_professional()`) | browse, search, favorites, back-in-stock alerts; phase 2+: cart, checkout, orders, reviews |
| Supplier member | `shop_supplier_members(role)` | `owner` (everything), `manager` (everything except members/payout settings), `catalog` (products, stock, prices), `orders` (orders, shipments, returns), `finance` (finance read) |
| Platform admin | `platform_admins` | verify suppliers, moderate products, categories, commissions, disputes, payouts |

One user may be buyer and supplier member at the same time; supplier data is isolated per supplier by RLS.

## 3. Data model (prefix `shop_`)

Phase 1 (migration 1400 `shop_catalog`):
* `shop_suppliers` (public profile, status machine `draft → pending_review → approved | rejected`, `approved ↔ suspended`),
  `shop_supplier_private` (legal name, NIP/VAT/REGON/KRS, registered address — members + admin only; DSA art. 30 trader traceability, DAC7),
  `shop_supplier_members`, `shop_supplier_documents` (private files, review status), `shop_shipping_options` (per supplier: carrier, price, free-from, days, countries).
* `shop_categories` (tree, names in 4 languages, image, featured, required product documents e.g. `sds`), seeded with the 14 categories of the brief.
* `shop_products` (content, category-specific `attributes` jsonb, status machine `draft → pending_review → approved | rejected`, `approved → blocked | archived`;
  content edits of an approved product send it back to review; price/stock edits do not),
  `shop_product_variants` (SKU, options, price, compare-at price, stock, reserved, low-stock threshold), `shop_product_images`,
  `shop_product_documents` (SDS / technical / safety; public to buyers only when flagged and product approved),
  `shop_price_history` (trigger), `shop_favorites`, `shop_stock_alerts`, `shop_moderation_log`.
* `shop_commission_rules` (scope `product | supplier | category | default`, bps, validity dates).
  **Priority: product > supplier > category > default**; among rules of the same scope the most recent valid one wins.
  Rationale: a product exception is the most specific agreement; a supplier contract overrides category defaults.

Buyers never read SHOP tables directly: catalog reads go through `SECURITY DEFINER` RPCs that return only
public fields (stock numbers only if the supplier enabled `show_stock`). Table RLS grants rows only to the
supplier's members and platform admins.

Phase 2 (`shop_orders`): `shop_carts`, `shop_cart_items`, `shop_orders` (parent), `shop_supplier_orders` (suborders, own status/shipping/tracking/history),
`shop_order_items` (immutable price/commission/tax snapshot), `shop_order_status_history`, stock reservation with `select … for update` on variants.
Phase 3 (`shop_payments`): `shop_payment_intents` (idempotency key), `shop_payment_events` (webhook log, unique provider event id),
`shop_payment_allocations` (per suborder: gross, commission, fees, supplier net), `shop_supplier_ledger` (append-only), `shop_supplier_balances`,
`shop_payouts`, `shop_refund_requests`, `shop_refunds`.
Phase 4: `shop_shipments`, `shop_tracking_events` (manual first; carrier adapters InPost/DPD/DHL/GLS later).
Phase 5: `shop_product_reviews`, `shop_supplier_reviews` (verified purchase only), `shop_promotions`, `shop_coupons`, reorder, expenses link, analytics RPCs.

### Order status machine (suborder)
`pending_payment → paid → awaiting_supplier → accepted → processing → ready_to_ship → shipped → in_transit → delivered → completed`;
side branches: `cancellation_requested → cancelled`, `awaiting_supplier → cancelled` (supplier rejects with reason → refund),
`delivered → return_requested → returned → refunded`, any paid state → `disputed` (admin). Enforced by a trigger, every change in history + audit.

## 4. Payments

* **Provider abstraction** (`supabase/functions/_shared/payments`): `createPayment`, `confirmWebhook` (signature check), `refund`, `createConnectedAccount`, `transfer`.
  First adapter: **Stripe Connect** (Express accounts, *separate charges and transfers*): the platform charges the buyer once for the parent order,
  then transfers each supplier's net amount after the hold period. Cards, BLIK and Przelewy24 are available through Stripe in Poland.
  Mangopay (also EU-licensed, wallet model) can be added as a second adapter without schema changes.
* NAILFLOW never touches card data (Stripe Payment Sheet). Money received on behalf of suppliers is handled by the licensed provider, so NAILFLOW
  does not need its own PSD2 payment-institution licence for collecting and splitting funds.
* Server computes everything: prices re-read at checkout, commission by the rule priority, snapshot stored per order item.
  Webhooks are idempotent (unique provider event id); payment intents carry an idempotency key.
* Supplier money: `paid` creates a **pending** ledger line; it becomes **available** only after delivery + return window (`shop_payout_hold_days`),
  refunds and disputes reduce it; payouts are confirmed by the provider webhook. The supplier UI never shows pending money as guaranteed.
* Physical goods → **no in-app purchase**: App Store Review Guideline 3.1.5(a) and Google Play payments policy require external payment for physical goods.
* Free mode (`billing_mode = 'free'`, current): the catalog works; cart/checkout are not shown and order RPCs refuse with `NF_BILLING_DISABLED`.

## 5. Legal model and compliance (to be confirmed by a lawyer before launch)

* Recommended model: **NAILFLOW is an online marketplace (intermediary)**; the supplier is the seller of record, issues the invoice and is responsible
  for the product, warranty and returns. NAILFLOW still has its own duties: DSA (trader traceability art. 30, notice-and-action, transparency),
  Omnibus/consumer-law disclosure of who the seller is, complaint handling, DAC7 reporting of supplier income to the tax authority.
* Buyers are professionals, but in Poland sole traders buying outside their core profession may have consumer rights (since 2021) — return policy texts
  must not assume pure B2B. Withdrawal/return rules are configurable per supplier and shown before purchase.
* Products: GPSR (general product safety, responsible economic operator in the EU), Cosmetics Regulation 1223/2009 (CPNP notification, responsible person,
  labelling) for cosmetic products, REACH/CLP (SDS for professional chemical products such as gels and liquids, hazard labelling).
  Categories can require documents; a product cannot be submitted without them, and an admin must approve it.
* VAT: phase 1 accepts **EU-established suppliers only** (no deemed-supplier import regime); supplier VAT numbers are stored for invoices and DAC7.
* Legal texts (marketplace terms, supplier agreement, privacy, returns, shipping) are **templates with placeholders**; nothing is invented.

## 6. Implementation tasks

| # | Task | Status |
|---|---|---|
| S1 | Migration 1400: suppliers, members, documents, shipping, categories (seed), products, variants, images, documents, price history, favorites, stock alerts, moderation log, commission rules; RLS; storage; audit | ✅ done (phase 1) |
| S2 | RPCs: supplier registration/submission/review, product submission/moderation, catalog search (server-side filters, facets, pagination), home blocks, product page, favorites, stock alerts, supplier overview, commission resolution | ✅ done (phase 1) |
| S3 | DB tests: isolation between suppliers, buyer cannot read private data, moderation flows, re-review on edit, search/filters, commission priority, stock alerts | ✅ done (phase 1) |
| S4 | App: SHOP section (home, category, search with filters, product page, favorites, supplier profile), Supplier dashboard (register, documents, overview, products + variants + images, shipping options, settings, members), admin moderation | ✅ done (phase 1) |
| S5 | Cart, multi-vendor split, parent order + suborders, reservation, checkout, statuses, notifications (live mode) | phase 2 |
| S6 | Payment provider abstraction + Stripe adapter, webhooks, ledgers, refunds, payouts | phase 3 (needs Stripe account) |
| S7 | Shipments, manual tracking, history, carrier adapter interface | phase 4 |
| S8 | Reviews, promotions, coupons, recommendations, reorder, expenses link, analytics | phase 5 |
