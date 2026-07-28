# MVP Scope, Deferrals, and Backlog

> **Purpose:** The single source of truth for what ships, what doesn't, in what order, and how "done" is proven. Every inclusion/deferral referenced elsewhere in this folder is collected here.
> **Scope:** Appointment AI Core + Clinic Configuration, Website channel only.
> **Status:** Blueprint v1. Commits to an exact sprint count per the approved Sprint Review recommendation.

## Exact MVP scope (included)

- Single active `location` per business.
- `services` and `resources` CRUD, `resource_services` capability mapping.
- Weekly recurring `availability_rules` per resource.
- Manual, one-off `availability_overrides` (blocks only).
- Race-safe slot booking via the exclusion constraint ([05-AVAILABILITY-ENGINE.md](05-AVAILABILITY-ENGINE.md)).
- Full 10-state booking state machine ([04-BOOKING-STATE-MACHINE.md](04-BOOKING-STATE-MACHINE.md)), including visitor-initiated reschedule and cancellation via a signed email link.
- Website booking flow, both entry points ([07-WEBSITE-EXPERIENCE.md](07-WEBSITE-EXPERIENCE.md)).
- Confirmation, reschedule, and cancellation notification emails (`notification_jobs`, Resend).
- Minimal clinic staff workspace ([08-CLINIC-WORKSPACE.md](08-CLINIC-WORKSPACE.md)): configuration, availability, appointments list, appointment timeline, manual booking.
- Clinic Configuration package (terminology, default services, default policy copy — [06-CLINIC-CONFIGURATION.md](06-CLINIC-CONFIGURATION.md)).
- AI/deterministic boundary enforcement ([09-AI-SAFETY-BOUNDARIES.md](09-AI-SAFETY-BOUNDARIES.md)).
- Full tenant isolation and audit coverage on every new table, per the existing project-wide standard (`docs/implementation/08-SECURITY-AND-TENANCY.md`).

## Exact deferrals (explicitly out of MVP, not silently assumed)

- Multi-location businesses.
- Recurring/holiday availability overrides (manual re-entry only).
- Resource-specific timezones independent of location.
- Waitlists.
- Smarter resource assignment (round-robin, load balancing) beyond "any available = first open."
- Payments and deposits.
- Reminder notifications (a scheduled-job mechanism, distinct from the transactional notifications already in scope).
- External calendar sync (Google Calendar, Outlook) — already deferred at the platform level per `docs/20-Decisions.md` (2026-07-20).
- Resource capacity > 1 and multi-resource bookings — a real Core limitation, see [02-CORE-ARCHITECTURE.md](02-CORE-ARCHITECTURE.md) "known gap."
- Calendar/grid staff UI (list view only).
- Recurring appointment series.
- Configurable intake form fields beyond name/contact + free-text notes.
- Automatic `completed`/`no_show` marking (staff-manual only).
- Email, WhatsApp, and Phone as *booking* channels (Email remains transactional-only; WhatsApp/Phone are unbuilt for this employee, matching the existing platform-wide sequencing in `docs/implementation/07-MVP-CHANNEL-CONTRACTS.md`).
- Any second industry configuration beyond Clinic.

## Relationship to the existing generic MVP plan

`docs/implementation/09-IMPLEMENTATION-BACKLOG.md` Sprint 5 (T-021–T-025) sketched a generic, lighter-weight appointment feature as part of the original Lead Generation AI + Appointment AI joint MVP plan. This blueprint **supersedes and refines** that sprint's scope specifically for Appointment AI — the schema in [03-DATA-MODEL.md](03-DATA-MODEL.md) is more detailed (adds `locations`, `resources`, `resource_services`, `availability_overrides`, `appointment_events`, `notification_jobs`, and a full 10-state machine where the old plan had an implicit `confirmed`/`rescheduled`/`cancelled` status only). T-001–T-020 and T-026–T-036 (identity, tenancy, knowledge, conversation, Lead Generation AI, Email, analytics, security review) are **unaffected** and remain the correct plan for those concerns.

## First 10 implementation tasks

Numbered `AC-0xx` (Appointment Core) to avoid colliding with the existing `T-0xx` numbering, and sequenced to put the highest-risk component (concurrency) first, per the approved Sprint Review's risk ordering.

| # | Task | Depends on | Proves |
|---|---|---|---|
| AC-001 | Migrate `locations`, `services`, `resources`, `resource_services`, `availability_rules`, `availability_overrides` with RLS | T-001–T-002 (existing tenancy foundation) | Configuration schema exists and is tenant-isolated |
| AC-002 | Migrate `appointments` with the exclusion constraint (`btree_gist`), `appointment_events`, `notification_jobs` | AC-001 | The concurrency guarantee exists at the schema level before any code depends on it |
| AC-003 | **Concurrency test**: parallel hold/confirm attempts on the same resource/time, asserting exactly one succeeds | AC-002 | The core promise of this whole blueprint is real, not theoretical, before another line of product code is written |
| AC-004 | Availability computation function ([05-AVAILABILITY-ENGINE.md](05-AVAILABILITY-ENGINE.md) slot generation, incl. timezone/DST test cases) | AC-001 | Slot offering is correct, independent of any UI |
| AC-005 | Booking state machine implementation (all 10 states, transition validation, invalid-transition rejection) | AC-002, AC-004 | [04-BOOKING-STATE-MACHINE.md](04-BOOKING-STATE-MACHINE.md) is real code, not just a diagram |
| AC-006 | Clinic Configuration seed (terminology, default services, default policy values) applied on employee activation | AC-001 | [06-CLINIC-CONFIGURATION.md](06-CLINIC-CONFIGURATION.md) is real, not aspirational |
| AC-007 | Configuration UI (locations, services, resources, availability) in the Clinic Workspace | AC-001, AC-006 | A clinic owner can self-serve setup without engineering help |
| AC-008 | Website booking flow (both entry points, all 10 steps, all edge states) | AC-004, AC-005 | [07-WEBSITE-EXPERIENCE.md](07-WEBSITE-EXPERIENCE.md) is demoable end to end |
| AC-009 | Confirmation/reschedule/cancellation notification wiring (Resend) | AC-005 | A real customer gets a real email for a real booking |
| AC-010 | Appointments list, appointment timeline, manual staff booking in the Clinic Workspace | AC-005, AC-007 | A clinic can actually operate day to day, not just accept bookings blind |

Tasks beyond AC-010 (security review pass specific to this domain, seeded demo business, production hardening) are sequenced in the sprint plan below rather than individually detailed here, mirroring how `docs/implementation/09-IMPLEMENTATION-BACKLOG.md` handles Sprint 8.

## Acceptance criteria

MVP is "done" when: AC-003's concurrency test passes reliably (not flaky) in CI; a full booking-to-confirmation-to-cancellation-or-reschedule journey passes as an automated end-to-end test against a seeded demo clinic; the mandatory tenant-isolation test (`docs/implementation/08-SECURITY-AND-TENANCY.md`) passes against every new table in [03-DATA-MODEL.md](03-DATA-MODEL.md); and a non-engineer can complete the Clinic Workspace configuration flow (AC-006–AC-007) unassisted in a supervised usability check.

## Sprint count — committed

**4 implementation sprints**, at the same granularity as `docs/implementation/10-MVP-SPRINT-PLAN.md`'s existing sprints (a cohesive task group, not a fixed calendar length):

- **Sprint A — Schema and the race-safety guarantee.** AC-001–AC-004. Exit: AC-003's concurrency test is green.
- **Sprint B — Booking flow and state machine.** AC-005, AC-008. Exit: a full booking completes live through the Website widget against seeded test data.
- **Sprint C — Clinic self-service and notifications.** AC-006, AC-007, AC-009, AC-010. Exit: a clinic owner can configure their own setup and manage bookings without engineering help; confirmation/reschedule/cancellation emails are real. **This is the pilot-readiness milestone** — see [11-CLINIC-PILOT.md](11-CLINIC-PILOT.md).
- **Sprint D — Security and production hardening.** Domain-specific pass over `docs/implementation/08-SECURITY-AND-TENANCY.md` against the actual built tables, rate limiting on the booking endpoint, seeded demo business, load-test the exclusion constraint under higher concurrency than AC-003's baseline test. **This is the production-readiness milestone.**

## Demo-, pilot-, and production-readiness, distinguished

| Readiness | After | What's true |
|---|---|---|
| **Demo-ready** | Sprint B | A scripted/seeded business completes a full booking live in front of a prospect. Real engine, test data, rough edges in error states acceptable. |
| **Pilot-ready** | Sprint C | A real clinic configures their own services/resources/hours and takes real bookings from real website visitors; staff manage bookings in the workspace. Single location, no reminders, team monitors closely. |
| **Production-ready** | Sprint D | Domain-specific security review passed, booking endpoint rate-limited, concurrency proven under load — ready for a self-serve clinic beyond a hand-held pilot. |
