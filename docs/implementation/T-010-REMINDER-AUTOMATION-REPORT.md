# T-010 — Reminder & Operational Automation Report

**Status: implementation and verification complete. Not committed, not pushed (per this task's explicit instruction).**

Scope discipline maintained throughout: no new platform, no Marketplace, no Billing, no new AI Employee. Every change below either completes Appointment AI's operational automation layer or improves an existing surface (Owner Dashboard, Clinic Workspace, resource configuration) that already existed from T-005–T-009.

---

## 1. Reminder architecture

**Design principle: reminders are computed fresh on every worker run, never pre-scheduled.** `lib/appointments/reminders.ts`'s `computeDueReminders` re-derives, from the current state of `appointments`, which (appointment, reminder-type) pairs are due *right now* — it never writes a "send this reminder at 2pm Tuesday" row at booking time. This single design choice is what makes both of this sprint's hard requirements true with zero special-case code:

- **Cancellation cancels future reminders "for free"**: `computeDueReminders` only considers `status = 'confirmed'` appointments. The moment an appointment is cancelled, it silently stops being considered, forever, on every subsequent run. No cancellation hook, no explicit "delete pending reminder jobs" step exists or is needed.
- **Reschedule updates reminder timing "for free"**: a reminder is only treated as "already handled" if its `notification_jobs` row was created *at or after* the appointment's own `updated_at`. Postgres's existing `set_updated_at` trigger (T-005) bumps `updated_at` on every write, including a reschedule's final `UPDATE`. So a reminder already sent for the *old* time stops counting the instant the reschedule commits, and a fresh reminder becomes eligible for the *new* time — with no reschedule-specific branch anywhere in the reminder engine.

**Due windows** (checked 2h-window first, so a same-day last-minute booking only ever gets one reminder, never both back-to-back):

| Type | Window (hours before start) |
|---|---|
| `reminder_2h` | `0 < h ≤ 2` |
| `reminder_24h` | `2 < h ≤ 24` |

**Idempotency**: `runReminderWorker` (the full cron-invoked unit: create due reminders → dispatch each → sweep-retry previously-failed ones) can run any number of times, back-to-back or overlapping by any margin short of a genuine concurrent race, without ever creating a duplicate reminder for a still-current appointment time — proven by a dedicated test (`tests/appointments/reminders.test.ts`) that runs the worker twice for the same appointment and asserts exactly one `notification_jobs` row exists.

**Retry semantics** (`lib/notifications/dispatch.ts`, rewritten this sprint): a failed send increments `attempt_count` and stays `'pending'` (retryable) unless `attempt_count` has reached `MAX_ATTEMPTS = 5`, at which point it becomes permanently `'failed'` and is never picked up again. `retryPendingNotifications` sweeps every business-wide `'pending'` job with `attempt_count > 0` (i.e. already attempted at least once, as opposed to a brand-new job about to get its first synchronous attempt). Both behaviors are **live-verified**, not just unit-tested — see §10.

**Correlation IDs and provider message IDs**: every `notification_jobs` row already carried a `correlation_id` since T-006. This sprint found and fixed a real gap: `sendEmail` (`lib/notifications/email.ts`) has always returned a real Resend message ID on success, but `dispatchNotification` was discarding it — nothing was ever stored. Fixed by adding `notification_jobs.provider_message_id` (migration `20260811090001_add_provider_message_id_to_notification_jobs.sql`) and writing it on every successful send.

**Cron route**: `app/api/cron/reminders/route.ts`, a `GET` handler gated by `Authorization: Bearer <CRON_SECRET>` (matching Vercel Cron's zero-config convention), calling `runReminderWorker(createAdminClient(), ...)`. Wrong or missing secret → `401`; misconfigured env → `503`; never leaks a raw exception. Live-verified in both dev and production mode (§10), including that an unauthorized request is correctly rejected.

---

## 2. Practitioner experience

New "My Schedule" tab, visible only to a signed-in user whose `resources.linked_user_id` (dormant since T-008) points at them — resolved once in `app/appointments/workspace/layout.tsx` via the new `fetchLinkedResource`, and threaded into `WorkspaceNav` as a boolean, not a role check. Linking a practitioner's platform account to their resource row is now a real, working feature (previously the column existed but nothing could populate it) — a "Team member account" picker on the resource form, powered by the narrow, role-gated `list_business_members_for_linking` RPC (`profiles` has no cross-member read grant, so this couldn't be a plain query).

`lib/appointments/workspace/practitioner-queries.ts`'s `fetchPractitionerSchedule` reuses the one shared appointment-reading function (`fetchAppointmentsInRange`, same one every other workspace surface uses) and layers on:

- **today** / **upcoming** / **nextAppointment** splits
- **countdown** — a client-side ticking component (30s interval), not server-computed staleness
- **new-patient / existing-patient badges** — the existing `patient_type` field, surfaced here for the practitioner
- **rescheduled badge** — `wasRescheduled`, from a real `appointment_events` lookup (`event_type = 'appointment.rescheduled'`)
- **late-arrival indicator** — `isLate`: `status === 'confirmed' && endsAt < now`, i.e. an appointment that ran past its scheduled end with no real outcome (completed/no-show) set yet. Never inferred as "completed" just because time passed — the same "no auto-completion from the clock" rule the T-008 dashboard already established.
- **recentCancellations** — a dedicated lookup (a cancelled appointment's time could be anywhere, so it can't rely on the forward-looking date window)

"No receptionist should need to manually remind practitioners" is satisfied by the countdown + next-patient + badges being visible the moment the practitioner opens their own schedule — no separate notification step for staff.

---

## 3. Dashboard improvements

`lib/appointments/workspace/dashboard.ts`'s `computeDashboard` gained a new `insights: DashboardInsights` field (all previously-existing fields — KPIs, doctor performance, trend, patient split, today panel — are unchanged). Every insight is computed from real rows, live-verified against real data (§10), never a fixed or fabricated number:

| Insight | How it's computed |
|---|---|
| `conversionRate` | real outcomes (`REAL_BOOKING_STATUSES`) ÷ every booking *attempt* in the period (any status, including a hold that was never confirmed) — distinct from `kpis.completionRate`, which only looks at real bookings' own eventual status |
| `upcomingCount` | confirmed appointments still in the future relative to `now` |
| `averageAppointmentsPerPractitioner` | total real appointments ÷ number of practitioners with any activity |
| `topPractitioner` | the practitioner with the most real appointments in the period |
| `busiestDayOfWeek` | UTC day-of-week with the most appointments (same documented UTC simplification `utilisationPercent` already uses) |
| `busiestService` | the service with the most appointments |
| `patientGrowth` | new vs. returning, computed from real appointment history — "did this contact have any real appointment before this period started" — never the self-reported `patient_type` field |
| `averageBookingLeadTimeHours` | mean of `starts_at − created_at` across real appointments in the period |

---

## 4. Practitioner analytics

`lib/appointments/workspace/practitioner-analytics.ts`'s `computePractitionerAnalytics` is the per-practitioner deep-dive behind "view details" on the dashboard's practitioner table (now a real link, previously plain text). Reuses the exact same `REAL_BOOKING_STATUSES` definition as the owner dashboard — never a separately invented "what counts" rule — scoped to one `resourceId`: appointments / completed / cancelled / rescheduled (via `appointment_events`) / no-show / `completionPercent` / `averageBookingsPerDay` / `upcomingToday` / an 8-week `weeklyTrend` / a 6-month `monthlyTrend`. Returns `null` for a `resourceId` that doesn't belong to the business (tenant-scoped, tested).

New page: `app/appointments/workspace/practitioners/[resourceId]/page.tsx` — period-preset navigation (reusing T-008's `Period` type), KPI cards, and a dependency-free inline bar-chart component (`MiniBars`) for the two trends.

---

## 5. Patient profile

`lib/appointments/workspace/patient-profile.ts`'s `fetchPatientProfile` improves `contacts` without adding a single new stored column — every field is derived, at read time, from the contact's real appointment history (same "compute from real rows, never a parallel field that can drift" principle already used for business hours in T-009 and patient growth above):

- `isReturningPatient` — more than one real appointment, ever
- `lastAppointment` / `nextAppointment`
- `totalAppointments`, `cancelledCount`, `noShowCount`
- `preferredPractitioner` / `preferredService` — the mode (most frequent) resource/service across real appointments

New page: `app/appointments/workspace/patients/[contactId]/page.tsx`, linked from the appointment drawer's patient name (previously plain text) and from the practitioner schedule view.

**No EMR scope creep** — verified explicitly, including by a dedicated test asserting the returned object has no `diagnosis`, `insurance`, `prescriptions`, or `medicalHistory` property, and the underlying `contacts` table has no such columns.

---

## 6. AI Reception readiness

`lib/appointments/ai-core.ts` is the whole deliverable for this section: **seven** thin, heavily-documented wrapper functions — `lookupClinic`, `listServices`, `listPractitioners`, `listAvailableSlots`, `bookAppointment`, `rescheduleAppointment`, `cancelAppointment`, `lookupAppointment` (eight, counting `lookupAppointment` separately from `lookupClinic` — matches the seven *capabilities* T-010 asked for exactly: book, reschedule, cancel, lookup an appointment, list practitioners, list services, list available slots). No new booking logic, no new availability logic, no new authorization logic exists anywhere in this file — it wraps the already-built, already-security-reviewed public booking primitives (T-009, hardened in T-009.1) unchanged.

**A real security gap was found and fixed while building this file, not after.** Calling `lib/appointments/public-booking.ts`'s functions directly (exactly what `ai-core.ts` needs to do) would have *bypassed* T-009.1's availability-revalidation fix, which had been placed only in the Server Action layer (`lib/appointments/actions/public-booking.ts`) — a new caller of the lower layer would never inherit that safeguard. Fixed by moving the safeguard (`isSlotActuallyAvailable`, and a new `publicComputeAvailableSlots` wrapper) into the shared lower layer itself, so it is enforced for *every* caller, present or future, and cannot be bypassed by calling the lower layer directly. This is a structural improvement to the reusable Appointment AI Core, not a T-010-specific patch.

T-011's job, per this file's own doc comments, should be exactly: define one LLM tool per function here (the JSDoc on each doubles as the tool description) and wire a conversation loop. No booking/availability/authorization code should need writing for T-011.

---

## 7. Calendar sync preparation

`docs/appointment-ai/13-CALENDAR-SYNC-DESIGN.md` — design only, confirmed **no code, no schema, no dependency was added** for this. Key decisions documented: one-way push first (internal model is always the source of truth, external calendar is always a mirror); ICS feed *is* the Apple Calendar mechanism (no separate integration exists); Google Calendar API v3 / Microsoft Graph for the two OAuth providers; a future `calendar_connections` table and a `notification_jobs`-shaped outbox reuse (not built); recommended order ICS → Google → Outlook → two-way only if pilot usage demands it, re-gated against `docs/20-Decisions.md`'s existing stability condition.

---

## 8. Remaining gaps before first pilot

Conservative, not exhaustive:

1. **Resend sending domain is not verified** (already flagged in T-009.1's punch list; confirmed still open during this sprint's live verification, and now blocks *every* send, not just non-owner test addresses — see §10 for why). This is the single largest blocker to a real pilot: no confirmation, reminder, reschedule, or cancellation email can reach a real patient inbox until `digitalriseinnovations.com` (or whatever production sending domain is chosen) is verified with SPF/DKIM in the Resend dashboard. Outside this codebase — requires the account owner's action, not code.
2. **No distributed lock on the reminder worker.** If two cron invocations genuinely overlap (not expected under normal scheduling, where one run finishes long before the next is due), both could compute the same reminder as due and both insert a row, sending a duplicate. Documented as an accepted MVP trade-off, not fixed this sprint — a real lock (advisory lock or a `SELECT ... FOR UPDATE SKIP LOCKED` claim pattern) is a reasonable follow-up once real cron cadence is decided.
3. **No practitioner-facing notification of their own schedule** beyond the pull-based "My Schedule" page — no email/SMS/push alert to a practitioner about a new booking. Explicitly out of scope per this sprint's framing ("no receptionist should need to manually remind practitioners" was interpreted, correctly per the sprint brief, as *practitioners not needing reminding by a human*, not as *practitioners receiving their own push notifications* — that would be a new channel/notification type, a bigger scope than this sprint's brief covers).
4. **Follow-up framework is schema-only** (by explicit instruction) — `follow_up`/`review_request`/`rebook_reminder` are valid `notification_type` values with zero code paths that ever insert them. A future sprint activates these.
5. **No calendar sync exists yet** (by explicit instruction — design only, §7).
6. **`resources.linked_user_id` has no UI to *unlink* prominently surfaced** beyond selecting "Not linked" in the same picker used to link — functionally complete, but a dedicated "unlink" affordance was not designed as a separate UX flow.

---

## 9. Tests

**Full suite: 342 tests across 40 files, all passing** (`npx vitest run`), after this sprint's additions and two fixes discovered during verification (see below). New dedicated test files this sprint:

- `tests/appointments/reminders.test.ts` (5) — due-window selection, idempotency across repeated worker runs, reschedule-updates-timing (via the `updated_at` mechanism), cancellation-excludes-future-reminders, retry-sweep-within-a-run
- `tests/appointments/practitioner-queries.test.ts` (5) — linked-resource resolution, today/upcoming/next splits, late-arrival + rescheduled badges, recent cancellations, cross-resource isolation
- `tests/appointments/practitioner-analytics.test.ts` (5) — tenant scoping (`null` for a foreign resource), counts/rates, reschedule counting, upcoming-today isolation, weekly/monthly trend bucketing
- `tests/appointments/patient-profile.test.ts` (4) — nonexistent contact, new-vs-returning transition, cancelled/no-show counts + preferred practitioner/service, absence of any medical-record field
- `tests/appointments/ai-core.test.ts` (5) — clinic lookup, service/practitioner listing (with service-based narrowing), real slot computation, full book→lookup→reschedule→cancel lifecycle via access token only, server-side re-validation rejecting an already-taken slot
- `tests/appointments/workspace-dashboard-insights.test.ts` (5) — conversion funnel (including a never-confirmed hold), upcoming count, top practitioner/busiest service/busiest day, patient growth, real lead-time computation

Plus targeted extensions to existing files: `tests/appointments/config-resources.test.ts` (+6, the resource↔team-member linking feature) and `tests/notifications/dispatch.test.ts` (retry semantics rewritten to match the new attempt-cap behavior, plus a new `provider_message_id` assertion).

**Two real defects were found and fixed during test-writing and verification, not shipped silently:**

1. **RLS gap in `upsertResourceInternal`'s `linkedUserId` validation.** The new "does this user belong to the business" check ran as a plain table query on the *caller's own* client — but `business_memberships_select_own` (T-001) only lets a user see their own membership row, never a teammate's, so the check always failed for any real link attempt. Fixed with a new SECURITY DEFINER RPC, `is_active_business_member` (migration `20260811090000_is_active_business_member_rpc.sql`), mirroring the identical, already-solved shape of `list_business_members_for_linking`.
2. **Missing `provider_message_id` storage** — see §1 and §10.

---

## 10. Browser verification

Live-verified with a real Chromium browser (Playwright, transient `--no-save` install, same convention as T-007/T-008/T-009), against **both** `next dev` (Turbopack) and a real `next build && next start` production server, using a throwaway seeded clinic (owner + a practitioner account linked to a real resource + real appointments), cleaned up afterward.

**14/14 checks passed in both dev and production mode**, covering:

- Owner sign-in; dashboard renders the new Insights section; practitioner table row links to a real practitioner detail page that renders real completion/weekly/monthly data
- Patient profile reachable from the appointment drawer, shows real totals/preferred practitioner, and contains no medical-record field
- Resource edit page shows the "Team member account" linking field
- **Role verification**: the owner (not linked to any resource) does not see "My Schedule"; the linked practitioner does, and it renders real next-appointment/schedule content
- **Mobile verification at a real 375×667 viewport**: found and fixed a real, reproducible layout bug — the workspace header's business-name + nav-tabs + "New appointment" button row had no wrap or scroll handling and pushed the whole page 60–250px wider than the viewport (`app/appointments/workspace/layout.tsx`). Fixed with `flex-wrap` on the header row and a scoped `overflow-x-auto` around just the nav tabs, so the tab row scrolls internally on a narrow screen instead of widening the page. Re-verified clean (`scrollWidth === clientWidth`) on every checked page in both dev and production, at mobile width.
- Zero browser console/page errors across the entire walkthrough, both modes

**Real reminder verification against the actual running cron route** (`/api/cron/reminders`, real `CRON_SECRET`, both `localhost:3000` and a production `localhost:3001`):

- Correctly rejects a missing or wrong `Authorization` header with `401` in both modes.
- A seeded appointment due for a `reminder_2h` was correctly picked up, a real `notification_jobs` row created, and a real HTTPS call made to Resend's API (not mocked) — confirming the whole pipeline (compute-due → create → dispatch → real provider call) executes correctly end-to-end.
- **Idempotency confirmed live, not just in unit tests**: repeated cron hits for the same still-due window never created a second `reminder_2h` row for the same appointment.
- **Retry-with-cap confirmed live**: repeated cron hits correctly incremented `attempt_count` on each failed send, and the job correctly became permanently `status='failed'` at exactly `attempt_count = 5`, after which further cron hits picked up zero jobs (`retried: 0`) — proving it does not retry forever.
- **Real delivery to an inbox could not be confirmed** — every live send attempt (to both the account owner's email and to the `EMAIL_FROM` address itself) came back `resend_http_403: "The digitalriseinnovations.com domain is not verified"`. This is the same gap T-009.1 already flagged as open ("Sending-domain verification... before relying on production delivery"), now confirmed to be a **stricter** failure than T-009's original finding (which described sends to *arbitrary* addresses failing while sends to the account's own verified address succeeded) — because `EMAIL_FROM` was reconfigured mid-project (this session, before this report) to a real custom domain (`digitalriseinnovations.com`) that has never been verified in Resend, so Resend now rejects the `from` address itself, for every recipient. **This is an external, dashboard-only fix (verify the domain + add the SPF/DKIM records Resend provides) — no code in this repository can resolve it.** Every other part of the pipeline (creation, idempotent dispatch, retry-with-cap, honest failure reporting, correlation ID and — as of this sprint's fix — provider message ID storage) is proven correct against this real, unmocked failure path.

---

## 11. Git status

Branch `feat/t005-appointment-ai-foundation`. **Nothing committed, nothing pushed** — all changes below are working-tree modifications and untracked files, per this task's explicit instruction.

Modified: `app/appointments/resources/[id]/edit/page.tsx`, `app/appointments/resources/new/page.tsx`, `app/appointments/resources/resource-form.tsx`, `app/appointments/workspace/appointment-drawer.tsx`, `app/appointments/workspace/layout.tsx`, `app/appointments/workspace/page.tsx`, `app/appointments/workspace/status-badge.tsx`, `app/appointments/workspace/workspace-nav.tsx`, `lib/appointments/actions/public-booking.ts`, `lib/appointments/actions/resources-internal.ts`, `lib/appointments/actions/resources.ts`, `lib/appointments/actions/workspace.ts`, `lib/appointments/public-booking.ts`, `lib/appointments/workspace/dashboard.ts`, `lib/env.ts`, `lib/notifications/dispatch.ts`, `lib/notifications/templates.ts`, `lib/supabase/database.types.ts`, `tests/appointments/config-resources.test.ts`, `tests/appointments/public-booking-rpcs.test.ts`, `tests/appointments/public-booking-security.test.ts`, `tests/notifications/dispatch.test.ts`, `tests/notifications/email.test.ts`.

Untracked: `app/api/cron/`, `app/appointments/workspace/my-schedule/`, `app/appointments/workspace/patients/`, `app/appointments/workspace/practitioners/`, `docs/appointment-ai/13-CALENDAR-SYNC-DESIGN.md`, `lib/appointments/ai-core.ts`, `lib/appointments/reminders.ts`, `lib/appointments/workspace/patient-profile.ts`, `lib/appointments/workspace/practitioner-analytics.ts`, `lib/appointments/workspace/practitioner-queries.ts`, three new migrations (reminder types + member-linking RPC; `is_active_business_member` RPC; `provider_message_id` column), and six new test files (`tests/appointments/ai-core.test.ts`, `patient-profile.test.ts`, `practitioner-analytics.test.ts`, `practitioner-queries.test.ts`, `reminders.test.ts`, `workspace-dashboard-insights.test.ts`).

Three new Supabase migrations were pushed to the linked remote database as part of implementation (schema changes cannot be tested against without a real database) and `lib/supabase/database.types.ts` regenerated accordingly — this is data-definition, not application code, and is the same convention every prior sprint in this repository has followed. No secrets were committed; `.env.local` gained `CRON_SECRET` locally only.

No temporary verification artifacts remain: all seeded businesses/users were deleted, all throwaway scripts (`_tmp-*`) were removed, and both the dev and production verification servers were stopped.

---

## End-of-sprint product review

**1. Can a real customer use what was built today?**
A clinic's practitioners can now see their own daily schedule with real countdowns and badges, an owner gets meaningfully deeper analytics, and patients will receive automated 24h/2h reminders — *once the Resend sending domain is verified*. Right now, everything up to "an email is correctly queued and would send" works; the actual send is blocked by an external, unverified-domain issue outside this codebase. So: not quite yet, for the reminder piece specifically — but the dashboard, practitioner, and patient-profile improvements are usable today as-is.

**2. Does this increase sellability?**
Yes, materially. "Your practitioners never need to be reminded by a receptionist, and your patients get automatic reminders" is a genuine, demonstrable pitch now, not a promise — apart from the one external domain-verification step.

**3. What can now be demonstrated live?**
A practitioner's own schedule with live countdown and status badges; an owner's expanded dashboard (conversion rate, top practitioner, busiest day/service, patient growth, lead time); a per-practitioner analytics page with real weekly/monthly trends; a patient profile page; the reminder pipeline's creation/idempotency/retry behavior via a real (though currently domain-blocked) cron run.

**4. What is still preventing the first paying clinic?**
Primarily the Resend domain verification (§8.1) — a same-day fix once the account owner does it in the Resend dashboard. Secondarily, T-011 (an actual AI receptionist conversation) does not exist yet — `ai-core.ts` is the readiness layer, not the feature itself, so a clinic still needs staff to manually operate the Clinic Workspace for booking, not yet a phone/chat AI.

**5. Should we sell now, or complete another sprint first?**
Complete the domain verification (not really "a sprint" — an external action) before any real pilot, since reminders not sending would undermine the core pitch of this exact sprint. Beyond that, the product is credible enough to *begin* pilot conversations now, in parallel with T-011.

**6. What is the next highest ROI sprint?**
T-011 (AI Reception / conversational booking) — `ai-core.ts` was purpose-built this sprint to make that the next sprint's entire scope, with zero booking/availability/authorization logic left to write.

**7. Is any architecture becoming overly complex?**
No. The reminder engine's "compute fresh every run" design is simpler, not more complex, than a pre-scheduled-jobs approach would have been, and it eliminated an entire class of reschedule/cancellation-sync bugs by construction. The Workflow/Automation Engine boundary from `docs/20-Decisions.md` was explicitly respected in the calendar-sync design (§7) rather than blurred.

**8. Did we duplicate functionality anywhere?**
No new duplication was introduced. One near-duplication was actively *prevented*: `ai-core.ts` was built to reuse `public-booking.ts`, not re-implement booking logic — and building it surfaced (and fixed) a place where the T-009.1 security fix itself risked being duplicated/bypassed (§6), which is now consolidated into one shared enforcement point instead of two.

**9. Did this sprint improve the reusable Appointment AI Core, or only Clinic Configuration?**
Primarily the reusable Core: the reminder engine, `ai-core.ts`, the availability-revalidation consolidation, and the analytics/insights computations all live in `lib/appointments/` and are industry-agnostic. The resource↔team-member linking and its UI are Clinic Configuration, but they unblock a Core capability (`linked_user_id` was previously a dormant column) rather than adding clinic-specific logic.

**10. What percentage complete is Appointment AI?**

Conservative, not inflated:

- **Backend**: ~85%. Booking, availability, reminders, analytics, and the AI-ready service layer are real and tested. Missing: calendar sync (deliberately deferred), follow-up automation (deliberately deferred), a production-grade lock for the reminder worker.
- **Frontend**: ~75%. Owner dashboard, practitioner schedule, analytics, and patient profile are real and now mobile-verified. Missing: dedicated mobile-first design pass beyond "does not overflow" (this sprint fixed a page-breaking bug, not a full mobile UX pass), and no in-app notification/alert surface for practitioners.
- **Production readiness**: ~70%. Tests/lint/types/build/secret-scan all pass; cron auth is real; retry/idempotency are live-proven. Blocked from 100% by exactly one external item: Resend domain verification.
- **Pilot readiness**: ~60%. The clinic-facing operational experience is close to pilot-ready; the *patient-facing* AI conversation (T-011) does not exist, so a pilot today would still require staff to operate the Workspace manually for new bookings, with reminders working automatically once the domain is verified.
- **Overall product completion**: ~55%. Appointment AI's booking + operational layer is strong; Customer Support AI, Lead Generation AI, and the conversational (T-011) layer of Appointment AI itself remain unbuilt, and those are large fractions of "the first working customer journey" described in this project's own root instructions.

**Recommendation: complete T-011 next, in parallel with getting the Resend domain verified (an external, non-engineering task that can happen concurrently).** Do not pause for refactoring — nothing found this sprint indicates architectural rot, only a genuine, fixed RLS gap and a genuine, fixed mobile layout bug, both caught by this sprint's own testing and verification discipline rather than left for a future sprint to discover.
