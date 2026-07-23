# T-002 Implementation Report

> **Purpose:** Record exactly what T-002 built, what was verified, what was not, and the precise next steps — an honest artifact, not a claim of completeness beyond what was actually run.
> **Scope:** T-002 only (reusable server-side tenant context and authorization layer). No Appointment AI, clinic-specific table, channel, route, or UI is covered here. No T-003 work.
> **Status:** Implementation and verification complete on branch `feat/t002-tenant-context`, created from `feat/t001-supabase-foundation` HEAD (`5fcbc16`). Not committed, not pushed, per instruction.

## 1. Architecture

Two-module split, driven by a real constraint discovered during design: `lib/supabase/server.ts`'s client depends on `next/headers`' `cookies()`, which only works inside an actual Next.js request scope — it cannot run inside a plain Vitest test. To make the authorization logic genuinely testable against real hosted fixtures while keeping the production API impossible to misuse, the logic is split:

```
lib/auth/tenant-context-internal.ts   (internal — accepts a required Supabase client)
            ▲
            │ wraps, always injecting the real server client
            │
lib/auth/tenant-context.ts            (public — accepts NO client parameter)
            ▲
            │ imported by
            │
app/api/diagnostics/route.ts, and any future application code
```

Tests import `tenant-context-internal.ts` directly, passing real signed-in fixture clients. Application code imports only `tenant-context.ts`, whose exported functions have no client parameter in their type signatures at all — there is no way, at the type level, for a normal caller to pass `createAdminClient()` or a browser client into an authorization decision.

## 2. Helpers

### Public API — `lib/auth/tenant-context.ts` (zero-argument, `import "server-only"`)

| Function | Signature | Responsibility |
|---|---|---|
| `requireUser()` | `() => Promise<AuthzResult<{userId: string}>>` | Resolves the authenticated user from the real server client. |
| `requireTenantContext(businessId, options?)` | `(string, {allowedRoles?}) => Promise<AuthzResult<TenantContext>>` | Verifies active membership for an already-known-valid business id, optionally gated by role. |
| `assertRole(context, allowedRoles)` | `(TenantContext, MembershipRole[]) => AuthzResult<TenantContext>` | Pure, synchronous role gate over an already-resolved context. |
| `resolveSelectedBusiness(candidateBusinessId, options?)` | `(string \| null \| undefined, {allowedRoles?}) => Promise<AuthzResult<TenantContext>>` | The business-switching entry point — validates untrusted input is a well-formed UUID first, then re-verifies membership fresh. |
| `listAccessibleBusinesses()` | `() => Promise<AuthzResult<AccessibleBusiness[]>>` | Lists only businesses where the caller holds an **active** membership. |
| `hasAnyActiveMembership()` | `() => Promise<boolean>` | Unchanged from T-001 (now backed by the internal module). |
| `getAuthorizedBusinessContext(businessId)` | *(deprecated)* | Thin wrapper forwarding to `requireTenantContext`, reshaping `{ok, value}` → `{ok, context}` for the original field name. Zero application callers exist (confirmed by grep before removal was even considered). Kept per instruction; scheduled for removal once a real caller adopts `requireTenantContext` directly. |

### Internal API — `lib/auth/tenant-context-internal.ts` (requires an explicit client; test/wrapper use only)

`requireUserInternal`, `verifyActiveMembershipInternal`, `assertRoleInternal`, `requireTenantContextInternal`, `resolveSelectedBusinessInternal`, `listAccessibleBusinessesInternal`, `hasAnyActiveMembershipInternal`, plus the pure `isValidBusinessId` guard. Every function's first (or only, for the pure ones) runtime concern is: does this decision derive *only* from a value the database/session itself produced? None of them accept a role, membership id, or membership status as a caller-supplied parameter — those are only ever read back from the query result.

`listAccessibleBusinessesInternal` deliberately uses two separate queries (memberships, then businesses by id) rather than one PostgREST embedded join — avoids depending on embedding-direction type inference (`isOneToOne`) being correct, which is not something worth the fragility for a low-frequency "list my businesses" call.

## 3. Trusted `TenantContext` shape

```ts
type TenantContext = {
  userId: string;
  businessId: string;
  membershipId: string;
  role: "owner" | "admin" | "member";
  membershipStatus: "invited" | "active" | "suspended" | "removed"; // always "active" on a successful resolution
};
```

Exactly the five fields specified — no additional fields were added.

## 4. Error model

```ts
type AuthzFailureReason =
  | "unauthenticated"
  | "no_active_membership"
  | "insufficient_role"
  | "invalid_business_id";

type AuthzResult<T> = { ok: true; value: T } | { ok: false; reason: AuthzFailureReason };
```

Exactly the four approved reasons — no others were introduced. `invited`, `suspended`, and `removed` memberships all collapse into the same `no_active_membership` reason (never distinguished in the result), so a caller can never learn *which* applies. No function returns, wraps, or logs a raw Supabase/PostgreSQL error object or message anywhere in either module.

## 5. Security boundaries

- **`import "server-only"`** is the first line of `lib/auth/tenant-context.ts` — **empirically verified**, not just asserted: I created a throwaway Client Component that imported `hasAnyActiveMembership` from the public module and ran `npm run build`. The build failed with Next.js's own error naming the exact file and line:
  ```
  ./lib/auth/tenant-context.ts:1:1
  'server-only' cannot be imported from a Client Component module
  ...
  Import traces:
    App Route:
      ./lib/auth/tenant-context.ts
      ./app/api/diagnostics/route.ts
    Client Component Browser:
      ./lib/auth/tenant-context.ts [Client Component Browser]
      ./app/boundary-test-tmp/page.tsx [Client Component Browser]
  ```
  The throwaway route was then deleted and a clean rebuild confirmed (§8). (First attempt used an `_`-prefixed folder, which Next.js silently excludes from routing entirely — that test was invalid and is called out here rather than glossed over; the corrected attempt used a normally-routed page and produced the failure above.)
- **No general optional-client parameter exists in the public API.** Proved two ways: (a) by construction — every exported function in `tenant-context.ts` is declared with zero parameters or a `businessId`/`options` parameter only, never a client; (b) by an automated static check (test suite, §6) that parses every `export (async) function` signature in the file and asserts none of them contain a parameter named anything matching `/supabase/i`.
- **Admin/service-role client never referenced** by either module — verified by an automated grep-based test against both files' source text (§6), not just manual inspection.
- **RLS unchanged.** No migration was added or modified in T-002. No policy was touched.
- Every helper uses the real authenticated server client (`lib/supabase/server.ts`) in production; the admin client (`lib/supabase/admin.ts`) continues to be used only by `tests/setup/fixtures.ts` for fixture setup/cleanup — never for an authorization decision.

## 6. Tests

`tests/tenancy/tenant-context.test.ts` (new, 19 test cases) + a small extension to `tests/setup/fixtures.ts` (`createMembership` now returns the inserted row, so tests can assert a real `membershipId` — backward compatible, existing callers that discard the return value are unaffected).

| # | Required scenario | Result |
|---|---|---|
| 1 | Unauthenticated user rejected | ✅ Passed |
| 2 | Active owner membership accepted | ✅ Passed |
| 3 | Active admin membership accepted | ✅ Passed |
| 4 | Active member membership accepted for basic access | ✅ Passed |
| 5 | Member rejected when owner/admin required | ✅ Passed |
| 6 | Invited membership rejected | ✅ Passed |
| 7 | Suspended membership rejected | ✅ Passed |
| 8 | Removed membership rejected | ✅ Passed |
| 9 | User A cannot access Business B | ✅ Passed |
| 10 | Forged browser role ignored | ✅ Passed (proof by construction — no such parameter exists) |
| 11 | Forged membership ID ignored | ✅ Passed (proof by construction, real id captured via extended fixture) |
| 12 | Invalid business ID → safe error | ✅ Passed (malformed string, `undefined`, and `null` all tested, none throw) |
| 13 | Accessible-business list includes only active memberships | ✅ Passed (active/invited/suspended seeded together, only active returned) |
| 14 | Service-role client not used by normal helpers | ✅ Passed (automated grep-based test, both modules) |
| 15 | Existing two-tenant isolation tests remain passing | ✅ Passed (all 26 T-001 tests still pass, run in the same suite) |
| — | (extra) `resolveSelectedBusiness` accepts a valid, accessible id | ✅ Passed |
| — | (extra) `assertRoleInternal` pure gate, both allow and deny | ✅ Passed |
| — | (extra) public module declares `server-only` | ✅ Passed |
| — | (extra) no exported function signature accepts a `supabase` parameter | ✅ Passed |

**Full suite: 5 test files, 45 tests, run 3 times consecutively — 45/45 every time, no flakes** (the `fileParallelism: false` fix from the T-001 review pass continues to hold under the larger suite).

Confirmed no leftover data in the hosted project after all runs: `businesses` count 0, `auth.users` count 0.

## 7. Verifying both paths

- **Hosted integration-test path:** all 19 new tests run against the real hosted `digital-rise-ai-employees-dev` project via `tenant-context-internal.ts` with real signed-in fixture clients (never the admin client for assertions) — detailed above.
- **Production zero-argument/server-client path inside a real Next.js request:** `npm run build` succeeds with the new `import "server-only"` module in the graph; started the real dev server and confirmed live:
  - `DIAGNOSTICS_ENABLED=false` → `GET /api/diagnostics` → **404** (unchanged from T-001)
  - `DIAGNOSTICS_ENABLED=true`, no session → `GET /api/diagnostics` → **401** `{"error":"Unauthorized"}`

  This proves the zero-arg call chain (`createClient()` resolving correctly, the public wrapper functions loading and executing without error) inside a genuine Next.js request, up through the point every request reaches regardless of session state. **Honest limitation:** the specific line that calls `listAccessibleBusinesses()` only executes *after* a successful auth check, and no sign-in UI exists yet to obtain a real authenticated browser session (same limitation T-001 recorded for this same route) — so that exact line's live execution is not directly observed via `curl`. It is exercised, with a real signed-in client, by the hosted integration tests instead, and it shares 100% of its code path with `hasAnyActiveMembership()`, whose zero-arg resolution *is* proven live above.

## 8. Quality checks

| Check | Result |
|---|---|
| `npm run lint` | ✅ Clean (one warning surfaced and fixed during development: an unused test import) |
| `npx tsc --noEmit` | ✅ Clean, exit 0 |
| `npm run build` | ✅ Clean, ×3 (initial, after the intentional `server-only` failure test, and after removing the throwaway route) |
| `npm run test` | ✅ 45/45, ×3 consecutive runs |
| `npm run check:bundle-secrets` | ✅ Passed, full literal-value check (real service-role key present in shell) |

## 9. Files changed

**New:**
- `lib/auth/tenant-context-internal.ts`
- `tests/tenancy/tenant-context.test.ts`

**Modified:**
- `lib/auth/tenant-context.ts` — rewritten as the zero-argument public wrapper described above
- `app/api/diagnostics/route.ts` — added `accessibleBusinessCount` (a plain count, never names/ids) to live-verify `listAccessibleBusinesses()`'s zero-arg path
- `tests/setup/fixtures.ts` — `createMembership` now returns the inserted row (backward compatible)
- `package.json` / `package-lock.json` — added `server-only` (zero-dependency, official Next.js marker package)

No migration added or modified. No table created. No route beyond the existing diagnostic route touched.

## 10. Known limitations

- `getAuthorizedBusinessContext` remains in the codebase per instruction, despite having zero real callers — it will need active removal once/if something adopts `requireTenantContext` and confirms the old name is no longer referenced anywhere (including any future code, not just what exists today).
- The `listAccessibleBusinesses()` success path (post-authentication) is not directly `curl`-observable in a live request, for the same "no sign-in UI yet" reason recorded in the T-001 report — mitigated by the hosted integration tests exercising the identical internal function with a real signed-in client.
- There is still no way to *create* a business through the application (no atomic create-business-with-owner-membership RPC) — this was already true after T-001 and remains true after T-002; see §11.
- `npm audit` now reports 3 vulnerabilities (1 moderate `postcss`, 2 high `sharp`) — both transitive dependencies of `next` itself, not of anything added in T-002 (`server-only` has zero dependencies). The specific advisories shifted slightly from T-001's report (2 moderate) — consistent with new CVEs being published against `next`'s bundled dependencies over time, not something this task introduced. Not remediated here (would require a breaking Next.js downgrade).

## 11. Acceptance criteria

- [x] `lib/auth/tenant-context.ts` is server-only (`import "server-only"`), empirically verified via a failing build, not just declared
- [x] Production helpers accept no Supabase client parameter — proved by type signatures and an automated static check
- [x] `getAuthorizedBusinessContext` retained as a deprecated wrapper, documented, not deleted
- [x] Error model limited to exactly the 4 approved reasons
- [x] `TenantContext` limited to exactly the 5 approved fields
- [x] All 15 required tests added and passing, plus 4 supporting tests
- [x] Static/automated check confirms the admin client is never referenced by either tenant-context module
- [x] Both the hosted-fixture test path and the real-Next.js-request zero-arg path verified (with the one honest, documented exception in §7)
- [x] RLS unchanged; no migration added
- [x] `npm run lint`, `npx tsc --noEmit`, `npm run build`, `npm run test` (×3), bundle-secret check all pass
- [x] No real secret introduced or committed; nothing printed in this report or terminal output
- [x] No Appointment AI, clinic table, channel, route, or UI created
- [x] No T-003 work started

## 12. Next recommended task

**Not Appointment AI, and not T-003 by default** — per instruction, reviewing prerequisites first: there is currently **no way for a real user to create a business** through the application at all. Every business in every test (T-001 and T-002) was created via the service-role admin client as a fixture, never through a real user-facing flow. Before any employee-specific work (Appointment AI Core) or industry configuration (Clinics) can mean anything, a business must be creatable and a first owner membership must exist for a signed-up user — this is exactly the atomic "create business + owner membership" `SECURITY DEFINER` RPC flagged as a gap in both the T-001 and this report (§10). **Recommendation: the next task should build minimal authentication (sign-up/sign-in UI) and the business-creation/onboarding flow** — the foundation this and every future authorization check assumes exists. Appointment AI Core and the Clinics configuration remain the intended following steps after that, per the employee-first strategy, but they are not actionable yet without a real onboarding path.
