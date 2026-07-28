# Appointment AI — Product Contract

> **Purpose:** Define Appointment AI as a reusable product — one responsibility, deliberately generic, with a named first public configuration.
> **Scope:** Product definition only. Architecture boundary in [02-CORE-ARCHITECTURE.md](02-CORE-ARCHITECTURE.md); schema in [03-DATA-MODEL.md](03-DATA-MODEL.md); behavior in [04-BOOKING-STATE-MACHINE.md](04-BOOKING-STATE-MACHINE.md) and [05-AVAILABILITY-ENGINE.md](05-AVAILABILITY-ENGINE.md).
> **Status:** Blueprint v1 for this employee. Not a permanent contract — see [00-START-HERE.md](00-START-HERE.md) on revision discipline.

## 1. Naming

- **Internal product:** Appointment AI (unchanged from `docs/05-AI-Employees.md` — the Operations-category employee: "Identifies booking intent, collects the details needed to schedule, and creates an appointment request").
- **Internal engineering term for the reusable engine:** **Appointment AI Core** — the generic domain model, state machine, and availability engine defined in this folder. Used only in technical docs; never a second public product name.
- **First public configuration:** **Clinic Appointment AI** — Appointment AI Core plus the Clinic Configuration package ([06-CLINIC-CONFIGURATION.md](06-CLINIC-CONFIGURATION.md)). This is what a clinic sees and buys. There is no public "Appointment AI Core" product — a customer always gets Core plus exactly one industry configuration.

## 2. Responsibility statement

Identify booking intent, offer real available time with a specific bookable person or resource, collect the details needed to confirm, and create a race-safe appointment — for any business whose service is delivered in scheduled, resource-bound time blocks. This does not change per industry; only the vocabulary and configuration around it do.

## 3. Reusability scope

Designed to be correct for **Clinics** now and **plausibly** correct, without a rebuild, for: dentists, salons, spas, restaurants, cleaning companies, daycares (tour/trial-day booking, not enrollment), consultants, and veterinary clinics. "Plausibly correct" is deliberately weaker than "proven" — see [02-CORE-ARCHITECTURE.md](02-CORE-ARCHITECTURE.md) for exactly what generalizes and what remains an open question until a second industry is a real customer. No industry beyond Clinics is built, configured, or validated in this blueprint.

## 4. What it does (capabilities)

- Recognizes booking intent inside a conversation (own detection, or received as a handoff from Lead Generation AI).
- Looks up real availability for a requested service, computed from configured schedules minus existing bookings — never a guess, never a stale cache.
- Offers concrete time options in the visitor's apparent time zone.
- Holds a selected slot against double-booking while the visitor completes the booking.
- Creates a confirmed appointment and triggers a confirmation notification.
- Handles visitor-initiated cancellation and reschedule.
- Escalates to a human when it cannot confidently proceed.

## 5. What it explicitly does not do

- Does not answer general business questions (stays Lead Generation AI's / Customer Support AI's job even mid-handoff — see `docs/05-AI-Employees.md`).
- Does not take payment or a deposit (deferred, [10-MVP-BACKLOG.md](10-MVP-BACKLOG.md)).
- Does not manage a resource's personal calendar outside the platform (no Google/Outlook sync in MVP — the internal model is the source of truth, per `docs/20-Decisions.md`, 2026-07-20).
- Does not decide *whether* a business should offer a given service — that's business configuration, done by a human, not the AI.
- Does not assert that a booking succeeded — only deterministic code, never the model, confirms a booking. See [09-AI-SAFETY-BOUNDARIES.md](09-AI-SAFETY-BOUNDARIES.md).

## 6. Inputs required to activate

At least one `location`, one `service`, one `resource` capable of that service, and at least one `availability_rule` for that resource — enforced the same way knowledge-entry existence gates Lead Generation AI activation in `docs/implementation/03-FIRST-PRODUCTION-SLICE.md` Step 5.

## 7. Outputs

Offered time slots (not persisted), a `appointments` row, an `appointment_events` trail, a confirmation notification job, and the standard audit/analytics events every employee action produces per `docs/03-Architecture.md`.

## 8. Channels (v1 scope for this blueprint)

**Website only.** Email, WhatsApp, and Phone remain v1-architecture channels per `docs/04-Channels.md`, but this blueprint scopes only Website — consistent with the discipline of designing deeply where decisions are expensive to reverse (the booking domain model, not channel breadth) and not over-building ahead of validation. Email is transactional-only in this blueprint (confirmation/cancellation/reschedule notices), not a two-way booking channel yet. Website is a channel binding on the Appointment AI employee, never a separate "Website AI" employee — see `docs/04-Channels.md`.

## 9. Relationship to Lead Generation AI

Unchanged from `docs/implementation/06-MVP-EMPLOYEE-CONTRACTS.md`: a handoff is a Workflow Engine decision, never a direct function call between the two employees' code. Appointment AI Core must work standalone (a business could run Appointment AI without Lead Generation AI — e.g., a "Book Now" button with no conversational lead-qualification step first) and this blueprint's Website experience ([07-WEBSITE-EXPERIENCE.md](07-WEBSITE-EXPERIENCE.md)) is written to support both entry points.

## 10. Success criteria

Appointment AI Core is "working" when: a real clinic can configure its own services/resources/hours without engineering help, a real website visitor can complete a booking end to end with zero possibility of a double-booking, the clinic can see and manage that booking in a minimal workspace, and the same domain model (not the same UI copy — the same underlying tables and state machine) is defensible on paper for at least one non-clinic industry from §3 without a schema change. See [10-MVP-BACKLOG.md](10-MVP-BACKLOG.md) for the exact, testable acceptance criteria this maps to.
