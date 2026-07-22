# T-001 Implementation Report

> **Purpose:** Record exactly what T-001 built, what was verified, what was not, and the precise next steps — an honest artifact, not a claim of completeness beyond what was actually run.
> **Scope:** T-001 only (Supabase identity + multi-tenant database foundation). No product feature, dashboard, employee, channel, or later task is covered here.
> **Status:** Implementation, hosted verification, and a post-review security hardening pass (§12) all complete on branch `feat/t001-supabase-foundation`. Not committed, not pushed, per instruction. T-002 not started.

## 1. Objective

Establish the minimum secure Supabase identity and multi-tenant database foundation: three tables (`profiles`, `businesses`, `business_memberships`), Row Level Security on all three, Next.js Supabase clients (browser/server/proxy/admin), fail-fast environment validation, a safe diagnostic route, and a test suite proving tenant isolation.

**This revision supersedes the prior version of this report** in every place that previously said no hosted project existed, migrations were unexecuted, tenancy tests were blocked, or bootstrap types were still required — all four of those are now resolved, verified against a real hosted Supabase project, and detailed below.

## 2. Architecture implemented

- Supabase CLI project structure (`supabase/config.toml`, `supabase/migrations/`, `supabase/seed.sql`), versioned SQL migrations, no schema created via dashboard.
- Two SECURITY DEFINER Postgres functions with locked `search_path`: `handle_new_user()` (auto-creates a profile on signup) and `is_business_member()` (centralized, `auth.uid()`-only membership check used by RLS).
- RLS enabled on all three tables, plus explicit `REVOKE ALL` + narrow `GRANT` statements — verified live against the hosted database (§5).
- Next.js: browser client, server client (`@supabase/ssr`, cookie-based), a `proxy.ts` session-refresh entry point, and a service-role admin client isolated to tests/scripts with a runtime server-only guard.
- Environment validation split into five independent, lazily-invoked functions.
- A minimal `getAuthorizedBusinessContext()` / `hasAnyActiveMembership()` helper — explicitly a T-002 foundation, not a replacement for it.
- A diagnostic route returning only the fixed safe boolean shape, disabled by default, 404 when disabled.

## 3. Linked project verification

```
npx supabase projects list
```

Confirmed exactly one project, already linked: `digital-rise-ai-employees-dev` (ref `rdyocbshohlmkxtmauri`, region `us-west-2`, status `ACTIVE_HEALTHY`, `linked: true`). Project ref and region are identifiers, not credentials — no key, password, or connection string is reproduced anywhere in this report.

## 4. Migration push result

```
npx supabase migration list      # before
npx supabase db push --dry-run
npx supabase db push
npx supabase migration list      # after
```

- `migration list` (before): all 5 local migration timestamps already present as `remote` entries — **the migrations had already been applied to the hosted project** before this verification pass began.
- `db push --dry-run`: **"Remote database is up to date."** No pending migrations, nothing destructive or unexpected.
- `db push`: same result — **"Remote database is up to date."** — a confirmed no-op, not skipped.
- `migration list` (after): identical to before — local and remote histories match exactly, all 5 entries:

  | Migration | Local | Remote |
  |---|---|---|
  | `20260720043622_create_profiles` | ✅ | ✅ |
  | `20260720043623_create_businesses` | ✅ | ✅ |
  | `20260720043624_create_business_memberships` | ✅ | ✅ |
  | `20260720043625_functions_and_triggers` | ✅ | ✅ |
  | `20260720043626_rls_policies` | ✅ | ✅ |
  | `20260721204934_lock_down_is_business_member_execute` | ✅ | ✅ (pushed in §12) |

No reset, no destructive command used at any point.

## 5. Hosted schema verification

Docker/local Supabase is not available in this environment, so `supabase db dump` (which shells out to `pg_dump` in a container) could not run. Used `supabase db query --linked` instead — this executes SQL against the hosted project via the Management API, no Docker required. Every query below is a read-only introspection query against `information_schema`/`pg_catalog`; no data-modifying statement was run against production data.

**Tables** (`information_schema.tables`): `profiles`, `businesses`, `business_memberships` — all three present. ✅

**Functions** (`information_schema.routines`): `handle_new_user`, `is_business_member`, `set_updated_at` — all three present. ✅

**RLS enabled** (`pg_class.relrowsecurity`): `true` for all three tables. ✅

**Policies** (`pg_policies`): exactly the 4 designed policies, no more, no fewer:

| Table | Policy | Command | Roles |
|---|---|---|---|
| `profiles` | `profiles_select_own` | SELECT | `{authenticated}` |
| `profiles` | `profiles_update_own` | UPDATE | `{authenticated}` |
| `businesses` | `businesses_select_active_member` | SELECT | `{authenticated}` |
| `business_memberships` | `business_memberships_select_own` | SELECT | `{authenticated}` |

**Grants** (`information_schema.role_table_grants` + `role_column_grants`): `anon` has **zero** grants on any of the three tables (confirmed by an empty result set for `anon` in `role_table_grants`). `authenticated` has table-level `SELECT` on all three, plus **column-scoped** `UPDATE` on `profiles` restricted to exactly `full_name`, `avatar_url`, `phone` — verified by `role_column_grants`, with no `UPDATE` grant on `id`, `created_at`, or `updated_at`. No `INSERT`/`DELETE` grant exists anywhere for `authenticated`. ✅ — matches the design in §9 of the original plan exactly.

**Triggers** (`information_schema.triggers`): `set_updated_at` (BEFORE UPDATE) on all three tables, plus `on_auth_user_created` (AFTER INSERT) on `auth.users`. ✅

**Indexes** (`pg_indexes`): `businesses_slug_key` (unique), `businesses_status_idx`, `business_memberships_unique_business_user` (unique, composite), `business_memberships_business_id_idx`, `business_memberships_user_id_idx`, `business_memberships_status_idx`, plus the three primary key indexes. ✅

**Check constraints** (`pg_constraint`): `business_memberships_role_check`, `business_memberships_status_check`, `businesses_status_check`, `businesses_slug_format_check` — all four present with the exact expected value lists. ✅

**Result: zero discrepancies between the migration files and the live hosted schema.**

## 6. Generated types result

```
npm run db:types
# → npx supabase gen types typescript --linked --schema public > lib/supabase/database.types.ts
```

**Succeeded.** Exit code 0. The generated `lib/supabase/database.types.ts` (264 lines) contains a real `__InternalSupabase: { PostgrestVersion: "14.5" }` marker — proof this came from the actual CLI generator against the live schema, not a hand-written approximation.

## 7. Bootstrap type removal

- Every import of `database.types.bootstrap` in `lib/supabase/{client,server,admin}.ts` and `tests/setup/fixtures.ts` was repointed to `./database.types` / `@/lib/supabase/database.types`.
- Confirmed zero remaining references to `database.types.bootstrap` anywhere in the codebase (grep across all `.ts` files).
- `lib/supabase/database.types.bootstrap.ts` **deleted**.

## 8. Test results — full run against the hosted project

`.env.local` is not automatically loaded by Vitest (that's Next.js-specific behavior). Added a small `.env.local` loader directly in `vitest.config.ts` (plain `node:fs`, no new dependency) so the test process actually sees the real credentials.

**First run surfaced 2 failures — not an RLS defect, a test-assumption defect:**

The "unauthenticated cannot read businesses/memberships" tests originally asserted `error: null, data: []` (an RLS-filtered empty result). The actual response was `error.code: "42501"` ("permission denied for table businesses"), because the RLS policies migration issues `REVOKE ALL ... FROM anon` and never grants `anon` anything back — so Postgres denies the query at the **privilege level**, before RLS is even evaluated. That is a *stronger* isolation guarantee than an RLS-filtered empty array would be. Fixed the two test assertions to expect the permission-denied error (SQLSTATE `42501`) — **no RLS policy, grant, or migration was touched to make this pass**, only the test's expectation of which correct-and-secure behavior to assert.

**Final run:**

```
Test Files  4 passed (4)
     Tests  26 passed (26)
```

| # | Test | Result |
|---|---|---|
| 1 | Unauthenticated users cannot read businesses | ✅ Passed (permission-denied, `42501`) |
| 2 | User A cannot read Business B | ✅ Passed |
| 3 | User A can read Business A (active membership) | ✅ Passed |
| 4 | Invited membership does not grant access | ✅ Passed |
| 5 | Suspended membership does not grant access | ✅ Passed |
| 6 | Removed membership does not grant access | ✅ Passed |
| 7 | User can read own profile | ✅ Passed |
| 8 | User can update own permitted profile fields | ✅ Passed |
| 9 | User cannot read another profile | ✅ Passed |
| 10 | User cannot update another profile | ✅ Passed |
| 11 | Duplicate business membership rejected | ✅ Passed |
| 12 | Duplicate business slug rejected | ✅ Passed |
| 13 | Missing env vars → clear validation error (11 assertions) | ✅ Passed |
| 14 | Service-role key not present in client bundle | ✅ Passed (full literal-value check — see §9) |

The service-role client (`createAdminClient()`) is used **only** in `tests/setup/fixtures.ts` for creating/cleaning up test users, businesses, and memberships, and in the two duplicate-constraint tests (11, 12) where it's the only client with write access at all — those two tests verify a table-level `UNIQUE` constraint, not an RLS/access-control outcome, so using the admin client there is fixture-setup, not a tenant-access assertion. Every actual tenant-access assertion (tests 1–10) uses `userA.client` / `userB.client` / an anonymous client — never the admin client.

## 9. Quality checks

| Check | Command | Result |
|---|---|---|
| Lint | `npm run lint` | ✅ Clean, zero warnings/errors |
| TypeScript | `npx tsc --noEmit` | ✅ Clean, exit code 0 |
| Build | `npm run build` (real `.env.local` values, auto-loaded by Next.js) | ✅ Clean — `Environments: .env.local`, all routes compiled, zero deprecation warnings |
| Tests | `npm run test` | ✅ 26/26 passed (§8) |
| Secret bundle check | `npm run check:bundle-secrets` | ✅ **Full check this time** — with `SUPABASE_SERVICE_ROLE_KEY` actually present in the shell, the script searched the build output for the literal key value and found none. (Previously this could only run in weaker name-heuristic mode with no real key available.) |

## 10. Diagnostic route verification

Started the real Next.js dev server against the hosted project and tested live:

| Requirement | Method | Result |
|---|---|---|
| Returns 404 when diagnostics disabled | Started dev server with `DIAGNOSTICS_ENABLED=false` override, `curl` the route | ✅ **`HTTP status: 404`** (live-tested) |
| Requires authentication when enabled | `.env.local` has `DIAGNOSTICS_ENABLED=true`; `curl` the route with no session cookie | ✅ **`HTTP status: 401`** (live-tested) |
| Uses the normal authenticated Supabase client | Code inspection: `route.ts` imports `createClient` from `lib/supabase/server.ts` | ✅ Confirmed — never imports `lib/supabase/admin.ts` |
| Does not use service-role access | Code inspection + grep for `createAdminClient` in `app/api/diagnostics/` | ✅ Confirmed — zero references |
| Does not expose secrets / DB URLs / raw exceptions | Code inspection of every response branch (404, 401, success, catch-all) | ✅ Confirmed — every branch returns either an empty 404 body, `{error: "Unauthorized"}`, or the fixed `{configured, authenticated, databaseReachable, activeMembershipFound}` shape; the catch-all branch returns the same fixed shape with all fields `false`, never the caught exception |
| Returns the safe fixed shape for an authenticated caller | Not live-tested | ⚠️ **Not executed** — no sign-in UI exists yet to establish a real browser session (correctly out of scope for T-001: "do not build the final sign-in UI in this task"). Verified by code inspection only; flagged honestly rather than fabricating a live authenticated request. |

Dev server was stopped after testing (confirmed via `curl` returning connection failure).

## 11. Files created (delta since the prior report)

Same file set as before, with one addition and one removal:
- **Added:** `lib/supabase/database.types.ts` (real generated types), `supabase/migrations/20260721204934_lock_down_is_business_member_execute.sql` (§12)
- **Removed:** `lib/supabase/database.types.bootstrap.ts`
- **Modified (new since prior report):** `vitest.config.ts` (added the `.env.local` loader, then `fileParallelism: false` per §12), `tests/tenancy/businesses.test.ts` and `tests/tenancy/business-memberships.test.ts` (corrected the two anon-access assertions per §8), `lib/supabase/{client,server,admin}.ts` and `tests/setup/fixtures.ts` (repointed type import), plus four stale `middleware.ts`→`proxy.ts` documentation/comment references corrected in `lib/supabase/server.ts`, `lib/env.ts`, `.env.example`, and `README.md` during the final review pass

## 12. Post-review security hardening: `is_business_member` EXECUTE lockdown

A final review of the completed T-001 work (before commit) identified one non-blocking hardening opportunity: Postgres grants `EXECUTE` on new functions to `PUBLIC` by default — unlike tables, which default-deny. `is_business_member()` was created without an explicit `EXECUTE` grant, so it was callable by `anon` and `authenticated` alike, including directly as a PostgREST RPC (`POST /rest/v1/rpc/is_business_member`), not just from within the RLS policy that uses it. This did **not** leak row data (an unauthenticated caller has `auth.uid() IS NULL`, so the function deterministically returns `false`), but it was inconsistent with this project's own "access must be explicit, never inherited from a default" standard applied to every table grant.

**Change made — new forward-only migration, no edit to any applied migration:**

`supabase/migrations/20260721204934_lock_down_is_business_member_execute.sql`:
```sql
revoke execute on function public.is_business_member(uuid, text[]) from public;
revoke execute on function public.is_business_member(uuid, text[]) from anon;

grant execute on function public.is_business_member(uuid, text[]) to authenticated;
```

- Function logic **unchanged** (still defined in `20260720043625_functions_and_triggers.sql`, untouched).
- No RLS policy changed or weakened.
- `service_role` was **deliberately not granted** EXECUTE here: grepping the codebase confirms `is_business_member()` is called only from within the `businesses_select_active_member` RLS policy — no test or administrative utility calls it directly — and `service_role` bypasses RLS entirely, so it never evaluates that policy in the first place. Granting it EXECUTE would be an unused, unjustified privilege; a future task that adds a genuine need can grant it explicitly then.

**Push and verification (`db push --dry-run` → `db push` → verify):**

- `db push --dry-run` reported exactly one pending migration (this one) — nothing destructive or unexpected.
- `db push` applied it. `migration list` afterward shows all 6 migrations matching on local and remote.
- Verified via `has_function_privilege()` per role against the hosted database:

  | Role | Can execute `is_business_member`? |
  |---|---|
  | `anon` | ❌ `false` — **the actual security goal, confirmed** |
  | `authenticated` | ✅ `true` — required for the RLS policy that calls it to evaluate at all |
  | `service_role` | ✅ `true` |
  | `postgres` (owner) | ✅ `true` (implicit, ownership always includes privilege) |

  **Honest note on `service_role`:** it was not granted by this migration, yet still shows `true`. Inspecting `pg_proc.proacl` confirms the ACL is `{postgres=X/postgres, authenticated=X/postgres, service_role=X/postgres}` — `service_role` already had an explicit grant, applied by Supabase's own platform-level project bootstrapping (independent of any migration in this repo), consistent with `service_role` being a fully-trusted, RLS-bypassing role across the whole project. This is pre-existing platform behavior, not something this migration introduced, and is not a meaningful attack surface given `service_role` already has unrestricted data access regardless of this function.

**Test suite re-run — one genuine flake found and fixed (unrelated to this migration):**

Re-running `npm run test` after the migration surfaced an intermittent failure in `tests/tenancy/profiles.test.ts` ("a user can read their own profile") on 2 of 3 runs. Diagnosed before dismissing it: `profiles_select_own` never references `is_business_member()`, so a connection to this migration was implausible on inspection. Wrote a standalone script (outside the repo, deleted after use) that repeated the same `createUser` → `signInWithPassword` → profile-read sequence 8 times **sequentially** — 8/8 succeeded. This isolated the cause to **Vitest's default file-level parallelism**: three tenancy test files each creating real users concurrently against the same live hosted Supabase Auth API was intermittently unreliable; the same operations run one at a time were not.

**Fix:** added `fileParallelism: false` to `vitest.config.ts`, documented inline with the reasoning above. Re-ran the full suite 3 times consecutively after the fix: **26/26 passed, all 3 runs**, no flakes.

**Quality checks re-run after both changes (migration + `fileParallelism` fix):**

| Check | Result |
|---|---|
| `npm run lint` | ✅ Clean |
| `npx tsc --noEmit` | ✅ Clean, exit 0 |
| `npm run build` (real env values) | ✅ Clean, zero warnings |
| `npm run test` | ✅ 26/26, ×3 consecutive runs |
| `npm run check:bundle-secrets` (full literal-value check) | ✅ Passed |

## 13. Known limitations

- The authenticated-caller path of the diagnostic route (§10) is verified by code inspection, not a live request — no sign-in UI exists to obtain a real session yet.
- `supabase/config.toml` remains hand-approximated (not CLI-generated) — this doesn't affect the hosted project, which is configured directly in the Supabase dashboard/Management API, only local (`supabase start`) usage, which still requires Docker and was not exercised in this pass either.
- Business creation (a working RPC that atomically creates a business + owner membership) still does not exist — by design, this is T-005, not T-001.
- No RBAC/permissions table — matches the ratified MVP scope.
- `npm audit` still reports 2 moderate vulnerabilities in `postcss`, a transitive dependency of `next` itself — pre-existing, unrelated to this task, not remediated here.
- `service_role` retains `EXECUTE` on `is_business_member()` via a pre-existing Supabase platform default (§12), not a grant issued by this project's migrations. Not a security-relevant gap (the role already bypasses RLS entirely) but recorded here for completeness.

## 14. Acceptance-criteria checklist (updated)

- [x] Migration files exist matching the database implementation plan's shape
- [x] Migrations run cleanly against a real database — **verified**: all 6 applied, confirmed via `db push --dry-run`/`db push` and full schema introspection
- [x] RLS enabled on all three tables — **verified live**
- [x] Expected policies, grants, triggers, indexes, and check constraints exist — **verified live**, zero discrepancies
- [x] `is_business_member()` EXECUTE restricted to `authenticated` (+ pre-existing `service_role`), revoked from `public`/`anon` — **verified live** (§12)
- [x] Environment validation fails clearly and only for the variables actually needed by the calling code
- [x] Service-role key never referenced by client-bundle code — **verified with the full literal-value check**, not just the heuristic
- [x] Diagnostic route: disabled→404 and enabled+unauthenticated→401 **verified live**; authenticated→safe-shape verified by code inspection only (§10)
- [x] Admin client isolated to tests/fixtures/scripts, never imported by the diagnostic route or any app route
- [x] Complete test suite written for all 14 required scenarios
- [x] All 26 tests, including all 12 previously-blocked tenancy tests, **executed and passed reliably (×3 consecutive runs) against the real hosted project**
- [x] Real generated database types in place; bootstrap file removed
- [x] `npm run lint` clean
- [x] `npx tsc --noEmit` clean
- [x] `npm run build` clean, using real environment values
- [x] No real secret introduced or committed anywhere in this branch; nothing printed in any report or terminal output

## 15. Next task

**T-002** — Tenant-scoped data-access helper and RLS policies. **Not started.** No file under `lib/` beyond the T-001 scope (`env.ts`, `auth/tenant-context.ts`, `supabase/*`) was created or modified toward T-002's general-purpose query-scoping layer.
