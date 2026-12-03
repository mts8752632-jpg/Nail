# Testing

| Layer | Tool | Command | What it proves |
|---|---|---|---|
| Shared domain | Vitest | `pnpm test:shared` | money parsing/formatting, phone E.164, templates (ru aliases), SMS segments, error mapping, form schemas, calendar helpers (time zones, DST, free windows), every `NF_*` raised in SQL is registered |
| Database | Vitest + `pg` against real PostgreSQL | `pnpm test:db` | migrations apply on a clean DB; RLS isolation between tenants; role matrix; health-data rules; storage policies; double-booking constraint; status machine; audit; ledgers; availability engine (DST, buffer, blocked time, exceptions), appointment RPCs, series across DST, CRM segments, dashboard; SHOP: supplier isolation, private legal data, submission checklists, moderation, re-review on edit, server-owned fields, search filters/facets/pagination, commission priority, favorites, back-in-stock alerts, storage privacy |
| Mobile UI | Jest (jest-expo) + RNTL v14 | `pnpm test:mobile` | design-system behaviour & accessibility, locale parity (ru/pl/en/uk, plural forms, every key used in code exists), secure token storage, sign-in validation; master screens against a mocked Supabase client (`tests/supabaseMock.ts`): dashboard, appointment conflict → confirm → `allow_overlap` retry with a new idempotency key, clients list, service validation, working hours save, finance; schedule/time-off/income logic incl. DST; SHOP: free-mode catalog without cart, server-side search params & pagination, seller disclosure, stock alert, supplier registration/submission, admin rejection reason |
| Build | Metro | `cd apps/mobile && npx expo export --platform ios` | the iOS JS bundle compiles |
| E2E | Maestro (stage 10) | `maestro test tests/e2e` | the 28 scenarios of spec §26 on the iOS simulator |

DB tests run each query exactly like PostgREST: inside a transaction with `role authenticated` and `request.jwt.claims`.
`scripts/db/supabase-shim.sql` recreates the minimal Supabase surface (roles, `auth.uid()`, `auth.users`, storage schema) — test-only.

**Mutation check:** disabling RLS on `clients` or dropping the exclusion constraint makes 6 tests fail — the suite detects real isolation breaks.
