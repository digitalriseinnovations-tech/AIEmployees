# T-007 — Clinic Configuration UI: Implementation Report

> **Scope:** Location, services, resources, resource-to-service capability mapping, weekly availability, a real server-computed activation-gate status, and (via T-007.1) full authenticated live browser verification of all of it. No public booking page, clinic appointment workspace, notifications, AI conversations, billing, analytics, or integrations. Nothing committed or pushed.

## 0. T-007.1 summary — sign-in blocker diagnosed, fixed, and fully re-verified

T-007's original submission reported the authenticated live walkthrough as blocked by `Error: Connection closed` inside the sign-in Server Action. A dedicated diagnosis sprint (T-007.1) found:

- **Root cause: not an application bug.** The error was an artifact of the *diagnostic method* — a hand-reconstructed curl replica of Next.js's internal, undocumented Server Actions multipart wire protocol (the same technique used successfully in T-003, evidently no longer exact for this Next.js version). A real browser, driven via Playwright, signs in successfully on the **first attempt**, in both `next dev` (Turbopack) and `next build && next start` (production).
- **A real, separate bug was found and fixed during the live walkthrough itself** (not the sign-in flow): the availability page crashed with `DAY_LABELS.map is not a function`, caused by exporting a plain array from a `"use client"` module and importing it into a Server Component. See §1 for the fix.
- **Full 16-step owner + member walkthrough now passes, live, twice** — once against `next dev`, once against `next build && next start` — with zero test-user/business data left behind afterward. See §13.

## 1. Root cause

Two independent findings, not one:

1. **Sign-in "Connection closed" — diagnostic-method artifact.** `app/sign-in/sign-in-form.tsx` → `lib/auth/actions.ts`'s `signInAction` → `lib/supabase/server.ts`'s `createClient()` → `@supabase/ssr`'s `createServerClient().auth.signInWithPassword()` is, and always was, correct. Proven by: (a) a direct `@supabase/supabase-js` sign-in against the same project/credentials, bypassing Next.js, succeeds instantly; (b) a **real Chromium browser** (Playwright, not curl) submitting the actual `/sign-in` HTML form succeeds instantly, in both dev and production mode, on every attempt. No code in `lib/auth/`, `lib/supabase/`, `proxy.ts`, or `lib/supabase/proxy.ts` needed to change.
2. **`DAY_LABELS.map is not a function` — a real bug**, found only once live browser testing actually reached the availability page (impossible to catch via curl, since that page requires an authenticated session and JS module evaluation). `app/appointments/availability/availability-form.tsx` (a `"use client"` component) defined `const DAY_LABELS = [...]` and re-exported it (`export { DAY_LABELS }`) for `app/appointments/availability/page.tsx` (a Server Component) to import. Next.js's RSC bundler treats every export of a `"use client"` module as a client-reference proxy for cross-boundary serialization — a plain array survives that as something that is not the same array on the server side, so `.map()` on it throws. `tsc`, `eslint`, and Vitest all pass cleanly regardless, since none of them execute the real RSC client/server boundary — only `next build`'s bundler and a real running server surface it.

## 2. Files changed (T-007.1 only)

- `lib/appointments/day-labels.ts` (new) — `DAY_LABELS` moved here, a plain module with no `"use client"` directive.
- `app/appointments/availability/availability-form.tsx` — removed the local `DAY_LABELS` definition and its re-export; imports it from the new shared module instead.
- `app/appointments/availability/page.tsx` — imports `DAY_LABELS` from the new shared module instead of from the client component file.

Audited every other `"use client"` file under `app/appointments/` for the same pattern (a plain-value export, not a component) — none found; `DAY_LABELS` was the only instance.

## 3. Exact fix

Moved the constant out of the client boundary entirely:

```ts
// lib/appointments/day-labels.ts (new, no "use client")
export const DAY_LABELS = ["Sunday", "Monday", ..., "Saturday"];
```

Both the Server Component (`availability/page.tsx`) and the Client Component (`availability-form.tsx`) now import it from this shared, boundary-free module. This is the smallest possible correction: no rewrite of the availability editor, no change to any Server Action, no change to authentication.

## 4. Dev-mode verification

`next dev` (Turbopack), full 16-step owner+member walkthrough via Playwright: **PASS, all 30 assertions**, on the first run after the fix (a run before the fix reproduced the exact `DAY_LABELS.map is not a function` crash live, confirming the bug was real and the fix addressed it).

## 5. Production-mode verification

`next build` (clean, no errors) → `next start` → same 16-step owner+member walkthrough via Playwright against the production server: **PASS, all 30 assertions.**

## 6. Owner walkthrough result

All of the following were done through the real `/sign-in` page, in a real browser, against the hosted dev Supabase project — not simulated:

1. Signed in as a controlled clinic owner account through `/sign-in` — succeeded, landed on `/`.
2. Refreshed the browser — session persisted, still on `/`, not bounced to sign-in.
3. Opened `/appointments` — initial status genuinely read "Configuring".
4. Created the clinic location ("Main Street Clinic", timezone `America/Toronto`) — save confirmed in UI.
5. Created a service ("Initial Consultation", 45 minutes) — appeared in the services list.
6. Created a resource ("Dr. Rivera", type `person`) — redirected to its edit page.
7. Connected the resource to the service via the capability checkbox — persisted.
8. Added a weekly availability range (Monday 09:00–17:00) — appeared in the day-grouped list.
9. Status changed from **Configuring to Ready**, both on `/appointments` and on the workspace home page `/`.
10. Refreshed the browser and re-navigated to each config page — location, service, and resource (shown as connected) all still present.
11. Signed out through the real "Sign out" button — redirected to `/sign-in`.

**Result: PASS**, every step, twice (dev and production).

## 7. Member walkthrough result

1. Signed in as a separate, controlled `member`-role account through `/sign-in` — succeeded, workspace correctly showed "Role: member".
2. Opened the location and services config pages — the clinic's real configured data (name, timezone, service) was visible.
3. Confirmed mutation controls are genuinely **absent**, not just visually hidden: no "Add service" link, no "Deactivate" buttons anywhere, and the location page rendered its explicit read-only `<dl>` fallback instead of the edit form.
4. **Attempted a direct mutation** by navigating straight to `/appointments/services/new` (bypassing the UI entirely, typing the URL) — the server-side role check (`canEditConfiguration` in the page component, backed by `requireTenantContextInternal(..., {allowedRoles: ["owner","admin"]})` in every Server Action) redirected the request straight back to `/appointments/services`; no create-service form was ever reachable.

**Result: PASS**, both dev and production. (This live check is in addition to, not a replacement for, the 9 dedicated `member`-role-rejection unit tests already in the suite — see §12 of the original report below.)

## 8. Persistence result

Confirmed twice independently: once via the automated test suite (`config-location.test.ts` etc., which re-fetch after every mutation), and once live via full browser refreshes mid-walkthrough (§6, step 10) — all configured data (location, service, resource, connection, availability range) survived a real page reload.

## 9. Role-restriction result

Confirmed at three independent layers, live and in tests: (a) UI rendering — member sees read-only views, no edit affordances; (b) Server Action authorization — every mutating action re-checks `owner`/`admin` server-side before touching the database; (c) direct-URL-navigation attempt — a member cannot reach a mutation-only route at all, server-redirected away. RLS (proven in T-005) remains the final backstop under all three.

## 10. Test and quality results

- **Full suite: 197/197 passing (23 files)** — unchanged from before T-007.1's fix (the fix touched only client/server module boundaries, no logic the existing 41 config tests exercise differently).
- Lint: clean.
- `npx tsc --noEmit`: clean.
- `npm run build`: succeeds, all 19 routes compiled (including the 9 new Appointment AI pages).
- Bundle-secret check: passed.
- No authentication regression: `tests/tenancy/*`, `tests/auth/*`, and `tests/onboarding/*` all still pass unchanged.

## 11. Remaining risk

- The live-walkthrough tooling itself (a Playwright script driven via a temporary, non-persisted `npm install --no-save playwright`, cleaned up afterward — see §17) is not part of the committed test suite; it was a diagnostic instrument for this sprint, not a new CI dependency. A real, checked-in E2E suite (Playwright or similar, properly added as a dependency) remains a reasonable future investment given how effective it was at catching the `DAY_LABELS` bug that unit tests structurally cannot see — worth raising for T-008 or later, not decided here.
- No other scope changed: no Clinic Workspace, no public booking UI, no new Appointment AI feature, no authentication redesign, no new auth provider, no service-role client use in the fix. Confirmed by diff (§17 below): only 3 files touched, all directly related to the `DAY_LABELS` bug.

## 12. Original T-007 report (unchanged), items 1–12 and 14–16

### 1. Pages and components created

| Route | Purpose |
|---|---|
| `app/appointments/page.tsx` | Overview: real readiness status + checklist, links to the four config areas. |
| `app/appointments/location/page.tsx` + `location-form.tsx` | Single-location create/edit form. |
| `app/appointments/services/page.tsx` + `service-form.tsx` | Services list (with deactivate/reactivate) + `new/page.tsx` + `[id]/edit/page.tsx`. |
| `app/appointments/resources/page.tsx` + `resource-form.tsx` | Resources list (with deactivate/reactivate) + `new/page.tsx` + `[id]/edit/page.tsx` (includes the capability checklist) + `capability-checkbox.tsx` (client component). |
| `app/appointments/availability/page.tsx` + `availability-form.tsx` | Per-resource weekly hours editor (resource selector via query param, add/remove ranges, grouped by day). |
| `app/page.tsx` (edited) | Static "Status: Ready" placeholder replaced with the real activation-gate status and a link into `/appointments`. |

### 2. Server Actions created

Each domain is split into a thin `"use server"` wrapper (resolves the real user/business from the session, calls the internal function, revalidates) plus an `-internal.ts` module (the actual validation/authorization/persistence logic, client-injected) — the same DI pattern `lib/auth/tenant-context.ts`/`tenant-context-internal.ts` already established, adopted here specifically so this logic is testable under Vitest (which cannot execute `next/headers`).

- `lib/appointments/actions/location.ts` / `location-internal.ts` — `upsertLocationAction`.
- `lib/appointments/actions/services.ts` / `services-internal.ts` — `upsertServiceAction`, `setServiceActiveAction`.
- `lib/appointments/actions/resources.ts` / `resources-internal.ts` — `upsertResourceAction`, `setResourceActiveAction`, `setResourceServiceCapabilityAction`.
- `lib/appointments/actions/availability.ts` / `availability-internal.ts` — `addAvailabilityRuleAction`, `removeAvailabilityRuleAction`.
- `lib/appointments/readiness.ts` — `computeAppointmentReadiness()`, the single reusable activation-gate calculation.
- `lib/appointments/timezones.ts` — real IANA timezone list + validator, sourced from `Intl.supportedValuesOf`.
- `lib/appointments/context.ts` — `resolveActiveBusinessOrRedirect()`, the one tenant-resolution path every page uses.
- `lib/appointments/day-labels.ts` — added by T-007.1, see §1–§3 above.

### 3. Validation rules implemented

- **Location:** non-empty name; timezone must pass `Intl.DateTimeFormat` construction (a real IANA zone) — an empty or invalid value is rejected outright, never silently defaulted.
- **Services:** non-empty name; `duration_minutes > 0`; `buffer_before_minutes >= 0`; `buffer_after_minutes >= 0`. No price/category/description/intake fields — not in the approved schema.
- **Resources:** non-empty name; `resource_type` restricted to `person` | `asset` (the approved enum) — no clinic-specific column.
- **Availability:** valid `HH:MM` time format; `end_time > start_time` (rejects overnight/zero-length ranges before ever reaching the database's own check constraint); **overlap rejected at the application layer** (fetches existing same-resource/same-day rules and checks interval overlap — the database only rejects *exact* duplicates via its unique constraint, not partial overlaps); multiple non-overlapping ranges on the same day (a split shift) remain fully supported.

### 4. Tenant-context strategy

Exactly one mechanism, reused everywhere: `requireUser()` → `listAccessibleBusinesses()` → first result — the identical pattern `app/page.tsx` established in T-003. **No second tenant-selection mechanism was introduced.** `business_id` is never read from form data, ever — every Server Action resolves it server-side from the caller's own session before doing anything. Row-scoped mutations (edit location, deactivate a service/resource, add/remove an availability rule) additionally filter the actual database write with `.eq("business_id", <server-resolved id>)`, so a client-supplied row id belonging to another business matches zero rows rather than ever touching that business's data — verified directly by test.

### 5. Role-aware behavior

Every mutating Server Action calls `requireTenantContextInternal(businessId, supabase, {allowedRoles: ["owner","admin"]})` — a fresh, server-side re-check on every call, never trusting a role value from an earlier request. The UI additionally hides/disables editing controls for `member` (read-only fallback rendering in `LocationForm`; edit links and deactivate buttons omitted entirely from the services/resources lists and the availability editor). Verified at three layers — see §9 above.

### 6. Location and timezone behavior

Single location per business, enforced two ways: the UI only ever shows one location, and `upsertLocationInternal` **auto-detects an existing location and updates it** even if the caller doesn't supply its id — found during testing and fixed so the "one location" MVP invariant holds at the data layer, not just by convention. Timezone is a required, explicit `<select>` populated from `Intl.supportedValuesOf("timeZone")` (the real IANA list) — there is no browser-timezone auto-fill anywhere in this flow, and an empty/invalid value is rejected, never defaulted.

### 7. Service configuration behavior

Create and edit share one form component. List view shows duration, buffers, and active/inactive state, with deactivate/reactivate available to owner/admin. No hard delete (§11).

### 8. Resource and capability behavior

Create-then-redirect-to-edit flow (matching `createBusinessAction`'s existing post-success redirect pattern) so connecting a new resource to a service is the obvious next step. The capability checklist on the edit page lists every active service as a checkbox; toggling calls `setResourceServiceCapabilityAction` directly (a client component using `useTransition` + `router.refresh()`, not a full-page form submit) and re-verifies **both** the resource and the service belong to the caller's own business before writing the link — proven to reject a cross-business mapping attempt even when the resource genuinely belongs to the caller.

### 9. Availability editor behavior

Simple, not a calendar: a resource selector, a day-grouped list of existing ranges with a "Remove" action per range, and one add-range form (day, start time, end time). Times are entered and displayed as plain `HH:MM` — the location's timezone is what gives them meaning (per `docs/appointment-ai/05-AVAILABILITY-ENGINE.md`, unchanged from T-006). No drag-and-drop, no grid.

### 10. Exact activation-gate logic

`computeAppointmentReadiness()` (used by both `app/appointments/page.tsx` and `app/page.tsx` — the only two callers, never computed independently a third time) returns `status: "ready"` only when **all** of the following hold simultaneously:

1. At least one `is_active = true` location exists.
2. At least one `is_active = true` service exists.
3. At least one `is_active = true` resource exists.
4. At least one `resource_services` row exists where **both** the linked resource and the linked service are currently active (an inactive resource or service on either side of the link does not count).
5. At least one `availability_rules` row exists whose resource is a "bookable" resource per #4 (active **and** capability-mapped) — an availability rule belonging to an inactive or unconnected resource does not count.

Otherwise `status: "configuring"`, with a per-requirement boolean checklist returned alongside so the UI can show exactly what's missing. Verified by 6 tests walking through every intermediate state, and now also confirmed live (§6, step 9).

### 11. Destructive-action / deactivation decisions

Inspected before implementing anything destructive: `locations`, `services`, and `resources` all carry `ON DELETE RESTRICT` foreign keys from dependent rows (per T-005's schema) — the schema does not safely support deleting any of them once referenced. **Decision: deactivate only, never delete**, for all three. `resource_services` (capability links) and `availability_rules` (time ranges) are the opposite case — both are documented in `docs/appointment-ai/03-DATA-MODEL.md` as safe to hard-delete (a link or a time range carries no historical weight of its own), so unlinking a service and removing an availability range are real deletes. No cascading deletion was added anywhere.

### 12. Automated test results

**41 tests, 5 files, all passing** (plus the full existing suite, zero regressions):

- `tests/appointments/config-location.test.ts` (8) — create, persistence-after-refetch, empty-name rejection, invalid-timezone rejection, no-silent-timezone-default, member-cannot-mutate, cross-business row-id targeting fails, and the auto-detect-existing-location fix.
- `tests/appointments/config-services.test.ts` (9) — create, persistence, no-location guard, invalid duration/buffer rejection, empty-name rejection, member-cannot-mutate, deactivate/reactivate round-trip, member-cannot-deactivate, cross-business deactivation attempt fails.
- `tests/appointments/config-resources.test.ts` (8) — create, invalid-type rejection, member-cannot-mutate, capability link/unlink persistence, **cross-business capability mapping rejected**, member-cannot-map, deactivate/reactivate, cross-business deactivation fails.
- `tests/appointments/config-availability.test.ts` (10) — valid range, non-overlapping split shift allowed, overlapping range rejected, exact duplicate rejected, overnight/zero-length rejected, unknown-resource rejected, member-cannot-add, cross-business resource targeting fails, remove-and-refetch, member-cannot-remove.
- `tests/appointments/readiness.test.ts` (6) — configuring-with-nothing, configuring-with-unconnected-rows, configuring-with-capability-but-no-availability, configuring-with-availability-on-a-non-bookable-resource, configuring-with-availability-on-an-inactive-resource, ready-only-when-complete.

**Full suite: 197/197 passing (23 files).**

### 14. Accessibility and mobile checks performed

Basic: every form field has an associated `<label>`, buttons have real text content (no icon-only controls), error messages use `role="alert"`, layout uses reflowing flex/stack patterns with `max-w-lg`/`max-w-2xl` containers. **Not done:** a real screen-reader pass or a real mobile-device/viewport click-through — unaffected by T-007.1's fix, still an honest gap.

### 15. Deviations from the approved blueprint

1. **`upsertLocationInternal` hardened beyond the original plan**: auto-detects an already-existing location when no `locationId` is supplied, updating it instead of inserting a duplicate.
2. **A real Next.js build-time bug found and fixed** (T-007, before T-007.1): `export type { X }` re-exports inside a `"use server"` file break `next build` even though `tsc`/`eslint`/Vitest all pass. Fixed by importing `*ActionResult` types from the `-internal.ts` modules instead of the `"use server"` files.
3. **A real Next.js RSC-boundary bug found and fixed (T-007.1)**: see §1–§3 above.
4. **Live authenticated verification, originally incomplete, is now complete** — T-007.1 closes the gap T-007 originally reported.

### 16. Risks remaining for T-008

- The Clinic Workspace (appointments list, timeline, manual booking UI) — deliberately excluded from T-007 — is the natural next slice and can now be built on a real, working, **live-verified** configuration surface.
- No `roles`/`permissions` UI exists yet for inviting a second `member`/`admin` — today's role tests and the live walkthrough both rely on directly-provisioned `business_memberships` rows via the admin client, not a real "invite a teammate" flow (out of scope for every task so far).
- Consider adding a real, checked-in E2E test layer (§11) given how effective live browser testing proved at catching a bug unit tests structurally cannot see.

## 17. Git status and diff summary

Branch `feat/t005-appointment-ai-foundation`. Nothing committed or pushed. `package.json`/`package-lock.json` unchanged (Playwright was installed with `--no-save` for diagnosis only, then removed).

```
 M app/page.tsx
?? app/appointments/                          (9 pages + 5 client components)
?? lib/appointments/actions/                  (4 domains × {action, action-internal} = 8 files)
?? lib/appointments/context.ts
?? lib/appointments/day-labels.ts             (T-007.1 fix)
?? lib/appointments/readiness.ts
?? lib/appointments/timezones.ts
?? tests/appointments/config-availability.test.ts
?? tests/appointments/config-location.test.ts
?? tests/appointments/config-resources.test.ts
?? tests/appointments/config-services.test.ts
?? tests/appointments/readiness.test.ts
?? docs/implementation/T-007-CLINIC-CONFIGURATION-REPORT.md
```
