# Capability Audit

**Type**: Engineering and product architecture document. Not user documentation.

**Purpose of this document**: identify which capabilities already built for Appointment AI (the first AI Employee) are generic enough to extract into the shared Digital Rise AI Workforce Platform, versus which are specific to the appointment-booking domain and should stay put.

**Method**: every capability below is documented directly from the current codebase (`app/`, `lib/`, `supabase/migrations/`) as of this audit — no planned-but-unbuilt capability is included as "Complete," and nothing is invented. Where something is designed but not implemented (e.g. calendar sync), it is marked `Planned` and cites the design document instead of code.

---

# Product Overview

**Purpose**

Digital Rise is an AI Workforce Platform: businesses activate reusable "AI Employees" scoped to a job function (Sales, Operations, Customer Experience, Marketing, Knowledge), each operating across shared channels (Website, Email, WhatsApp, Phone). Only one AI Employee exists in the codebase today: **Appointment AI** (Operations). Everything documented in this audit is either (a) infrastructure shared by the whole platform (auth, tenancy, audit logging) or (b) Appointment AI's own capabilities.

**Primary users**

- **Business owner / admin** — configures the business (locations, services, resources, availability), views analytics, manages team-member links.
- **Staff member (any active role)** — operates the Clinic Workspace day-to-day: books appointments manually, manages the calendar, marks appointments completed/no-show.
- **Practitioner** (a staff member whose platform account is linked to a `resources` row) — views their own schedule, next patient, and countdown.
- **Public website visitor / patient** — books, reschedules, or cancels an appointment through an unauthenticated public page, authorized by a per-appointment access token instead of a login.
- **System / cron** — the reminder worker, invoked on a schedule via a bearer-secret-protected endpoint, no human user involved.

**Primary workflows**

1. Sign up → create a business (`create_business_with_owner`) → land in an empty Clinic Workspace.
2. Configure Appointment AI: location → services → resources → link resources to services → weekly availability → (optional) link a resource to a team member's account.
3. A patient books through the public page (`/book/[slug]`), or staff book manually through the Clinic Workspace.
4. The system sends a confirmation email, then 24h and 2h reminder emails, computed fresh on every worker run.
5. Staff track the day through the Clinic Workspace dashboard/calendar/appointment list; a linked practitioner tracks their own day through "My Schedule."
6. Staff mark appointments completed or no-show; the owner reviews dashboard KPIs, insights, and per-practitioner analytics.

**Core business outcome**

Reduce or eliminate the need for a human receptionist to remember, confirm, and remind patients about appointments, while giving the business owner real (not simulated) operational visibility — without building a separate application per industry.

---

# Capabilities

## 1. Authentication & Session Management

**Purpose**
Email/password sign-up and sign-in, session management, sign-out with audit logging.

**Business Value**
The entry point for every user of the platform; required before any other capability is reachable.

**Current Status**
Complete

**User Roles**
All (unauthenticated visitors reach sign-in/sign-up; every other role requires a session).

**Main UI**
`app/sign-in/page.tsx`, `app/sign-in/sign-in-form.tsx`, `app/sign-up/page.tsx` (and equivalent sign-up form).

**Database Tables**
`profiles` (mirrors `auth.users` via the `handle_new_user` trigger); Supabase's own `auth.users` schema (not owned by this codebase).

**Services**
`lib/auth/actions.ts` (`signUpAction`, `signInAction`, `signOutAction`), `lib/supabase/server.ts`, `lib/supabase/client.ts`, `lib/supabase/proxy.ts`.

**APIs**
No REST/route handler — implemented entirely as Next.js Server Actions and the Supabase Auth SDK (`supabase.auth.signUp` / `signInWithPassword` / `signOut`).

**AI Usage**
None.

**External Integrations**
Supabase Auth (email/password).

**Dependencies**
`lib/audit/log.ts` (sign-out is audit-logged), `lib/auth/redirect.ts` (`isSafeRedirectPath`, open-redirect protection).

**Reusability Score**
High

**Generic Platform Candidate**
Yes

**Notes**
Already product-agnostic — zero appointment- or clinic-specific logic. This is the most obvious, lowest-risk extraction candidate in the codebase.

---

## 2. Business / Tenant Management

**Purpose**
Creating a business (tenant), resolving which business(es) a signed-in user belongs to, and role-gated authorization for every tenant-scoped action.

**Business Value**
The multi-tenant foundation every other capability, current or future, depends on. Without this, no per-business data isolation exists.

**Current Status**
Partial — business creation, membership, and role-based authorization are complete; multi-business selection is not (a user can only ever have one business today; `createBusinessAction` explicitly redirects a user who already has one, and `app/page.tsx` takes `accessible.value[0]` with no selector UI). Team invitation (inviting a second member) has no UI at all — `business_memberships` rows are only ever created by `create_business_with_owner` (owner, at business creation) or directly by an admin script/RPC (`list_business_members_for_linking` reads existing memberships but nothing creates a `'member'` row through the product itself).

**User Roles**
`owner`, `admin`, `member` (all defined in the schema and RLS; only `owner` is ever actually produced by the current UI flow).

**Main UI**
`app/onboarding/create-business/page.tsx`; every page under `app/appointments/` and `app/appointments/workspace/` implicitly depends on `resolveActiveBusinessOrRedirect`.

**Database Tables**
`businesses`, `business_memberships`, `audit_events`.

**Services**
`lib/auth/tenant-context.ts` / `tenant-context-internal.ts` (`requireUser`, `requireTenantContext`, `resolveSelectedBusiness`, `listAccessibleBusinesses`, `hasAnyActiveMembership`, `assertRole`), `lib/onboarding/actions.ts`, `lib/appointments/context.ts` (`resolveActiveBusinessOrRedirect`, `canEditConfiguration`).

**APIs**
`create_business_with_owner` (SECURITY DEFINER RPC, atomic business + owner-membership + audit-event creation), `is_business_member` (two overloads — status-only, and status+role — used as the authorization primitive inside nearly every RLS policy and internal action in the codebase).

**AI Usage**
None.

**External Integrations**
None beyond Supabase itself.

**Dependencies**
Authentication (§1); every other capability depends on this one.

**Reusability Score**
High

**Generic Platform Candidate**
Yes

**Notes**
`is_business_member` is the single authorization primitive nearly everything else in the schema's RLS policies is built on — extracting tenant management without it would mean re-deriving it per product. The "one business per user" limitation is a real, current gap (documented in `lib/onboarding/actions.ts`'s own comment), not a design ceiling — the schema (`business_memberships`) already supports many-to-many.

---

## 3. Audit Logging

**Purpose**
An append-only record of security- and tenant-relevant events (currently: user sign-out, business creation, membership creation).

**Business Value**
Baseline compliance/traceability foundation; "every automated action, employee action, and workflow transition must be logged" per this project's own root architecture rules.

**Current Status**
Partial — the table, RPC, and one generic helper exist and are wired into exactly the events named above. It is not yet wired into Appointment AI's own domain actions (booking, reschedule, cancel, reminder dispatch) — those instead have their own, richer, purpose-built log: `appointment_events` and `notification_jobs` (see Scheduling & Booking Engine, §7).

**User Roles**
System-level (writes happen as a side effect of user actions); read access is not yet exposed to any user role in the UI.

**Main UI**
None — no audit log viewer exists anywhere in the product yet.

**Database Tables**
`audit_events`.

**Services**
`lib/audit/log.ts` (`logAuditEvent`).

**APIs**
`log_audit_event` (SECURITY DEFINER RPC).

**AI Usage**
None.

**External Integrations**
None.

**Dependencies**
Authentication (§1), Business/Tenant Management (§2).

**Reusability Score**
High

**Generic Platform Candidate**
Yes

**Notes**
This is the correct place to eventually route every AI Employee's and every Automation Engine's action log, per the root architecture rule "every automated action, employee action, and workflow transition must be logged" — currently under-used relative to that stated intent, not over-built.

---

## 4. Location Management

**Purpose**
Defining the physical (or logical) place(s) a business operates from — name, timezone, address, phone, active/inactive status.

**Business Value**
The anchor every service, resource, and availability rule is scoped to; also feeds the public booking page's displayed address/phone.

**Current Status**
Complete

**User Roles**
`owner`, `admin` (via `canEditConfiguration`).

**Main UI**
`app/appointments/location/page.tsx`.

**Database Tables**
`locations`.

**Services**
`lib/appointments/actions/location.ts` / `location-internal.ts` (`upsertLocationInternal`).

**APIs**
Server Action only — no route handler.

**AI Usage**
None.

**External Integrations**
None.

**Dependencies**
Business/Tenant Management (§2).

**Reusability Score**
Medium

**Generic Platform Candidate**
No

**Notes**
Structurally generic (name/timezone/address), but "location" as a first-class concept is meaningful mainly for physically-scheduled businesses (clinics, salons, service appointments) — not every future AI Employee (e.g. a purely digital Lead Generation AI) needs one. Kept domain-specific rather than promoted speculatively.

---

## 5. Service Catalogue Management

**Purpose**
Defining the bookable services a business offers (name, duration, active/inactive).

**Business Value**
The unit of "what is being booked" — every appointment, availability computation, and analytics grouping is scoped by service.

**Current Status**
Complete

**User Roles**
`owner`, `admin`.

**Main UI**
`app/appointments/services/page.tsx`, `.../[id]/edit/page.tsx`, `.../new/page.tsx`.

**Database Tables**
`services`.

**Services**
`lib/appointments/actions/services.ts` / `services-internal.ts` (`upsertServiceInternal`, `setServiceActiveInternal`).

**APIs**
Server Action only.

**AI Usage**
None.

**External Integrations**
None.

**Dependencies**
Location Management (§4), Business/Tenant Management (§2).

**Reusability Score**
Low

**Generic Platform Candidate**
No

**Notes**
Deeply appointment-specific (`duration_minutes`, capability-mapping to resources). A future generic "catalogue/offerings" concept could inspire other employees, but nothing here is reused as-is.

---

## 6. Resource (Practitioner/Asset) Management

**Purpose**
Defining the people or assets that perform services — profile fields (title, specialty, bio, photo), active/inactive status, and (new in T-010) linking a resource to a real platform user account.

**Business Value**
Enables per-practitioner scheduling, capability mapping, and the practitioner-facing experience (My Schedule, per-practitioner analytics).

**Current Status**
Complete

**User Roles**
`owner`, `admin` (configuration); the linked user themselves (read-only, via My Schedule — see §11).

**Main UI**
`app/appointments/resources/page.tsx`, `.../[id]/edit/page.tsx`, `.../new/page.tsx`, `resource-form.tsx`.

**Database Tables**
`resources`, `resource_services` (capability mapping).

**Services**
`lib/appointments/actions/resources.ts` / `resources-internal.ts` (`upsertResourceInternal`, `setResourceActiveInternal`, `setResourceServiceCapabilityInternal`, `listLinkableMembersInternal`).

**APIs**
`list_business_members_for_linking`, `is_active_business_member` (both SECURITY DEFINER RPCs, added T-010, to work around `business_memberships`/`profiles` RLS not permitting cross-member reads on the caller's own client).

**AI Usage**
None.

**External Integrations**
None.

**Dependencies**
Location Management (§4), Service Catalogue (§5), Business/Tenant Management (§2, for the account-linking picker).

**Reusability Score**
Low

**Generic Platform Candidate**
No

**Notes**
The account-linking mechanism (`resources.linked_user_id` — "which platform user does this practitioner row correspond to") is a reusable *pattern* (any future employee that needs "which staff member does this record represent" could copy it), but the table itself (`resources`, with clinic-specific fields like `specialty`) should not move as-is.

---

## 7. Availability Rules & Overrides

**Purpose**
Weekly recurring availability per resource, plus one-off overrides (holidays, extra hours), and the read-only computation of real open time slots from both.

**Business Value**
The correctness core of the whole booking system — an incorrect availability computation means either overbooking or lost bookable time.

**Current Status**
Complete

**User Roles**
`owner`, `admin` (configuration); computation is used by every booking path (staff and public).

**Main UI**
`app/appointments/availability/page.tsx`.

**Database Tables**
`availability_rules`, `availability_overrides`.

**Services**
`lib/appointments/actions/availability.ts` / `availability-internal.ts`, `lib/appointments/availability.ts` (`computeAvailableSlots` — the shared slot-generation algorithm: weekly rules ± overrides − occupying appointments, walked on a 15-minute grid, filtered by minimum-notice and booking-horizon defaults).

**APIs**
Server Actions for CRUD; `computeAvailableSlots` is a pure read function, not an RPC.

**AI Usage**
None. (Already the primitive that a future AI Reception layer reads from — see §11 — but performs no AI computation itself.)

**External Integrations**
None.

**Dependencies**
Resource Management (§6), Service Catalogue (§5).

**Reusability Score**
Medium

**Generic Platform Candidate**
No

**Notes**
"Recurring weekly availability + one-off overrides + real-time slot computation" is a generically valuable *pattern* for any future scheduling-shaped employee, but the current implementation (day-of-week/time-range rows, 15-minute grid) is purpose-built for Appointment AI and not abstracted for reuse today.

---

## 8. Booking & Scheduling Engine (Staff-Side)

**Purpose**
The core appointment lifecycle for authenticated staff: hold a slot, confirm it (attaching a contact), reschedule, cancel, mark completed/no-show — all as a race-safe state machine.

**Business Value**
This *is* the product's core transactional value: guaranteeing two people can never be double-booked into the same resource/time, while supporting every real-world state transition (reschedule, cancellation, no-show).

**Current Status**
Complete

**User Roles**
Any active business member (booking is treated as an operational action, not owner/admin-gated).

**Main UI**
`app/appointments/workspace/appointments/page.tsx`, `.../calendar/`, `.../new/page.tsx`, `appointment-drawer.tsx`, `appointment-chip.tsx`.

**Database Tables**
`appointments`, `appointment_events` (full lifecycle event log), `contacts`.

**Services**
`lib/appointments/booking.ts` (`holdAppointmentSlot`, `confirmAppointmentHold`, `requestAppointmentReschedule`, `cancelAppointment`, `markAppointmentCompleted`, `markAppointmentNoShow`), `lib/appointments/actions/manual-booking-internal.ts` (patient/contact resolution + orchestration), `lib/appointments/actions/workspace.ts`.

**APIs**
`hold_appointment_slot`, `confirm_appointment_hold`, `request_appointment_reschedule`, `cancel_appointment`, `mark_appointment_completed`, `mark_appointment_no_show`, `expire_stale_holds_for_resource` — all SECURITY DEFINER RPCs. Race-safety is enforced by a Postgres exclusion constraint on `appointments` (overlapping time ranges for the same resource in an "occupying" status cannot both exist), not application-layer locking.

**AI Usage**
None directly — this is the engine a future AI Reception layer calls into (see §11), not an AI feature itself.

**External Integrations**
None.

**Dependencies**
Availability computation (§7), Contact/Patient Management (§9), correlation-id conventions shared with Notifications (§13).

**Reusability Score**
Medium

**Generic Platform Candidate**
No

**Notes**
The *shape* — hold → confirm → race-safe state machine with a full event log — is a strong pattern for any future "reserve a scarce resource" employee capability, but the schema (`appointments` with `resource_id`/`service_id`/`location_id`) is appointment-specific and not proposed for extraction as-is.

---

## 9. Contact / Patient Management

**Purpose**
Minimal patient/customer records (name, email, phone) referenced by appointments, plus computed profile insight (new vs. returning, appointment history, preferences).

**Business Value**
Lets the business (and eventually an AI employee) recognize a returning customer and personalize service, without building a full CRM/EMR.

**Current Status**
Complete (deliberately minimal — no EMR fields exist or are planned: no diagnosis, prescription, or insurance columns).

**User Roles**
Any active business member (read); `owner`/`admin` implicitly through the workspace they operate in.

**Main UI**
`app/appointments/workspace/patients/[contactId]/page.tsx`; contact search inside the manual-booking flow.

**Database Tables**
`contacts`.

**Services**
`lib/appointments/actions/manual-booking-internal.ts` (`searchContactsInternal`), `lib/appointments/workspace/patient-profile.ts` (`fetchPatientProfile` — all fields computed at read time from real appointment history: `isReturningPatient`, `totalAppointments`, `cancelledCount`, `noShowCount`, `preferredPractitioner`, `preferredService`; no denormalized/stored duplicate of any of this).

**APIs**
None — plain table reads/writes under RLS.

**AI Usage**
None.

**External Integrations**
None.

**Dependencies**
Booking & Scheduling Engine (§8), for the appointment history the profile is computed from.

**Reusability Score**
High

**Generic Platform Candidate**
Yes

**Notes**
`contacts` is the closest thing this codebase has to a lightweight CRM primitive. The table itself (name/email/phone, business-scoped) is genuinely generic; the *profile computation* (§9's `fetchPatientProfile`) is appointment-specific (built from `appointments`) and would need a generalized "interaction history" source to become a true shared CRM service (see Shared Services → CRM, below).

---

## 10. Reminder & Notification Engine

**Purpose**
Transactional email for every appointment lifecycle event (confirmation, reschedule, cancellation) plus automated 24-hour and 2-hour appointment reminders, computed fresh on every run (never pre-scheduled) so reschedule/cancellation are automatically reflected with no separate invalidation step.

**Business Value**
The direct mechanism by which "a clinic should no longer need a receptionist simply to remember appointments" (T-010's own stated goal) is achieved.

**Current Status**
Partial — the full pipeline (compute-due → create → dispatch → retry-with-cap → permanent-failure) is complete and live-verified end-to-end, including real, unmocked Resend HTTP calls. Actual inbox delivery is currently blocked by an unverified Resend sending domain (an external, dashboard-only configuration gap, not a code gap — documented in `docs/implementation/T-010-REMINDER-AUTOMATION-REPORT.md` §8/§10).

**User Roles**
System/cron (no human triggers this directly); indirectly benefits every role (patients receive the emails, staff no longer need to send them manually).

**Main UI**
None directly — surfaced read-only inside the appointment drawer's "Notifications" panel (`app/appointments/workspace/appointment-drawer.tsx`).

**Database Tables**
`notification_jobs` (the outbox: type, channel, recipient, status, attempt_count, sent_at, correlation_id, provider_message_id).

**Services**
`lib/appointments/reminders.ts` (`computeDueReminders`, `runReminderWorker`), `lib/notifications/dispatch.ts` (`dispatchNotification`, `retryPendingNotifications` — idempotent, capped at `MAX_ATTEMPTS = 5`), `lib/notifications/templates.ts` (confirmation/reschedule/cancellation/reminder email content), `lib/notifications/email.ts` (`sendEmail` — thin Resend fetch wrapper, no SDK).

**APIs**
`app/api/cron/reminders/route.ts` (`GET`, bearer-secret authenticated).

**AI Usage**
None — templated content, not generated.

**External Integrations**
Resend (transactional email, via raw HTTPS, no SDK dependency).

**Dependencies**
Booking & Scheduling Engine (§8, reminders are computed from live `appointments` state).

**Reusability Score**
High

**Generic Platform Candidate**
Yes

**Notes**
The retry-with-cap, idempotent-outbox, correlation-ID-preserving dispatch pattern (`notification_jobs` + `dispatch.ts`) is directly reusable by any future employee/channel that needs to send an external message reliably (Lead Recovery AI's follow-up emails, Review Management AI's review requests, WhatsApp/SMS channel adapters) — it is not coupled to appointments except through the *content* it renders, which is domain-specific and swappable. This is one of the strongest platform-extraction candidates in the codebase (see Platform Candidates, below).

---

## 11. AI Reception Readiness Layer

**Purpose**
A thin, documented service layer (`lib/appointments/ai-core.ts`) exposing exactly the operations a future conversational AI Receptionist needs — lookup clinic, list services/practitioners, list available slots, book, reschedule, cancel, lookup an appointment — as plain functions with no conversation/LLM logic of their own.

**Business Value**
Directly de-risks and speeds up the next sprint (T-011, the actual AI Receptionist): no booking, availability, or authorization logic needs to be (re)written when that work starts.

**Current Status**
Planned for actual AI use — the *service layer* itself is Complete (built, tested, live-verified end-to-end: lookup → list → book → lookup → reschedule → cancel, using only an access token for authorization); no LLM, conversation loop, or channel adapter (Website/WhatsApp/Phone chat) exists yet.

**User Roles**
None yet directly — will eventually be invoked on behalf of an anonymous website visitor or phone caller, the same unauthenticated trust boundary as the public booking widget (§12).

**Main UI**
None (backend service layer only).

**Database Tables**
None of its own — reads/writes through the same tables as Booking Engine (§8) and Public Booking Portal (§12).

**Services**
`lib/appointments/ai-core.ts` (`lookupClinic`, `listServices`, `listPractitioners`, `listAvailableSlots`, `bookAppointment`, `rescheduleAppointment`, `cancelAppointment`, `lookupAppointment`).

**APIs**
None of its own — wraps the Public Booking Portal's RPCs (§12) unchanged.

**AI Usage**
None yet. This module exists *to be called by* AI in a future sprint (T-011) — it contains no model calls, prompts, or conversation state itself.

**External Integrations**
None yet (a future LLM provider integration is out of scope for this layer).

**Dependencies**
Public Booking Portal (§12), Availability computation (§7).

**Reusability Score**
Medium

**Generic Platform Candidate**
No

**Notes**
The *pattern* — "expose a small, LLM-tool-shaped API surface over an existing service, reusing its authorization boundary rather than inventing a new one" — is the right template for every future AI Employee's tool layer, but this specific module's functions (book/reschedule/cancel an *appointment*) are Appointment AI-specific and not themselves portable.

---

## 12. Public Booking Portal

**Purpose**
Unauthenticated, patient-facing booking: view a clinic's public profile/services/practitioners, see real available slots, book/reschedule/cancel, all authorized by an opaque per-appointment access token instead of a login.

**Business Value**
The channel through which a website visitor becomes a booked appointment with zero staff involvement — the "Website" leg of Appointment AI's stated v1 channel set.

**Current Status**
Complete — including a dedicated security review (`docs/implementation/T-009.1-PUBLIC-BOOKING-SECURITY-REVIEW-REPORT.md`) that found and fixed two real defects (availability-revalidation gap, attacker-controllable hold duration) before this was considered done.

**User Roles**
Anonymous public visitor.

**Main UI**
`app/book/[slug]/page.tsx`, `app/book/[slug]/manage/[appointmentId]/page.tsx`.

**Database Tables**
`appointments`, `businesses`, `locations`, `services`, `resources`, `resource_services`, `contacts`, `appointment_events`, `notification_jobs`.

**Services**
`lib/appointments/public-booking.ts` (`publicComputeAvailableSlots`, `publicHoldAppointmentSlot`, `publicConfirmAppointmentHold`, `publicRequestAppointmentReschedule`, `publicCancelAppointment`, `fetchPublicAppointmentByToken`), `lib/appointments/public-booking-queries.ts` (`fetchPublicClinicConfig`), `lib/appointments/actions/public-booking.ts` (thin Server Action wrappers), `lib/appointments/actions/business-profile-internal.ts` (public-facing description/logo editing).

**APIs**
`public_hold_appointment_slot`, `public_confirm_appointment_hold`, `public_request_appointment_reschedule`, `public_cancel_appointment_slot`, `public_get_appointment_by_token` — all SECURITY DEFINER RPCs with `EXECUTE` revoked from `anon`/`authenticated` and reachable only via the service-role admin client, called from `app/api/appointments/*` route handlers (`availability`, `hold`, `confirm`, `reschedule`, `cancel`).

**AI Usage**
None.

**External Integrations**
None directly (email side-effects flow through Notifications, §10).

**Dependencies**
Availability computation (§7), Booking Engine primitives (§8, shares the RPC-and-exclusion-constraint race-safety mechanism), Notifications (§10, confirmation/reschedule/cancellation emails).

**Reusability Score**
Medium

**Generic Platform Candidate**
No

**Notes**
The *access-token-instead-of-login* authorization pattern (opaque per-record token authorizing a specific unauthenticated action) is reusable by any future public-facing, no-account-required flow (e.g. a public lead-capture or review-request confirmation link), but the booking-specific RPCs themselves are not.

---

## 13. Clinic Workspace Dashboard & Analytics

**Purpose**
Real, database-derived operational metrics for the business owner: KPIs (total/confirmed/completed/cancelled/rescheduled/no-show, completion/cancellation/no-show rates), a "today" operational panel, patient-type split, trend-over-time, per-practitioner performance, and (T-010) deeper insights (conversion rate, top practitioner, busiest day/service, patient growth, average booking lead time).

**Business Value**
Turns the platform from "a booking tool" into "an operational visibility tool" — the owner-facing proof that the AI Employee is actually working.

**Current Status**
Complete

**User Roles**
Any active business member (no owner/admin gate on viewing the dashboard itself).

**Main UI**
`app/appointments/workspace/page.tsx`.

**Database Tables**
`appointments`, `appointment_events`, `resources`, `services`, `contacts` (all read-only for this capability).

**Services**
`lib/appointments/workspace/dashboard.ts` (`computeDashboard`, `computeInsights`, `computePatientGrowth`, `computeDoctorPerformance`), `lib/appointments/workspace/period.ts`, `lib/appointments/workspace/calendar-range.ts`, `lib/appointments/workspace/queries.ts` (`fetchAppointmentsInRange` — the one shared appointment-reading function every workspace surface uses).

**APIs**
None — plain reads under RLS.

**AI Usage**
None (real aggregation, not AI-summarized or AI-generated).

**External Integrations**
None.

**Dependencies**
Booking & Scheduling Engine (§8) for the underlying data.

**Reusability Score**
Medium

**Generic Platform Candidate**
No

**Notes**
The *pattern* (a single shared read function every dashboard surface goes through, "real booking statuses" defined once and reused everywhere, `now`-injectable for testability) is a good template for a future generic Analytics shared service (see Shared Services, below), but the specific metrics (appointments, no-shows, practitioner utilization) are appointment-domain-specific.

---

## 14. Practitioner Experience ("My Schedule")

**Purpose**
A practitioner's own view of their day: today's/upcoming appointments, next appointment with a live countdown, new/existing/rescheduled/cancelled badges, a late-arrival indicator, and quick complete/no-show actions — gated by the resource-to-account link (§6).

**Business Value**
"No receptionist should need to manually remind practitioners" (T-010's stated goal) — satisfied by the practitioner having a real-time, self-serve view instead of relying on a human relaying it.

**Current Status**
Complete

**User Roles**
Any staff member whose account is linked to a `resources` row.

**Main UI**
`app/appointments/workspace/my-schedule/page.tsx`, `countdown.tsx`, `quick-actions.tsx`.

**Database Tables**
`appointments`, `appointment_events`, `resources`.

**Services**
`lib/appointments/workspace/practitioner-queries.ts` (`fetchLinkedResource`, `fetchPractitionerSchedule`).

**APIs**
None — plain reads under RLS.

**AI Usage**
None.

**External Integrations**
None.

**Dependencies**
Resource Management (§6, for the account link), Booking & Scheduling Engine (§8).

**Reusability Score**
Low

**Generic Platform Candidate**
No

**Notes**
Genuinely appointment-specific (countdown to a scheduled time, late-arrival). The underlying "which record on the platform belongs to me, the signed-in staff member" resolution pattern (`fetchLinkedResource`) is a reusable idea but is a two-line query, not something worth extracting as a service on its own.

---

## 15. Practitioner Analytics

**Purpose**
Per-practitioner deep-dive metrics: appointments/completed/cancelled/rescheduled/no-show/completion%, average bookings/day, appointments upcoming today, an 8-week and 6-month trend.

**Business Value**
Lets an owner evaluate individual practitioner performance/utilization, not just clinic-wide totals.

**Current Status**
Complete

**User Roles**
`owner`/`admin` in practice (reachable from the dashboard's practitioner table, which any active member can view, but the detail page itself has no additional role gate beyond normal tenant membership).

**Main UI**
`app/appointments/workspace/practitioners/[resourceId]/page.tsx`.

**Database Tables**
`appointments`, `appointment_events`, `resources`.

**Services**
`lib/appointments/workspace/practitioner-analytics.ts` (`computePractitionerAnalytics`).

**APIs**
None — plain reads under RLS.

**AI Usage**
None.

**External Integrations**
None.

**Dependencies**
Clinic Workspace Dashboard (§13, reuses `REAL_BOOKING_STATUSES`), Booking Engine (§8).

**Reusability Score**
Low

**Generic Platform Candidate**
No

**Notes**
Same reasoning as §13 — a good template for a generic Analytics shared service, but not itself generic.

---

## 16. External Calendar Sync (Design Only)

**Purpose**
One-way push of confirmed/rescheduled/cancelled appointments to a practitioner's external calendar (Google, Outlook) or a subscribable ICS feed (covers Apple Calendar, which has no separate API).

**Business Value**
Lets a practitioner see their AI-booked schedule inside the calendar app they already use daily, without needing to check the platform separately.

**Current Status**
Planned — `docs/appointment-ai/13-CALENDAR-SYNC-DESIGN.md` is a design document only. No code, schema, or dependency exists.

**User Roles**
N/A (not built).

**Main UI**
N/A.

**Database Tables**
None yet — a future `calendar_connections` table is designed, not created.

**Services**
None yet.

**APIs**
None yet.

**AI Usage**
None.

**External Integrations**
None yet (Google Calendar API v3, Microsoft Graph API, and plain ICS generation are the designed future integrations).

**Dependencies**
Booking & Scheduling Engine (§8), and explicitly designed to reuse the Notification Engine's outbox/retry pattern (§10) rather than invent a parallel one.

**Reusability Score**
Medium

**Generic Platform Candidate**
No

**Notes**
Included for completeness since it is explicitly designed, but nothing here exists in running code yet — do not treat any part of this as built.

---

## 17. Follow-up / Post-Visit Automation (Schema Only)

**Purpose**
Placeholder notification types (`follow_up`, `review_request`, `rebook_reminder`) for future post-appointment automation.

**Business Value**
Future: post-visit follow-up, review requests (feeding Review Management AI), and rebooking prompts.

**Current Status**
Planned — the `notification_jobs.notification_type` check constraint accepts these three values (migration `20260810090000`), but **zero code paths ever insert a row with any of them.** Pure schema readiness, explicitly instructed to not be activated this sprint.

**User Roles**
N/A (not built).

**Main UI**
None.

**Database Tables**
`notification_jobs` (shared with §10, no new table).

**Services**
None — no code references these types anywhere outside the CHECK constraint itself.

**APIs**
None.

**AI Usage**
None.

**External Integrations**
None yet.

**Dependencies**
Notification Engine (§10) — this would extend it, not replace it, when built.

**Reusability Score**
Low (not enough exists yet to assess)

**Generic Platform Candidate**
No

**Notes**
Listed separately from §10 specifically because "schema allows it" and "it works" are different claims — this audit does not credit unbuilt behavior.

---

## 18. AI Employee Catalogue / Platform Shell

**Purpose**
The landing surface where a signed-in user sees their business and which AI Employee(s) are active/configured.

**Business Value**
The core "AI Workforce" framing — a business should see and manage a roster of employees, not one hardcoded feature.

**Current Status**
Partial — `app/page.tsx` shows exactly one hardcoded card ("Appointment AI" with a ready/configuring status), not a real catalogue of activatable employee templates. There is no `employee_definitions`/`employee_assignments` table or equivalent anywhere in the schema (flagged explicitly in `lib/appointments/availability.ts`'s own code comment: minimum-notice/booking-horizon are hardcoded constants specifically *because* that configuration table doesn't exist yet). The platform navigation described in this project's root instructions (Overview, AI Employees, Knowledge, Channels, Conversations, Leads, Appointments, Reviews, Automations, Analytics, Team, Settings) does not exist as real navigation — only the Appointments-specific pages exist.

**User Roles**
All authenticated users.

**Main UI**
`app/page.tsx`.

**Database Tables**
None of its own (reads `businesses`/`business_memberships` via Business/Tenant Management, §2).

**Services**
`computeAppointmentReadiness` (§ readiness gate, part of §8's supporting code) is the only "employee status" concept that exists.

**APIs**
None.

**AI Usage**
None.

**External Integrations**
None.

**Dependencies**
Business/Tenant Management (§2).

**Reusability Score**
High (as a concept — the shell itself is nearly empty today)

**Generic Platform Candidate**
Yes

**Notes**
This is the single biggest structural gap between "what exists" and "what the product is supposed to be" per this project's own root documentation. It is listed here as a capability because a version of it exists and runs, but it should be read as the most under-built item in this entire audit, not a false "Partial" softening a "barely started."

---

## 19. Diagnostics

**Purpose**
An internal, flag-gated health-check endpoint verifying auth, database reachability, and tenant-resolution are wired correctly in a given deployment.

**Business Value**
Low direct business value; operational/deployment confidence tool.

**Current Status**
Complete

**User Roles**
Authenticated (any role); disabled entirely unless `DIAGNOSTICS_ENABLED=true`.

**Main UI**
None (JSON API only).

**Database Tables**
Reads `profiles` (existence check only).

**Services**
None dedicated — composes `hasAnyActiveMembership`/`listAccessibleBusinesses` from Business/Tenant Management (§2).

**APIs**
`app/api/diagnostics/route.ts` (`GET`).

**AI Usage**
None.

**External Integrations**
None.

**Dependencies**
Authentication (§1), Business/Tenant Management (§2).

**Reusability Score**
High

**Generic Platform Candidate**
Yes

**Notes**
Trivially reusable as-is by any product on the same Supabase/Next.js foundation — it contains no domain logic at all.

---

# Platform Candidates

Capabilities that should become reusable across products, and why:

1. **Authentication & Session Management (§1)** — already 100% product-agnostic. Zero changes needed to lift it into a shared platform package; every future AI Employee product needs exactly this.

2. **Business / Tenant Management (§2)**, specifically `is_business_member` and the `requireTenantContext`/`resolveSelectedBusiness` pattern — this is the authorization backbone every other capability's RLS policies and internal actions already depend on. Extracting it *first* (before any domain capability) is a precondition for extracting anything else cleanly, since domain RLS policies reference it directly.

3. **Audit Logging (§3)** — the schema and RPC are already generic (`event_type`, `business_id`, `metadata`); it is simply under-used relative to its own design intent. A shared Digital Rise platform needs exactly one audit log, not one per employee.

4. **Reminder & Notification Engine's dispatch/retry mechanism (§10)** — `notification_jobs` (as an outbox shape: type/channel/recipient/status/attempt_count/correlation_id/provider_message_id) plus `dispatch.ts`'s idempotent, capped-retry dispatcher is the strongest non-auth extraction candidate in the codebase. Every future employee that sends an external message (Lead Recovery AI follow-ups, Review Management AI review requests, any WhatsApp/SMS channel) needs this exact shape: create a job, attempt delivery, retry with a cap, never retry forever, preserve correlation IDs, store the provider's own message ID. The *content* (email templates) is domain-specific and should stay put; the *delivery mechanics* should not be re-built per employee.

5. **Diagnostics (§19)** — zero domain logic, trivially shared.

6. **AI Employee Catalogue / Platform Shell (§18)** — not because the current implementation is reusable (it's a single hardcoded card), but because this is *where* the shared platform's core navigation and employee-activation concept belongs, and it should be designed once, centrally, rather than duplicated per employee as each one is built.

7. **The access-token-instead-of-login authorization pattern** (used throughout §12) — not a standalone module today, but the *pattern* (opaque per-record token authorizing one specific unauthenticated action, verified server-side, never trusting client-supplied identity) is worth formalizing as a shared helper once a second unauthenticated, no-account flow is built (e.g. a public lead-capture confirmation link for Lead Generation AI).

---

# Domain Specific Capabilities

Capabilities that should remain unique to this product (Appointment AI) and not be generalized:

- **Location Management (§4)** — meaningful for physically-scheduled businesses; not every future employee has a "place."
- **Service Catalogue Management (§5)** — appointment-duration and capability-mapping specific.
- **Resource (Practitioner/Asset) Management (§6)** — clinic-staff-specific profile fields.
- **Availability Rules & Overrides (§7)** — the specific weekly-rule/override/15-minute-grid computation model.
- **Booking & Scheduling Engine (§8)** — the appointment state machine and its exclusion-constraint race-safety mechanism.
- **Public Booking Portal (§12)** — booking-specific RPCs and public page.
- **AI Reception Readiness Layer (§11)** — book/reschedule/cancel *an appointment* is inherently appointment-domain.
- **Clinic Workspace Dashboard & Analytics (§13)** and **Practitioner Analytics (§15)** — appointment-specific metrics (no-show rate, practitioner utilization).
- **Practitioner Experience / "My Schedule" (§14)** — countdown-to-appointment and late-arrival concepts don't generalize.
- **External Calendar Sync design (§16)** — calendar-of-appointments is inherently domain-specific, even though it's not built.
- **Follow-up / Post-Visit Automation schema (§17)** — post-appointment specific, even though unbuilt.

---

# Shared Services

Assessed against what actually exists today, not an idealized platform:

- **Authentication** — Exists, complete, generic (§1).
- **Knowledge** — Does not exist. No knowledge base, document store, or approved-content system exists anywhere in this codebase. (Per this project's own roadmap, Knowledge is a later development stage than what's been built.)
- **Notifications** — Exists, appointment-scoped today (§10), but built on a genuinely generic outbox/retry mechanism (see Platform Candidates §4 above).
- **Analytics** — Exists, appointment-scoped only (§13, §15). No cross-employee/platform-level analytics service exists.
- **Approvals** — Does not exist. No human-in-the-loop approval workflow, escalation queue, or approval-gated action exists anywhere in this codebase, despite being named in this project's own architecture rules ("Human escalation must be supported").
- **Activity** — Partially exists as `appointment_events` (§8) and `audit_events` (§3), but these are two separate, appointment-scoped and auth-scoped logs respectively — there is no single, cross-capability "activity feed" service.
- **AI** — Does not exist as a runtime capability. `ai-core.ts` (§11) is a readiness *service layer*, not an AI integration — no LLM provider, prompt, or conversation state exists in the codebase today.
- **CRM** — Partially exists as `contacts` (§9) — name/email/phone plus computed appointment history. No lead-stage tracking, deal/pipeline concept, or cross-employee customer record exists.
- **Scheduling** — Exists, but as Appointment AI's own booking engine (§7, §8), not a standalone scheduling service other employees could call independently of "book an appointment."
- **Workflow Engine** — Does not exist as a distinct system. Per `docs/20-Decisions.md`, it is architecturally separated from the Automation Engine in *intent*, but no code implements either as a named, general-purpose engine — sequencing/condition logic today is hand-written inline (e.g. the reminder worker's due-window logic), not expressed through a reusable engine.
- **Automation Engine** — Does not exist as a distinct system, for the same reason. `dispatch.ts`'s retry/outbox mechanism is the closest thing to "execute an already-approved external action reliably" that exists, and is the natural seed for a real Automation Engine (see Platform Candidates §4).

---

# Technical Debt

Things that should be consolidated:

1. **Two separate "which businesses can I access" resolution styles exist**: `resolveActiveBusinessOrRedirect` (`lib/appointments/context.ts`) and the inline pattern repeated in `lib/onboarding/actions.ts`, `lib/appointments/actions/workspace.ts` (`resolveBusinessOrRedirect`), and `app/page.tsx` (`requireUser` + `listAccessibleBusinesses` + take index 0, duplicated three times with near-identical code). These should consolidate into one shared helper before a second business-selection UI is ever built, or the duplication will need fixing in three-plus places at once.

2. **`getAuthorizedBusinessContext` in `lib/auth/tenant-context.ts` is dead code** — explicitly marked `@deprecated`, zero application callers, kept only "temporarily." Should be deleted, not carried forward.

3. **Two independent audit/activity logs** (`audit_events` via `lib/audit/log.ts`, and `appointment_events` via the booking RPCs) with no shared schema or shared query surface. Fine as separate concerns today (auth/tenant events vs. domain lifecycle events), but if a genuine cross-capability "Activity" shared service (see above) is ever built, these should be reconciled rather than becoming three, four, five separate logs as more employees are added.

4. **Multi-business support is schema-ready but UI-absent.** `business_memberships` already models many-to-many; nothing in the UI lets a user belong to, switch between, or be invited to a second business. This isn't "debt" in the sense of bad code, but it is a known gap between the data model's actual capability and what's reachable — worth resolving deliberately (a real business switcher) rather than accumulating more single-business assumptions (like `app/page.tsx`'s hardcoded `accessible.value[0]`) that would all need revisiting at once later.

5. **`RESEND_FROM_EMAIL` vs `EMAIL_FROM` env var naming inconsistency**, currently reconciled with a fallback (`getResendEnv()` reads `EMAIL_FROM ?? RESEND_FROM_EMAIL`) rather than a clean rename. Low urgency, but worth picking one name and removing the fallback once the deployment environment is stable.

6. **No formal Workflow/Automation Engine split exists in code**, despite being a named architectural rule (`docs/20-Decisions.md`). Every place that currently "decides something happened and then does an external action" (the reminder worker being the clearest example: decide a reminder is due, then dispatch it) does so as one function, not as two engines with a boundary between them. This works today at the current scale but should be revisited before a second, more complex automation (e.g. calendar sync, §16) is built on top of an ad hoc pattern instead of a real shared engine.

---

# Platform Extraction Recommendations

In priority order — earliest recommendations unblock the ones after them:

1. **Extract Authentication (§1) and Business/Tenant Management (§2) first**, as a single shared package/service. Every other capability in this codebase, and every future AI Employee, depends on `is_business_member` and the tenant-context resolution functions. This is the platform's foundation, not an optional shared service.

2. **Extract the Notification Engine's delivery mechanics (§10)** — specifically the `notification_jobs`-shaped outbox and `dispatch.ts`'s idempotent, capped-retry dispatcher — as a generic "reliable external action delivery" service, decoupled from email/appointment-specific content. Keep email *templates* (confirmation/reminder/reschedule text) as Appointment AI-owned content that calls into the shared delivery service, not the other way around. This is the second-highest-value extraction: it directly enables Lead Recovery AI, Review Management AI, and every future channel adapter without re-solving retry/idempotency each time.

3. **Formalize Audit Logging (§3) as the one shared activity/audit service**, and route new domain event logging (today split across `audit_events` and `appointment_events`) toward it going forward, per Technical Debt item #3 — before a third and fourth domain-specific event log accumulate as more employees are built.

4. **Design and build a real AI Employee Catalogue / Platform Shell (§18) before the second AI Employee ships.** Today's single hardcoded "Appointment AI" card on `app/page.tsx` will not scale to two employees, let alone seven. This should be designed centrally as a shared platform capability, not organically grown from Appointment AI's own landing page.

5. **Do not extract Scheduling/Availability/Booking (§6–§8, §12) or the Dashboard/Analytics capabilities (§13, §15) yet.** They are correct, well-tested, and appropriately domain-specific today. If a second scheduling-shaped employee is ever built (unlikely given the current roster — Lead Generation AI, Customer Support AI, etc. are not scheduling products), revisit only then; generalizing now would be speculative engineering against a requirement that doesn't exist yet.

6. **Treat Knowledge, Approvals, CRM (beyond `contacts`), Workflow Engine, and Automation Engine as genuinely unbuilt** — not as "capabilities to consolidate," since there is nothing yet to consolidate. These belong in a future audit once code exists for them, per this project's own documented development sequence (Knowledge and later stages come after the capabilities audited here).
