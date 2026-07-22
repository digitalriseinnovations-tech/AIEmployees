# Digital Rise AI Employees

An AI Workforce Platform. See [`CLAUDE.md`](CLAUDE.md) and [`docs/`](docs/) — especially [`docs/00-START-HERE.md`](docs/00-START-HERE.md) — for the product architecture (Blueprint v1.1) and implementation plan before making any change.

## Status

Pre-MVP. Currently implementing [T-001](docs/implementation/T-001-IMPLEMENTATION-REPORT.md): the Supabase identity and multi-tenant database foundation (`profiles`, `businesses`, `business_memberships` with Row Level Security). No product features exist yet — see [`docs/implementation/10-MVP-SPRINT-PLAN.md`](docs/implementation/10-MVP-SPRINT-PLAN.md) for the full sequence.

## Stack

- Next.js (App Router), React, TypeScript, Tailwind CSS
- Supabase (PostgreSQL, Auth, Storage) — see [`docs/20-Decisions.md`](docs/20-Decisions.md)
- Vitest for tests

## Getting started

### 1. Install dependencies

```bash
npm install
```

### 2. Create a Supabase project

This cannot be automated — create one at [supabase.com](https://supabase.com), or use a local instance via the Supabase CLI (requires Docker):

```bash
npx supabase login
npx supabase link --project-ref <your-project-ref>

# Local development stack (requires Docker):
npx supabase start
```

### 3. Configure environment variables

Copy `.env.example` to `.env.local` and fill in the values from your Supabase project settings (API section for the URL/anon key, or `npx supabase status` if running locally):

```bash
cp .env.example .env.local
```

Only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` are required for the app to run. The remaining variables in `.env.example` are only needed for admin scripts, tests, or CLI/migration tooling — see the comments in that file for exactly where each one is used.

### 4. Apply database migrations

```bash
npx supabase migration up
# or, once linked to a hosted project:
npx supabase db push
```

Migrations live in `supabase/migrations/` as versioned SQL files. Schema is never created or edited through the Supabase dashboard UI — every change is a new migration file.

### 5. Generate database types

Once your project is linked and migrations are applied:

```bash
npm run db:types
```

This overwrites `lib/supabase/database.types.ts` with real generated types. If you ever need to bootstrap the client before a project is linked, use a small hand-written placeholder type locally and never commit it — the checked-in `database.types.ts` must always be real CLI output.

### 6. Run the app

```bash
npm run dev
```

## Testing

```bash
npm run test
```

Environment-validation tests run with no external dependencies. The tenant-isolation test suite under `tests/tenancy/` requires a real Supabase project (local or hosted) and `SUPABASE_SERVICE_ROLE_KEY` set — see [`docs/implementation/T-001-IMPLEMENTATION-REPORT.md`](docs/implementation/T-001-IMPLEMENTATION-REPORT.md) for exact commands and current test status.

## Security

Never commit `.env.local` or any file containing a real Supabase service-role key, database URL, or access token. `SUPABASE_SERVICE_ROLE_KEY` bypasses Row Level Security entirely and must only be used by `lib/supabase/admin.ts`, which is restricted to tests, fixtures, and server-only scripts — see [`docs/implementation/08-SECURITY-AND-TENANCY.md`](docs/implementation/08-SECURITY-AND-TENANCY.md).

Before any release, run:

```bash
npm run build
npm run check:bundle-secrets
```
