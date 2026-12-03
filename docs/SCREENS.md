# NAILFLOW — Screen map & UX flows

Every screen implements five states: **Loading · Empty · Error (retry) · Success feedback · Normal** (spec §25).
Route paths are expo-router paths inside `apps/mobile/app`.

## Common

| Screen | Route | Backend |
|---|---|---|
| Splash | native splash + `app/index.tsx` (session restore, role redirect) | `auth.getSession`, `profiles` |
| Language | `(auth)/language` | local + `profiles.locale` |
| Onboarding | `(auth)/onboarding` | — |
| Role choice «Кто вы?» | `(auth)/role` | — |
| Sign up (master) | `(auth)/sign-up-master` | `auth.signUp` → `create_business` RPC |
| Sign up (client) | `(auth)/sign-up-client` | `auth.signUp`/OTP → `profiles` |
| Sign in | `(auth)/sign-in` | `auth.signInWithPassword`, Apple |
| Password recovery | `(auth)/forgot-password`, `(auth)/reset-password` | `auth.resetPasswordForEmail`, `auth.updateUser` |
| Notification center | `notifications` | `in_app_notifications` |
| Account settings | `account` | `profiles`, `consent_records`, GDPR RPCs |
| Invite landing | `invite/[code]` (universal link) | `get_business_public_profile`, `link_client_to_business` |

## Master (tab bar: Главная · Календарь · Клиентки · Финансы · Ещё)

| Screen | Route |
|---|---|
| Dashboard | `(master)/(tabs)/index` |
| Calendar day/week/month | `(master)/(tabs)/calendar` (segmented view) |
| New / Edit appointment | `(master)/appointment/new`, `(master)/appointment/[id]/edit` |
| Appointment details | `(master)/appointment/[id]` (status actions, complete + payment, photos, repeat) |
| Client list + segments | `(master)/(tabs)/clients` |
| Client details | `(master)/client/[id]` (metrics, contacts, preferences, notes, health — consent-gated, upcoming, visits with photos) |
| Edit client | `(master)/client/[id]/edit` |
| Client preferences | `(master)/client/[id]/preferences` |
| Add client | `(master)/client/new` |
| Finance overview / Budget | `(master)/(tabs)/finance` (stage 2: monthly income from completed visits; expenses & budget in stage 6) |
| Revenue | `(master)/finance/revenue` |
| Expenses + Add expense | `(master)/finance/expenses`, `(master)/finance/expense/new` |
| OCR receipt review | `(master)/finance/receipt-review` |
| Recurring expenses | `(master)/finance/recurring` |
| More | `(master)/(tabs)/more` |
| Marketing / Campaign builder | `(master)/marketing`, `(master)/marketing/campaign/new` |
| Loyalty / Referral settings | `(master)/marketing/loyalty` |
| Analytics + Export | `(master)/analytics` |
| Services & prices | `(master)/services`, `(master)/services/[id]` |
| Working hours | `(master)/schedule/hours` |
| Time off & date exceptions | `(master)/schedule/time-off` |
| iPhone calendar sync | `(master)/settings/calendar-sync` |
| Notifications | `(master)/notifications` |
| Notification settings / Templates | `(master)/settings/notifications`, `(master)/settings/templates` |
| Integrations (Telegram, SMS, Calendar) | `(master)/settings/integrations` |
| Subscription / Paywall | `(master)/subscription` |
| Business settings / Booking rules | `(master)/settings/business`, `(master)/settings/booking-rules` |
| Invite (link + QR) | `(master)/invite` |
| Team management | `(master)/team` |

## NAILFLOW SHOP (section opened from the Home card and «Ещё»; docs/SHOP.md)
| Screen | Route |
|---|---|
| Shop home: search, categories, recommended, best sellers, new, offers, trusted suppliers, «Sell on NAILFLOW», moderation (admins) | `(master)/shop` |
| Search / category / supplier products with filters (stock, price, brand facets, rating, delivery time), sort, pagination | `(master)/shop/search` |
| Product page: gallery, variants, price/old price, availability, back-in-stock alert, seller disclosure, shipping, specs, documents, returns | `(master)/shop/product/[id]` |
| Favorites | `(master)/shop/favorites` |
| Supplier public profile | `(master)/shop/supplier/[id]` |
| My stores + supplier registration | `(master)/shop/sell` |
| Supplier dashboard: status, checklist, agreement + submit, counters, low stock, sections | `(master)/shop/sell/[supplierId]` |
| Store profile (public card, contacts, logistics, returns, legal data) · Shipping methods · Company documents · Team | `(master)/shop/sell/[supplierId]/{profile,shipping,documents,members}` |
| Products list · Product editor (content, attributes, photos, variants, documents, submit, archive) | `(master)/shop/sell/[supplierId]/products`, `…/product/[productId]` |
| Shop moderation (platform admins) | `(master)/shop/admin` |

While `billing_mode = 'free'` there is no cart or checkout anywhere: product pages show a «Catalog preview» notice.

## Client (tab bar: Главная · Запись · Мои визиты · Бонусы · Профиль)

| Screen | Route |
|---|---|
| Client dashboard | `(client)/(tabs)/index` |
| Master profile | `(client)/master/[businessId]` |
| Service list → Booking calendar → Slots → Confirmation | `(client)/book/[businessId]` (stepper) |
| Appointment details (confirm / reschedule / cancel) | `(client)/appointment/[id]` |
| My visits + gallery | `(client)/(tabs)/visits` |
| Loyalty / rewards / referral | `(client)/(tabs)/bonuses` |
| Profile, notification prefs, consents, linked masters, export/delete | `(client)/(tabs)/profile` |

## Core flows

1. **Master onboarding:** role → sign-up form → email verification → business wizard (business, services template, working hours) → dashboard (trial started server-side).
2. **Client onboarding via invite:** QR/link `nailflow.app/i/<code>` → app (or store) → invite landing shows master profile → sign up (name + phone/email) → confirm link → book.
3. **Booking:** service → date (days with free slots highlighted) → slot → confirm → `book_appointment` RPC → master notified.
4. **Reminder loop:** cron enqueues → dispatcher picks channel → client taps «Приду» / «Нужно перенести» → status updated → master notified.
5. **Visit completion:** appointment → «Завершить» → payment sheet → photos → history + metrics + loyalty accrual.
6. **Expense via receipt:** camera → upload → OCR → review form (prefilled, editable) → save.
