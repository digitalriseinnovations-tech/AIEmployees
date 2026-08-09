# T-009 — Public Patient Booking Portal: Implementation Report

> **Scope:** A public, unauthenticated booking experience at `/book/{clinic-slug}` — clinic profile display, service/practitioner/patient-type selection, real availability from the existing booking engine, hold-then-confirm booking, a professional confirmation screen, real transactional email (confirmation + secure reschedule/cancel links via Resend), and a token-authenticated `/book/{slug}/manage/{appointmentId}` page for self-serve reschedule/cancel. Built entirely on T-005's schema, T-006's booking engine, T-007's configuration, and T-008's workspace — no second booking system. Nothing committed or pushed.

## 1. The core architectural decision: no new RLS grants to `anon`

Every table this portal reads or writes (`businesses`, `locations`, `services`, `resources`, `resource_services`, `availability_rules`, `appointments`, `contacts`) has RLS scoped to `authenticated` + business membership, and `anon` has **zero grants anywhere** in this codebase — confirmed by grepping every `create policy`/`grant` statement across all prior migrations before writing any code for this task.

Rather than adding new `anon`-scoped RLS policies (which would mean getting seven policies' row-filters exactly right, forever, as the single line of defense), this task keeps that "anon has zero grants" invariant **fully intact** and instead routes 100% of the public surface through server-only Next.js code using the service-role admin client (`lib/supabase/admin.ts`):

- **Reads** (`lib/appointments/public-booking-queries.ts`): `fetchPublicClinicConfig(admin, slug)` resolves the business by slug, requires `status = 'active'`, and selects only explicit, public-safe columns — never `select *`, never another business's rows (verified by a dedicated tenant-isolation test).
- **Availability**: the existing `computeAvailableSlots` (`lib/appointments/availability.ts`) is reused **completely unmodified**, just called with the admin client instead of an authenticated user's client. It already returns only `{resourceId, startsAt, endsAt}` — raw `appointments` rows (other patients' data) are never exposed to the browser regardless of which client computed them.
- **Writes**: five new SECURITY DEFINER RPCs (below), with `EXECUTE` revoked from `public`, `anon`, **and** `authenticated` — callable only via the service-role connection, which itself is never sent to the browser (`lib/supabase/admin.ts`'s own `typeof window` guard, plus the existing bundle-secret scan, extended in this task to also check `RESEND_API_KEY`).

This means the trust boundary for "which business's data can this request touch" lives in one reviewable place — TypeScript server code that resolves `businessId` once, from a validated slug or a validated token — rather than being spread across new SQL policies.

## 2. New RPCs — same booking engine, a different authorization gate

`public_hold_appointment_slot`, `public_confirm_appointment_hold`, `public_request_appointment_reschedule`, `public_cancel_appointment_slot`, and `public_get_appointment_by_token` (all in `supabase/migrations/20260806100002_public_booking_rpcs.sql`, notes-on-confirm added in `...100004`) are **not** a second booking system: same `appointments`/`appointment_events`/`notification_jobs` tables, same `appointments_no_overlapping_bookings` exclusion constraint, same held→confirmed→cancelled state machine as T-006/T-008's staff-facing RPCs. The only thing that differs is authorization:

- Staff RPCs check `is_business_member(business_id, ['active'])` — always false for an anonymous caller (`auth.uid()` is null).
- Public RPCs check **"the business is active"** (to hold) or **"the caller presents the exact `access_token` minted at hold time"** (to reschedule/cancel/read) — there is no session to check instead.

**`appointments.access_token`** (new column, `supabase/migrations/20260806100001`) is a `gen_random_bytes(24)`-derived opaque string, minted once at hold time, null for staff-created appointments (which are managed via the authenticated Clinic Workspace instead). It is the entire mechanism behind "secure reschedule link" / "secure cancellation link" — no accounts, no login, per this task's explicit requirement.

**Contact resolution has no search/browse path.** Unlike the staff workspace's manual-booking flow (which lets staff search existing patients), the public confirm RPC resolves a contact by an **exact, case-insensitive email match within the business** only — creating one if none exists. A public visitor can never enumerate or browse another patient's contact record; "existing patient" is self-declared (`patient_type`), not a lookup.

**Verified live** after every migration, the same way T-005 through T-008 did: a throwaway anon-client probe confirmed all five new RPCs return `42501 permission denied`, then the same calls via the admin client reached real validation logic (`P0001 Unknown or inactive clinic`), never a permission error — proving the grants are exactly as intended.

## 3. New schema (all additive, nullable)

- `businesses.logo_url`, `businesses.description` — clinic identity shown on the public page. Editable at `/appointments/public-page` (new config page), via a new `update_business_profile` RPC (`businesses` has had **no** table-level UPDATE grant since T-001, by design — this is that RPC, owner/admin-only).
- `locations.phone` — editable on the existing location form.
- `appointments.access_token` — see above.
- **No new "business hours" table.** No such clinic-level concept exists anywhere (hours only ever existed per-resource, in `availability_rules`). Rather than inventing a second, independently-editable hours field that could drift from what practitioners are actually scheduled for, `deriveBusinessHours()` computes a real, honest summary — earliest open / latest close per day of week, unioned across active resources — directly from the same rows the booking engine itself uses.

## 4. Real transactional email (Resend)

Nothing in this repository sent email before this task — `notification_jobs` was an outbox-only record with no delivery worker (confirmed by grepping for any email SDK/provider reference: zero matches). Per `docs/20-Decisions.md`'s already-ratified choice, this task builds the real Resend integration:

- `lib/notifications/email.ts` — a thin `fetch`-based client (no SDK dependency, matching this codebase's minimal-dependency discipline), never throws, resolves `{ok:false, reason}` for every failure mode including "not configured."
- `lib/notifications/templates.ts` — confirmation/reschedule/cancellation HTML+text templates.
- `lib/notifications/dispatch.ts` — `dispatchNotification()`: the one place `notification_jobs.status` ever moves off `'pending'`. Called **synchronously**, right after each public write RPC succeeds (looked up by the exact `correlation_id` that RPC call returned, never a "most recent pending" guess) — an immediate send attempt in the same request, not a queue/cron worker. That's the correct MVP model for transactional confirmation/reschedule/cancellation email; a real background dispatcher only becomes necessary for scheduled reminders, which this task explicitly does not build.
- `lib/env.ts` gained a lazily-validated `RESEND_API_KEY`/`RESEND_FROM_EMAIL` schema — the public booking flow itself never fails because email isn't configured; only the send step degrades honestly to `status='failed'` with a real reason, never a fabricated `'sent'`.

**Live-verified, not just unit-tested with mocks**: the user supplied a real `RESEND_API_KEY`. A full booking through the actual running app (hold → confirm → dispatch → real Resend HTTP call) produced `notification_jobs.status = 'sent'` with a real `sent_at` timestamp when sent to the account's verified address. Sends to arbitrary test addresses correctly show `status = 'failed'` with the honest reason (`resend_http_403: ...You can only send testing emails to your own email address... verify a domain`) — this is Resend's own sandbox restriction on an unverified sending domain, not a defect; a real clinic would verify their sending domain in Resend before going live, exactly like any transactional-email integration.

## 5. Files changed

**Migrations**: `20260806100000` (business/location profile columns), `20260806100001` (access_token), `20260806100002` (public RPCs), `20260806100003` (update_business_profile RPC), `20260806100004` (notes param on public confirm).

**New lib**: `lib/appointments/public-booking.ts`, `lib/appointments/public-booking-queries.ts`, `lib/appointments/actions/public-booking.ts` (the `"use server"` entry points — every export here is reachable with zero session), `lib/notifications/{email,templates,dispatch}.ts`.

**New UI**: `app/book/[slug]/{page,booking-flow}.tsx`, `app/book/[slug]/manage/[appointmentId]/{page,manage-form}.tsx`, `app/appointments/public-page/{page,business-profile-form}.tsx`.

**Extended**: `lib/appointments/actions/location{,-internal}.ts` and its form (added `phone`), `app/appointments/page.tsx` (nav link), `lib/env.ts`, `scripts/check-no-secrets-in-bundle.mjs` (now also checks `RESEND_API_KEY`).

**Test infra**: `vitest.config.ts` gained a `server-only` → no-op alias (the real package throws outside Next.js's `react-server` condition, which Vitest doesn't set up; the real guard still ships in the actual build — this only affects the test runner).

## 6. A UI bug found and fixed during live verification

The manage-booking page's cancel action correctly cancelled the appointment server-side, but `mode` state never reset to `"view"` after a successful cancel — the abandoned "Confirm cancellation" form stayed on screen underneath the now-correct "Cancelled" status until a manual navigation. Fixed by adding `setMode("view")` alongside `router.refresh()`, mirroring how the (already-correct) reschedule success path behaved. Re-verified live via Playwright with a real cancel through the running app.

## 7. Quality gates

- **Tests**: 285/285 passing (30 new: 14 RPC integration tests covering every scenario this task listed by name — successful booking, unavailable slot, invalid clinic, cancelled-then-rebooked slot, any-available, specific practitioner, new/existing patient with contact dedup, tenant isolation, duplicate-confirm and concurrent-hold race — plus 7 clinic-config/business-hours tests, 5 email-client tests, 4 notification-dispatch tests).
- **Lint**: clean, including one `react-hooks/set-state-in-effect` fix in the booking flow (same React Compiler rule T-008 hit — fixed the same way, moving the loading-state reset inside the `startTransition` callback).
- **TypeScript / production build**: both clean; `/book/[slug]` and `/book/[slug]/manage/[appointmentId]` compile as dynamic server routes.
- **Bundle-secret scan**: passed with both real secret values set — no `SUPABASE_SERVICE_ROLE_KEY` or `RESEND_API_KEY` (literal or by name) anywhere in client bundle output.

## 8. Live verification (dev and production)

Seeded a real demo clinic (Riverside Family Clinic — two services, two practitioners, weekday hours, logo-less/description/address/phone) and drove the entire flow through a real Chromium browser at a mobile viewport (420×900, per the mobile-first requirement):

- Landing page: business name, description, address, phone, and derived weekly hours all rendered from real data.
- Full booking flow: service → "Any available" practitioner → new-patient toggle → live availability (real slots from `computeAvailableSlots`) → hold on slot click → contact form → confirm — produced a real `confirmed` appointment with a professional confirmation screen (practitioner, service, clinic, date/time, an 8-character reference derived from the appointment id).
- Manage page via the emailed/on-screen secure link: reschedule (picked a new real slot, appointment moved) and cancel (with reason) both exercised live and correctly updated status.
- An invalid clinic slug rendered the same generic "not available" message a suspended clinic would (no enumeration signal).
- Re-ran the same flow against a clean `next build && next start` production server — zero console/page errors in either mode.
- All seeded demo data deleted afterward via the admin client; `git status` confirmed no stray files.

## 9. Explicitly out of scope (per this task)

Reminder automation (only confirmation/reschedule/cancellation are sent), SMS/WhatsApp channels, payment, waitlist, group booking, patient accounts/login. The practitioner-facing portal remains deferred, as in T-008 — `resources.linked_user_id` still exists but is read by nothing.
