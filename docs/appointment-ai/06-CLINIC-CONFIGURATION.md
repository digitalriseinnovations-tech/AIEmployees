# Clinic Configuration

> **Purpose:** Define exactly what "Clinic Appointment AI" adds on top of Appointment AI Core — the first, and for this blueprint the only, industry configuration package.
> **Scope:** Configuration content only. If a decision here would require a schema change, it belongs in [03-DATA-MODEL.md](03-DATA-MODEL.md)/[02-CORE-ARCHITECTURE.md](02-CORE-ARCHITECTURE.md) instead — see the Core/Configuration rule there.
> **Status:** Blueprint v1.

## What "Clinic Configuration" actually is

Not a separate product, not a separate codebase, not a separate table beyond ordinary configuration values. It is: a set of default labels, a default service catalogue, and default policy values applied to a business's Appointment AI `employee_assignment` when a business selects "Clinic" during onboarding. Every value is editable by the clinic owner afterward — the configuration is a starting point, never an enforced constraint.

## Terminology overrides

Stored as string values in `employee_assignments.config` (see [03-DATA-MODEL.md](03-DATA-MODEL.md), "Rejected tables"), applied wherever the product would otherwise show a generic Core term:

| Core term | Clinic default label |
|---|---|
| Resource | Practitioner |
| Customer / Contact | Patient |
| Service | Consultation type |
| Location | Clinic |

## Default service catalogue (suggested, editable)

Seeded as ordinary `services` rows on activation, not hard-coded behavior:

- **New Patient Consultation** — 45 min, `buffer_after_minutes: 10`.
- **Follow-up Visit** — 20 min, no buffer.

Two services, deliberately minimal. A clinic with a more complex service list (specific procedures, assessments) adds them the same way any business adds a service — this is not a clinic-specific code path, it's the same `services` CRUD every industry configuration would use, just pre-populated differently.

## Default policy values

- **Minimum notice:** 2 hours (matches [05-AVAILABILITY-ENGINE.md](05-AVAILABILITY-ENGINE.md)'s Core default — no clinic-specific override for MVP; clinics didn't surface a reason to differ during this design pass).
- **Booking horizon:** 60 days (Core default).
- **Cancellation policy copy** (display-only, not enforced by code for MVP): "Please cancel at least 24 hours in advance." No penalty/fee logic exists — this is informational text shown in the confirmation email and cancellation flow, not a rule the state machine checks. Enforcing an actual cancellation-fee rule is out of scope (would require payments, already deferred per [10-MVP-BACKLOG.md](10-MVP-BACKLOG.md)).

## Intake fields

**None beyond name + contact info for MVP.** A clinic-specific intake question ("reason for visit," insurance details) was considered and explicitly deferred: it would require a configurable-form schema (a real, non-trivial Core feature — dynamic form fields tied to a service) that no other industry in the reusability mapping obviously needs in the same shape, and building it now for Clinics alone risks exactly the premature, industry-specific coupling this blueprint's discipline exists to prevent. A "reason for visit" is instead captured as a free-text `notes` field on the booking (already in [03-DATA-MODEL.md](03-DATA-MODEL.md)'s `appointments.notes`, entered by the visitor if the conversation naturally surfaces it, not a required structured field).

## Escalation copy

Clinic-specific escalation phrasing (e.g., "If this is urgent, please call the clinic directly rather than waiting for a reply") is configuration text on the employee assignment, following the same escalation *rules* already defined in `docs/implementation/06-MVP-EMPLOYEE-CONTRACTS.md` for Appointment AI generally — Clinic Configuration changes the wording, never the underlying escalation logic.

## What Clinic Configuration explicitly does not add

- No new tables.
- No new state-machine states or transitions.
- No clinic-specific code path in the availability engine, booking flow, or Automation Engine — every clinic-specific behavior above is either a label, a seeded default row, or display copy. If a future requirement can't be expressed this way, that is a signal the Core/Configuration boundary itself needs revisiting (per [00-START-HERE.md](00-START-HERE.md)'s revision discipline), not a reason to special-case Clinics in code.
