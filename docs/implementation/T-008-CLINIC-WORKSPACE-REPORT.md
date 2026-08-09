# T-008 — Appointment AI Clinic Workspace: Implementation Report

> **Scope:** The clinic staff operational interface — dashboard, calendar (day/week/month/agenda), appointment list with filter/search, manual booking, appointment detail drawer (activity timeline + notification status), and explicit staff-driven status actions (complete/no-show/cancel/reschedule). Built entirely on top of T-005's schema and T-006's booking engine — no duplicate booking logic. Practitioner profile fields on `resources`, a minimal `contacts` table, `patient_type`, and two new status-transition RPCs were added because implementation genuinely required them, not as new architecture. No public booking page, no practitioner-restricted portal, no real email delivery, no SMS/WhatsApp, no revenue/forecasting/AI analytics. Nothing committed or pushed.

## 1. Architecture decisions and why

**`contacts` table (new).** T-006 left "how does a confirmed appointment know who the patient is" as a known, already-documented gap (`docs/implementation/04-DATABASE-IMPLEMENTATION-PLAN.md`). Manual booking needs a real patient identity to search or create — a `crypto.randomUUID()` placeholder (what tests used) is not a real feature. Added `contacts(id, business_id, name, email, phone)` with RLS (any active member: select+insert only), and composite FKs from `appointments.contact_id` and `notification_jobs.recipient_contact_id` to `contacts(business_id, id)`. This is the same "structurally impossible cross-tenant reference" pattern already used everywhere else (T-005's `04-DATABASE-IMPLEMENTATION-PLAN.md` §composite FKs). No orphaned rows existed in the hosted dev DB before the migration (verified before applying).

**Practitioner profile fields on `resources`, not a new `practitioners` table.** `title`, `specialty`, `photo_url`, `bio` were added directly to `resources` — all nullable, all industry-agnostic in name (no `doctor_specialty` or similar). A practitioner *is* the generic `resource` with an optional richer profile; a `practitioners` table would have duplicated the resource concept the platform rule explicitly protects (`CLAUDE.md`: "Do not hard-code daycare-specific logic into the core platform" — symmetric argument against clinic-specific structural duplication).

**`resources.linked_user_id` (nullable, `on delete set null`), read by nothing yet.** This directly answers the task's explicit instruction to evaluate "the smallest safe model for linking a platform user to a practitioner resource" without triggering a role/permissions redesign. It grants no new permissions, changes no authorization check, and is forward-compatible with a future practitioner-facing portal (explicitly deferred, per the task, to a later sprint).

**`patient_type` as a real column with a check constraint**, not a free-text field — `new_patient | existing_patient`, nullable. No medical history, diagnosis, insurance, or clinical fields anywhere, per the explicit MVP boundary.

**`mark_appointment_completed` / `mark_appointment_no_show` (new RPCs).** T-006 deliberately left this out ("no background job auto-marks appointments as completed — a staff member acts", `04-BOOKING-STATE-MACHINE.md`). Both RPCs require `status = 'confirmed'` before transitioning, write `appointment_events` + `audit_events`, and are the *only* way an appointment's status becomes `completed` or `no_show` — there is no code path, cron, or trigger anywhere that infers either outcome from elapsed time. The dashboard's "requiring attention" panel is the deliberate UI surface for this rule: a confirmed appointment whose `ends_at` has passed sits there, visibly unresolved, until a person clicks a button.

**`hold_appointment_slot` extended twice** (`p_patient_type`, then `p_notes`) rather than adding new RPCs, since both are captured in the same breath as the hold itself and authenticated clients have no direct `UPDATE` grant on `appointments` (T-005's deliberate all-writes-through-RPCs design). Each extension required `drop function` before `create or replace` (Postgres treats an added parameter as a new overload, not a replacement) and a re-applied `revoke`/`grant` in the same migration.

**"Any available practitioner" reuses T-006 unchanged.** `computeAvailableSlots` already returns slots sorted by `(startsAt, resourceId)` when `resourceId` is omitted — already exactly the required determinism ("earliest slot, then stable practitioner ordering... never an AI model"). The manual booking form calls the existing `/api/appointments/availability` route with no `resourceId`, deduplicates by displayed time for the UI, and resolves the actual booked practitioner from the first matching slot in that same sorted array — no new selection logic was written.

## 2. Files changed

**Migrations** (`supabase/migrations/`, applied to hosted dev via `supabase db push`, verified via `migration list`):
- `20260802090000_extend_resources_for_practitioner_profile.sql`
- `20260802090001_add_patient_type_to_appointments.sql`
- `20260802090002_workspace_status_rpcs_and_patient_type.sql`
- `20260802090003_create_contacts.sql`
- `20260802090004_add_notes_to_hold_appointment_slot.sql`

**Booking engine** (extended, not rewritten): `lib/appointments/booking.ts` — `PatientType`, `markAppointmentCompleted`, `markAppointmentNoShow`, `holdAppointmentSlot` gains `patientType`/`notes` params.

**New workspace logic** (`lib/appointments/workspace/`): `period.ts` (date-range presets), `calendar-range.ts` (day/week/month/agenda range + grid math), `queries.ts` (`fetchAppointmentsInRange`, `fetchAppointmentDetail`), `dashboard.ts` (`computeDashboard` — KPIs, doctor performance, trend, patient split, today panel).

**New actions**: `lib/appointments/actions/manual-booking-internal.ts` (contact resolution + orchestrates existing hold/confirm), `lib/appointments/actions/workspace.ts` (thin Server Action wrappers).

**New UI** (`app/appointments/workspace/`): `layout.tsx`, `workspace-nav.tsx`, `status-badge.tsx`, `appointment-chip.tsx`, `appointment-drawer.tsx`, `dashboard-filters.tsx`, `trend-chart.tsx`, `page.tsx` (dashboard), `calendar/` (page + filters), `appointments/` (list page + filters), `new/` (manual booking page + form).

**Practitioner profile UI**: `app/appointments/resources/resource-form.tsx`, `[id]/edit/page.tsx`, `lib/appointments/actions/resources*.ts` extended for `title`/`specialty`/`photoUrl`/`bio`.

**Fix**: `app/globals.css` — `body { font-family }` was hard-overriding the configured Geist font with `Arial, Helvetica, sans-serif`, undermining the "premium SaaS" visual bar; now `var(--font-sans), Arial, Helvetica, sans-serif`.

**Tests** (all new): `workspace-period.test.ts`, `workspace-calendar-range.test.ts` (pure unit), `workspace-queries.test.ts`, `workspace-dashboard.test.ts`, `manual-booking.test.ts`, `workspace-status-actions.test.ts` (integration, real hosted Supabase).

**Regression fix**: adding the `contacts` FKs broke five existing T-006 test files that used `crypto.randomUUID()` as a stand-in `contact_id`. Added a `createTestContact` fixture (`tests/setup/fixtures.ts`) and switched every assertion expecting success to a real contact; assertions already expecting failure for an unrelated reason were left alone. Full suite reconfirmed passing after the fix.

## 3. A real bug found and fixed during live verification

Live Playwright verification against `next dev` surfaced a genuine **hydration mismatch**: `appointment-drawer.tsx`'s `formatDateTime` and `manual-booking-form.tsx`'s `formatTime` called `toLocaleString(undefined, {...})` — an ambient (ICU-default) locale. Both are `"use client"` components rendered once during SSR and again during client hydration; when the server and browser resolve `undefined` to different default locales, the two passes produce different text (`"Wed, 5 Aug, 1:30 PM"` vs. `"Wed 5 Aug, 13:30"`), which React reports as a hydration error and forces a full client-side tree regeneration — this was the direct cause of the appointment drawer silently failing to open on the first click in one verification run. Fixed by using an explicit `"en-US"` locale in both call sites (matching this codebase's English-only assumption). Re-verified clean (no console/page errors, no hydration warnings) against both `next dev` and a real `next build && next start` production server afterward. This is the same class of client/server-boundary bug T-007.1 found (`DAY_LABELS.map is not a function`) — neither `tsc`, `eslint`, nor Vitest can catch it; only a real running server plus a real browser can.

A second apparent bug (search filtering appearing not to narrow results) was investigated and found to be a **test-script artifact**, not a product bug: `document.body.textContent` includes the text of Next.js's inline RSC hydration `<script>` payloads, which retain the *pre-navigation* unfiltered data as inert serialized JSON even after the visible DOM correctly updates. Checking the actual rendered DOM (`main` element / visible `<a>` elements) confirmed the search, status, resource, and service filters all work correctly. Recorded here so a future session doesn't waste time rediscovering this.

## 4. Quality gates

- **Full test suite**: 255/255 passing (`npx vitest run`), including 44 new tests across 6 new files.
- **Lint**: clean (`npx eslint .`), including three `react-hooks/set-state-in-effect` errors in the manual booking form (React Compiler-backed lint rule flagging synchronous `setState` at the top of an effect body) — fixed by deriving the resource-choice fallback during render instead of syncing it via an effect, and wrapping the remaining reset/clear `setState` calls in `startTransition`.
- **TypeScript**: `tsc --noEmit` clean.
- **Production build**: `next build` clean, all 18 workspace/appointments routes compile as dynamic (ƒ) server-rendered routes.
- **Bundle-secret scan**: `npm run check:bundle-secrets` run with the real `SUPABASE_SERVICE_ROLE_KEY` set — **passed**, no literal secret value or server-only variable name found in client bundle output.

## 5. Live verification (dev and production)

Seeded a real demo clinic (two practitioners, two services, two contacts) against the hosted dev Supabase project via a throwaway admin script, signed in through the real `/sign-in` page with Playwright (Chromium), and drove the actual UI — not simulated:

- Dashboard: all period presets (Today/Yesterday/This week/Last week/This month/Last month/Custom), KPI cards, trend chart, practitioner performance table, today panel (requiring-attention, next appointment, doctors working today, recent activity) — all real, server-computed numbers, verified to change correctly as bookings/status-changes were made.
- Calendar: Day, Week, Month, and Agenda views — verified navigation (prev/today/next), practitioner/service filters, and correct appointment placement (including a rescheduled appointment moving to its new day in month view).
- Appointment list: search (debounced, verified via visible DOM), status/practitioner/service/date-range filters.
- Manual booking: full flow twice — once "Any available" + new patient (assignment resolved correctly, shown as "Assigned to Dr. X"), once specific practitioner + existing-patient search (found and selected a real contact) — both produced a real `confirmed` appointment with the entered note visible in the drawer.
- Appointment drawer: opened from calendar, list, and dashboard "requiring attention" links; timeline showed the real `appointment_events` sequence; notifications panel showed the real pending `confirmation` `notification_jobs` row; **Mark completed**, **Mark no-show**, **Reschedule**, and **Cancel appointment** all exercised live and correctly changed the appointment's status.
- Re-ran the same walkthrough's key surfaces (dashboard, calendar month view, list, manual booking form, drawer) against `next build && next start` — zero console/page errors, hydration fix confirmed to hold under a real production build.
- All seeded demo data (business, user, appointments) deleted afterward via the admin client; `git status` confirmed no stray files left in the repository.

## 6. What was explicitly deferred (per this task's own scope)

Public booking page, practitioner-restricted portal, real email/SMS/WhatsApp delivery, revenue analytics, forecasting, AI recommendations, cross-clinic benchmarking, downloadable reports, automated performance scoring. `resources.linked_user_id` exists but is read by nothing — the practitioner portal that would use it is future work, as instructed.

## 7. Honest notes

- Utilisation % in the practitioner performance table uses UTC day-of-week for `availability_rules` matching — a documented simplification (same as T-006's own comment on this), acceptable because utilisation is explicitly framed as secondary ("where it can be calculated reliably") and never feeds a booking decision.
- The reschedule control in the drawer is a plain datetime input, not a live-availability picker — the booking RPC's own exclusion constraint still makes an invalid reschedule fail safely as `slot_conflict` rather than silently double-booking; a richer picker is straightforward future work if staff find the plain input insufficient in practice.
