# NAILFLOW ACADEMY — architecture (spec §32)

Pay-per-video marketplace for professional users. A separate commercial module: its money flows
(lesson purchases, creator earnings, platform commission, payouts) never mix with the PRO subscription
or with client payments for services (§32.15) — separate tables, separate ledgers, separate reports.

## 1. Audit: problems in §32 and the decisions taken

| # | Problem | Decision |
|---|---|---|
| AC1 | **One store product per lesson** (§32.6) does not scale: every App Store / Play product is created in the store console and reviewed by Apple/Google before it can be sold, and Apple caps an app at 10 000 IAP products. A creator publishing a lesson would wait days for Apple. | **Price-tier products + server entitlement ledger.** The store sells a small fixed set of price points (`academy_tier_299`, `academy_tier_499`, … — table `academy_price_tiers`, admin-managed). Each lesson keeps its own unique ID in our system; the purchase is bound to the lesson by a server-created **purchase intent** whose UUID is attached to the transaction (StoreKit 2 `appAccountToken`, Play `obfuscatedProfileId`). The spec allows this ("Non-Consumable … *если это соответствует возможностям магазина*"). |
| AC2 | Tier products are *consumables* in store terms, and stores do not "restore" consumables. | **Restore = account sync.** Entitlements live on our server and are bound to the NAILFLOW account, so they appear on every device after sign-in (§32.6 "синхронизация между устройствами"). The "Restore purchases" button additionally replays unfinished store transactions through server verification. |
| AC3 | "Do not grant access based on the client's success answer". | Access is granted only by `app.academy_grant_purchase`, callable only by the service role from the `academy-verify` Edge Function after verifying the **signed transaction with Apple App Store Server API / Google Play Developer API** (product, intent token, not revoked, not already used). Idempotent on the store transaction ID. |
| AC4 | Refunds/chargebacks (§32.6). | App Store Server Notifications v2 (`REFUND`, `REVOKE`) and Play voids → `app.academy_process_refund`: entitlement revoked, sale and commission reversed by **negative ledger lines** (never edits), creator balance adjusted (may go negative and is offset against future earnings). |
| AC5 | "Author 80 % of the distributable amount" — the distributable amount is not defined, and Apple/Google pay out ~33–45 days later. | **Distributable = gross − VAT (stores remit VAT in the EU) − store fee** (15 % Small Business Program / 30 %, configurable). Creator share = distributable × `creator_share_bps` (8000). Earnings are **pending** for a hold period (`academy_hold_days`, default 45: covers the store payout delay and the refund window), then **available** for payout. Estimates are reconciled with store financial reports (stage 11). |
| AC6 | Payouts and DAC7 (§32.9). | **Stripe Connect (Express)** for creator onboarding, KYC and payouts (supports PL/EU). We additionally collect the DAC7 data the platform must report (name, address, date of birth, TIN, VAT number, IBAN country) in `academy_payout_accounts`; annual DAC7 report export for the tax authority (KAS in PL). Payout request allowed only for verified accounts, only up to the available balance, above a minimum. |
| AC7 | Video hosting (§32.7). | **Cloudflare Stream** (recommended): resumable **tus** uploads for large files from the iPhone library, automatic HLS ABR transcoding, **signed playback tokens** with short TTL, per-video "require signed URLs", download disabled. Mux is a drop-in alternative behind the same `VideoProvider` adapter (better DRM options). Screen-recording protection is *not* promised (§32.7); iOS screen capture is detected and playback can be paused (`expo-screen-capture`). |
| AC8 | "Purchase does not require PRO, if the user has an active professional account" — "professional account" is undefined. | **Professional account = has at least one business membership** (any subscription state). Client-only accounts never see Academy (enforced by RLS: `app.is_professional()`), keeping NAILFLOW CLIENT free of paid offers (§32.1). |
| AC9 | Content changes must not break buyers' access; versions must be kept (§32.8). | Entitlement is per **lesson**, not per version. Edits create a new `academy_course_versions` row; a significant change (new video) must pass moderation again while the previous published version keeps playing. Buyers always keep access to the version they bought **and** get later versions. |
| AC10 | Regional pricing (§32.2). | Creators choose a tier, not a free price; Apple/Google localize each tier per storefront (equalized pricing). Displayed price comes from the store SDK (localized), never from our DB. |
| AC11 | Fake reviews / rating manipulation (§32.10). | Reviews only by users with a non-revoked **purchase** entitlement (not creator-own, not admin grant); one review per user per lesson; creator cannot review own lesson; rating aggregates computed by trigger; reports and moderation queue. |
| AC12 | User-generated paid content (Apple guideline 1.2; EU DSA notice-and-action). | Report button on lessons, reviews and creators; admin moderation with reasons logged; creator blocking hides all their lessons from the catalog **but buyers keep access** unless the content is removed for illegality/copyright (then refund via store mechanisms where possible). Creator terms + rights confirmation are required before the first submission. |
| AC13 | Creator sees buyers? | Creators see aggregated sales, never buyer identities (column privileges on `academy_sales`). |

### Owner confirmations
* AC1 price-tier products — ✅ confirmed by the owner (2026-12-03).
* AC7 Cloudflare Stream for video — ✅ confirmed by the owner (2026-12-03).
* AC6 Stripe Connect (Express) for creator KYC & payouts — ✅ confirmed by the owner (2026-12-03).
* AC8 professional account = any business membership, PRO subscription not required — ✅ confirmed by the owner (2026-12-03).

## 2. Purchase flow

```
App                      Edge/DB                          Store
 │ academy_create_purchase_intent(course) ─► intent{id, product_id}   (checks: published, not owned, creator active)
 │ purchase(product_id, appAccountToken = intent.id) ────────────────► StoreKit / Play Billing
 │ ◄──────────────────────────────────────────── signed transaction
 │ POST academy-verify {transaction} ─► verify signature with App Store Server API / Play API
 │                                      app.academy_grant_purchase(intent, txn)  [service role, idempotent]
 │                                      → purchase + entitlement + sale + commission + pending balance
 │ ◄── entitlement ── finishTransaction()
```

## 3. Ledgers (all amounts integer minor units)
* `academy_sales`: one row per purchase (gross, VAT, store fee, distributable, status pending/available/reversed).
* `academy_commissions`: split per sale (creator / platform, bps); refunds add a negative row.
* `academy_creator_balances`: per creator per currency — pending, available, paid out; maintained only by SQL functions inside the same transaction as ledger writes; a test recomputes balances from the ledger.
* `academy_payouts` / `academy_refunds`: movements out.

## 4. Implementation status
* Backend (migration `20261203001100_academy.sql`, tests `tests/db/academy.test.ts`, 23 scenarios): ✅
* Edge functions, store/Stream/Stripe adapters and UI: stage 11 (see ROADMAP). Until those keys exist the purchase button is not shown — there is no client-side "success" path.
* Bypass flag `nailflow.academy_rpc` is set only inside SECURITY DEFINER functions (transaction-local); PostgREST does not expose `set_config`, so clients cannot set it.

## 5. Status machine (lesson)
`draft → uploading → processing → draft (ready) → under_review → published | rejected`; `rejected → draft`; `published → archived`; `published → under_review` only for a new version (old version stays live). Publishing requires: ready video asset, cover, title, category, tier, creator terms accepted, rights confirmed, creator active, moderation approval.
