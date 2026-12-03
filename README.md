# NAILFLOW

**Your beauty business. Under control.**

CRM, online booking, reminders, retention, loyalty, finance and analytics for nail artists and salons
(NAILFLOW PRO) plus a free client app (NAILFLOW CLIENT) — one Expo/React Native code base, one account
system, Supabase backend with Row Level Security.

| Area | Location |
|---|---|
| Mobile app (iOS first, Android-ready) | `apps/mobile` |
| Shared domain logic (zod, money, phone, templates, errors) | `packages/shared` |
| Database: migrations, RLS, RPC | `supabase/migrations` |
| Edge Functions (integrations) | `supabase/functions` (stage 4+) |
| DB / RLS tests | `tests/db` |
| Documentation | `docs/` |

## Quick start (local)

Requirements: Node 22+, pnpm 10, PostgreSQL 16 binaries (for DB tests) — or Docker + Supabase CLI for the full stack.

```bash
pnpm install
pnpm test            # shared + DB (migrations, RLS, RPC) + mobile UI tests

# Database only
pnpm db:reset        # local Postgres on :54329 with all migrations (NF_SEED=1 adds demo data)
pnpm db:types        # regenerate apps/mobile/types/database.ts

# Full Supabase stack (requires Docker)
npx supabase start   # applies supabase/migrations + seed.sql
cp apps/mobile/.env.example apps/mobile/.env   # fill EXPO_PUBLIC_SUPABASE_URL / ANON_KEY
cd apps/mobile && npx expo run:ios               # development build (native modules)
```

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for EAS builds and production setup.

## Documentation

[Architecture & spec audit](docs/ARCHITECTURE.md) · [Database](docs/DATABASE.md) · [API](docs/API.md) ·
[Design system](docs/DESIGN_SYSTEM.md) · [Integrations & keys](docs/INTEGRATIONS.md) · [Security & GDPR](docs/SECURITY.md) ·
[Testing](docs/TESTING.md) · [Deployment](docs/DEPLOYMENT.md) · [Roadmap](docs/ROADMAP.md) · [Screens](docs/SCREENS.md)
