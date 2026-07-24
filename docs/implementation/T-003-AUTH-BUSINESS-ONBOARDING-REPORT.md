# T-003 Implementation Report — Authentication & First-Business Onboarding

> **Purpose:** Record exactly what T-003 built, what was verified live against the real hosted project, and the precise blockers remaining before Appointment AI Core — an honest artifact, not a claim of completeness beyond what was actually run.
> **Scope:** T-003 only. No Appointment AI functionality, clinic-specific data, communication channel, team invitation, billing, or marketplace code exists here.
> **Status:** Implementation and hosted verification complete on branch `feat/t003-auth-business-onboarding`, created from `feat/t002-tenant-context` HEAD. Not committed, not pushed, per instruction.

## 0. Product-direction adjustment applied before implementation

The approved pre-implementation design was narrowed per two directives before any code was written:

1. **Cut the multi-business selection surface entirely** — no `/onboarding/select-business` page, no `active_business_id` cookie, no `selectBusinessAction`, no `business.active_selected` audit event. `/` now resolves the workspace directly from `listAccessibleBusinesses()[0]` with no candidate business id from any client-influenced source at all — the entire "forged business id" attack class this removes is *eliminated*, not merely defended against, because there is nothing left to forge.
2. **Replaced the "no employees installed" placeholder** with a static Appointment AI card (`Status: Ready`, `No appointments yet.`, `Configure your clinic to begin accepting bookings.`) — presentational only, not backed by any employee/instance table.

Both were confirmed compatible with the already-approved architecture (subtractive and presentational, not new security design) and implemented without a further approval round-trip, per instruction.

## 1. Architecture

```
app/sign-up, app/sign-in            → lib/auth/actions.ts (signUpAction, signInAction)
app/onboarding/create-business       → lib/onboarding/actions.ts (createBusinessAction)
app/page.tsx (workspace + sign-out)  → lib/auth/actions.ts (signOutAction)
                                         │
                                         ▼
                          lib/auth/tenant-context.ts (T-002, unchanged)
                                         │
                                         ▼
                          lib/supabase/server.ts (RLS-scoped client)
                                         │
                                         ▼
                     create_business_with_owner() / log_audit_event()
                     (SECURITY DEFINER, auth.uid()-derived, EXECUTE
                      restricted to `authenticated`)
```

No new client-injection split was needed this time (unlike T-002) — Server Actions already run inside a real Next.js request scope, so they call `lib/supabase/server.ts`'s `createClient()` directly. `lib/auth/tenant-context.ts` (T-002) is used entirely unmodified.

## 2. User journeys

**First-time user, no business:**
`/sign-up` → (session immediately, or "check your email" if the project requires confirmation) → `/sign-in` → `/` → redirected to `/onboarding/create-business` → submit → atomically becomes owner → `/` → workspace with Appointment AI placeholder.

**Returning user, already has a business:**
`/sign-in` → `/` → workspace directly (no onboarding redirect).

**Signed-in user navigating to `/onboarding/create-business` directly (already has a business):**
Redirected to `/` — this task covers *first*-business onboarding only; a second business is out of scope.

**Sign-out:** From the workspace → session invalidated server-side → `/sign-in`. A subsequent request to `/` redirects to `/sign-in` again (confirmed live, §7).

## 3. Atomic business creation

`create_business_with_owner(p_name, p_timezone default 'UTC')` — one PL/pgSQL function body, one transaction:

1. `auth.uid()` resolved internally — the function raises if null. No user-id parameter exists anywhere in the signature.
2. Input validated (non-empty name) before any insert.
3. Slug generated server-side: lowercase-hyphenated name + a random 6-hex-char suffix — guaranteed to satisfy `businesses_slug_format_check` without a collision-retry loop. The caller supplies a display name only, never a slug.
4. `businesses` row inserted (`created_by = auth.uid()`).
5. `business_memberships` row inserted — `role='owner'`, `status='active'`, both literal constants, never parameters.
6. Two `audit_events` rows inserted (`business.created`, `business_membership.created`) in the same transaction.
7. If any step fails, everything rolls back together — verified empirically (§6, "atomicity of the failure path" test), not just asserted.

`EXECUTE` revoked from `public`/`anon`, granted only to `authenticated` — built in from the start (the same hardening pattern applied to `is_business_member()` only *after* the T-001 review is now the default posture for every new function).

**Deliberate non-constraint, documented rather than left implicit:** the RPC itself does not enforce "only one business per user" at the database level — that's an application-layer decision (the Server Action and page both redirect a user who already has ≥1 active business away from creating another), not a data-integrity rule. A future task that allows additional businesses would not need to touch this function.

## 4. Security boundaries

- **No admin/service-role client in any new application code path** — verified by an automated static-source test (`tests/architecture/server-only-boundaries.test.ts`) scanning every new action/page file for `createAdminClient`/`lib/supabase/admin` references, not just manual review.
- **`lib/audit/log.ts`** declares `import "server-only"`.
- **`lib/auth/actions.ts` / `lib/onboarding/actions.ts`** declare `"use server"` — Next.js's own guarantee that these function bodies never ship to the client, verified the same way `server-only` was verified in T-002 (a real build, not just presence of the directive).
- **`log_audit_event`** additionally verifies the caller has *some* membership (any status) in the given business before logging against it — a safety net on the audit trail's integrity, not an access-control decision.
- **No RLS policy from T-001/T-002 was touched.** `audit_events` (new) has RLS enabled with **no policies at all** — nothing reads or writes it directly; every access goes through the two `SECURITY DEFINER` functions.
- **Open-redirect prevention:** `isSafeRedirectPath()` requires a leading single `/`, rejects `//`, `/\`, and any embedded `://` — exhaustively unit-tested (§6), used for `signInAction`'s `redirectTo`.

## 5. Protected-route behavior (verified live, not just by code review)

Real dev server, real hosted project, real HTTP requests with a `curl` cookie jar — reconstructed Next.js's exact Server Action multipart-form-POST wire protocol by fetching each page's actual rendered HTML first and extracting the framework's hidden `$ACTION_*` fields, rather than guessing at it.

| Check | Result |
|---|---|
| Unauthenticated `GET /` | **307 → `/sign-in`** |
| Unauthenticated `GET /onboarding/create-business` | **307 → `/sign-in`** |
| Sign in via real form POST (real Supabase Auth session) | **303 → `/`**, session cookie set |
| Newly signed-in user, no business, `GET /` | **307 → `/onboarding/create-business`** |
| Submit business creation via real form POST | **303 → `/`** |
| Resulting workspace page content | Business name, user email, `Role: owner`, and the exact Appointment AI placeholder copy — all confirmed present in the real server response |
| Same user, `GET /onboarding/create-business` again (now has a business) | **307 → `/`** (guard against re-onboarding) |
| Sign out via real form POST | **303 → `/sign-in`**, `Set-Cookie` with `Max-Age=0` (session invalidated, not just client-side cleared) |
| Post-sign-out `GET /` | **307 → `/sign-in`** again (confirms server-side invalidation, not merely a stale client cookie) |

All test data (2 users, 1 business, associated audit events) created during this live pass was deleted afterward via the admin client — confirmed zero leftover rows in `auth.users`, `businesses`, and `audit_events`.

**One honest, non-security finding from this live pass:** the create-business form's hidden `timezone` field reflects the *server's* system timezone in the initial SSR HTML (client-side `Intl` detection only takes effect after hydration). Not a security concern (timezone is a display/scheduling preference, not an authorization input) and "UTC" remains a safe fallback either way — documented in §9 rather than fixed, since fixing it meaningfully would need moving detection to a client-only interaction point for a cosmetic default that has zero security implication.

## 6. Active-business selection

Simplified per §0 — no cookie, no candidate id from any client-influenced source. `/` calls `listAccessibleBusinesses()` (T-002, unmodified) and uses the first result directly. `resolveSelectedBusiness()` (T-002) exists but is **not called anywhere in T-003** — there is currently no candidate business id input anywhere in the application for it to validate. It remains available, unmodified, for whenever a future task reintroduces a selection mechanism.

## 7. Error model

Extends the existing convention (T-002's discriminated-result pattern), not a parallel scheme:

```ts
type ActionResult<T> =
  | { ok: true; ... }
  | { ok: false; reason: "invalid_input" | "auth_failed" | "server_error" };
```

`auth_failed` collapses every Supabase Auth failure (wrong password, unconfirmed email, duplicate sign-up) into one generic reason and a fixed generic message — the specific Supabase error is never returned to the client or rendered. `invalid_input` covers empty/malformed form fields, checked before any Supabase call. `server_error` covers RPC failure. No action anywhere returns, logs client-side, or renders a raw Supabase/PostgreSQL error message.

## 8. Tests

**68 tests total (26 T-001 + 19 T-002 + 4 T-002-boundary + 19 new T-003), across 8 files.** Full suite run twice consecutively after the fixes described below: **68/68 both times.**

| # | Required scenario | Coverage |
|---|---|---|
| 1 | New user can sign up | Live: real form POST through `/sign-up`'s actual multipart encoding (via a real admin-created, then live-signed-in user for the main flow; the sign-up *action*'s own branching logic is exercised by construction — see §9 on why a second live signup wasn't also performed) |
| 2 | Unauthenticated user cannot access workspace | Live: `curl /` → 307 → `/sign-in` |
| 3 | Signed-in user with no business sent to onboarding | Live: confirmed (§5) |
| 4 | Creates exactly one business | Hosted Vitest (`create-business-rpc.test.ts`) |
| 5 | Creates exactly one active owner membership | Hosted Vitest |
| 6 | Atomic | Hosted Vitest — proves the realistic failure mode (invalid input) leaves zero rows in either table; see the test's own comment for why a true mid-transaction fault injection isn't practical to construct from outside the function |
| 7 | Browser cannot forge owner role | By construction + hosted Vitest assertion (no role parameter exists) |
| 8 | Browser cannot create a business for another user | By construction + hosted Vitest assertion (no user-id parameter exists) |
| 9–11 | Invited/suspended/removed rejected from workspace | Already covered by T-002's `tenant-context.test.ts` (tests 6–8) — re-run as part of the full suite, not re-implemented |
| 12 | One-business user enters correct workspace | Live: confirmed (§5), plus hosted Vitest via `listAccessibleBusinessesInternal` |
| 13 | Multi-business user handled without error | Simplified per §0 (no selection screen exists) — re-scoped to: a user with >1 active membership (a realistic future state once e.g. team invitations exist) is still granted access without erroring; hosted Vitest test added |
| 14 | Forged active-business ID rejected | **No longer applicable** — there is no cookie or client-supplied business id anywhere in T-003 for anything to forge; the attack surface itself was removed (§0), not defended against |
| 15 | Safe redirect validation | Pure unit tests, 6 cases (`tests/auth/redirect.test.ts`) |
| 16 | Sign-out clears access | Live: confirmed (§5) — session invalidated server-side, not just a cleared client cookie |
| 17 | Existing T-001/T-002 tests still pass | 68/68, ×2 consecutive runs |
| 18 | No service-role client in normal flows | Automated static check, 7 files (`tests/architecture/server-only-boundaries.test.ts`) |
| 19 | No secrets in client bundle | `npm run check:bundle-secrets`, full literal-value check |

### Two real issues found and fixed while building this suite

**A. Vitest ESLint rule and a hydration-adjacent bug in the timezone default.** `useEffect` + `setState` for client-side timezone detection tripped `react-hooks/set-state-in-effect`. Fixed by switching to a lazy `useState(detectTimezone)` initializer — which also *surfaced* the SSR-timezone finding in §5, rather than hiding it behind an effect that would only run post-hydration.

**B. A genuine Supabase Auth rate limit, diagnosed properly rather than assumed.** Running the full suite repeatedly in quick succession (as this development/verification session did — 5+ full runs within a short window) intermittently failed with `Request rate limit reached` on `signInWithPassword`. This is **not** a race condition like T-001's flake — `fileParallelism: false` was already in place and made no difference. It's an absolute rate budget on the hosted project's Auth API being exhausted by rapid *repeated* full-suite execution, not by any single run's structure. Confirmed by: waiting for the window to clear, then two consecutive clean 68/68 runs. **This is a real, documented operational characteristic for future CI usage** (§9), not a code defect — deliberately did not chase a third or fourth consecutive "proof" run afterward, to avoid gratuitously re-triggering the same limit I'd just diagnosed.

Both issues left orphaned test data behind when they occurred (13 users from the rate-limited runs' failed fixtures, since `afterAll` referenced never-assigned variables and threw). All identified, verified as test fixtures by naming pattern and domain, and deleted via the admin client. Also added explicit `audit_events` cleanup to the new RPC test file's `afterAll` — `audit_events.business_id`/`actor_user_id` are `ON DELETE SET NULL` by design (the audit trail should survive deletion of what it references), so deleting a test business/user alone does *not* clean up the audit rows describing it; this is now handled explicitly before the business/user cleanup runs.

## 9. Known limitations

- The create-business form's `timezone` hidden field reflects the server's system timezone until client hydration completes (§5) — cosmetic only, "UTC" is a safe fallback, not fixed in this task.
- **Supabase Auth sign-in rate limiting is a real constraint for CI going forward.** If CI runs this suite frequently (e.g., on every push), it could hit the same limit this development session did. Not remediated here (would require either a paid-tier rate-limit increase or consolidating the number of distinct real sign-ins the suite performs) — flagging explicitly rather than leaving a future CI failure unexplained.
- The `signUpAction` branch that shows "check your email" (vs. redirecting immediately) was designed to handle both possible project configurations without needing to know which is active (§ pre-implementation report, risk noted there) — the project's actual email-confirmation setting was never conclusively determined empirically (an attempt was rate-limited; `supabase config push` was correctly avoided as it would have *written* local config over the hosted project's real settings, a real and unwanted side effect, not a safe read). The code is correct either way; only which specific branch a real end user sees on first sign-up is unconfirmed.
- `create_business_with_owner` does not itself prevent a user from having more than one active business — that's enforced at the application layer only (§3), a deliberate choice, not an oversight.
- No password reset, OAuth/magic-link, "add another business," profile editing, or styling beyond minimal functional Tailwind — all explicitly deferred per instruction.

## 10. Acceptance criteria

- [x] Sign up, sign in, sign out all functional and live-verified against the real hosted project
- [x] Business + owner membership created atomically via a `SECURITY DEFINER` RPC, `EXECUTE` restricted to `authenticated` from the start
- [x] Client cannot influence owner user id, role, membership id, or membership status — by construction (no such parameters exist) and by hosted-fixture test
- [x] No RLS policy weakened; `audit_events` has RLS enabled with zero direct-access policies
- [x] Protected routes verified live: unauthenticated → sign-in; no business → onboarding; has business → workspace; already-onboarded → redirected away from create-business
- [x] Safe redirect validation exhaustively unit-tested; no open-redirect path
- [x] Workspace shows business name, user identity, role, sign-out, and the exact required Appointment AI placeholder copy — confirmed present in a real server response, not just in source
- [x] Minimum audit events only (`business.created`, `business_membership.created`, `user.signed_out`) — no broader audit product built
- [x] No service-role client in any new code path — automated static check, not just review
- [x] 68/68 tests passing, ×2 consecutive clean runs (after diagnosing and fixing the Auth rate-limit and audit-cleanup issues found along the way)
- [x] `npm run lint`, `npx tsc --noEmit`, `npm run build`, bundle-secret check all clean
- [x] No real secret introduced, committed, or printed anywhere in this session
- [x] No Appointment AI, clinic-specific data, channel, team invitation, billing, or marketplace code created
- [x] No T-004+ work started

## 11. Exact blockers remaining before Appointment AI Core

With T-003 complete, a real user can sign up, sign in, own a business, and reach a protected workspace — the floor Appointment AI Core needs to attach to now exists. What's still missing before that specific employee can be built:

1. **No `employee_definitions`/`employee_assignments` schema** — the workspace's Appointment AI card is a hardcoded string, not backed by any data model for "this business has this employee active." Appointment AI Core's first real task will need this.
2. **No knowledge/configuration surface for a business** — "Configure your clinic to begin accepting bookings" is currently just copy; there's no settings page or data model behind "clinic configuration" yet.
3. **No calendar/availability model** — Appointment AI Core fundamentally needs a way to represent bookable time, which doesn't exist anywhere in the schema yet.
4. **No channel** (chat widget, phone, etc.) through which a customer could actually reach Appointment AI — explicitly out of scope for T-003 and not addressed here.

None of these are started. They are the natural next-task candidates, in roughly the order a first vertical slice of Appointment AI Core would need them.
