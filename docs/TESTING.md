# Testing

| Layer | Tool | Command | What it proves |
|---|---|---|---|
| Shared domain | Vitest | `pnpm test:shared` | money parsing/formatting, phone E.164, templates (ru aliases), SMS segments, error mapping, form schemas |
| Database | Vitest + `pg` against real PostgreSQL | `pnpm test:db` | migrations apply on a clean DB; RLS isolation between tenants; role matrix; health-data rules; storage policies; double-booking constraint; status machine; audit; ledgers |
| Mobile UI | Jest (jest-expo) + RNTL v14 | `pnpm test:mobile` | design-system behaviour & accessibility, locale parity (ru/pl/en/uk), secure token storage, sign-in validation and error messages |
| Build | Metro | `cd apps/mobile && npx expo export --platform ios` | the iOS JS bundle compiles |
| E2E | Maestro (stage 10) | `maestro test tests/e2e` | the 28 scenarios of spec §26 on the iOS simulator |

DB tests run each query exactly like PostgREST: inside a transaction with `role authenticated` and `request.jwt.claims`.
`scripts/db/supabase-shim.sql` recreates the minimal Supabase surface (roles, `auth.uid()`, `auth.users`, storage schema) — test-only.

**Mutation check:** disabling RLS on `clients` or dropping the exclusion constraint makes 6 tests fail — the suite detects real isolation breaks.
