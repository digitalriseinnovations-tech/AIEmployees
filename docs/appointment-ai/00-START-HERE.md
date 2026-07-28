# Appointment AI Core — Blueprint v1

> **Purpose:** Entry point and reading order for the Appointment AI Core blueprint — the design for the first sellable AI Employee.
> **Scope:** This entire `docs/appointment-ai/` folder. Does not itself contain design content — see the linked files.
> **Status:** Blueprint v1, approved via Sprint Review (T-004). Documentation only — no application code, migration, package, route, or commit exists yet for anything described here.

## Why this folder exists

`CLAUDE.md` and `docs/16-Roadmap.md` end generic platform-foundation development after authentication/tenancy/onboarding (T-001–T-003) and move into the first sellable AI Employee. Company direction: **Reusable AI Employee Core → Industry Configuration → Industry Experience → AI Workforce → Industry Operating System → AI Employee Marketplace.** Internally the product being built is **Appointment AI**; publicly, the first offer is **Clinic Appointment AI** — Appointment AI Core plus the Clinic Configuration package. This folder is the complete design for both, before any of it is built.

## Revision discipline — this is Blueprint v1, not a permanent contract

Every document in this folder should be revised, not treated as frozen, once real implementation or a real pilot clinic (see [11-CLINIC-PILOT.md](11-CLINIC-PILOT.md)) proves a decision wrong. The one part of this blueprint that should change reluctantly is the Core/Configuration boundary in [02-CORE-ARCHITECTURE.md](02-CORE-ARCHITECTURE.md) and the schema in [03-DATA-MODEL.md](03-DATA-MODEL.md) — those are the expensive-to-reverse decisions this blueprint deliberately spent the most design effort on. Everything else (UI flow details, default copy, the pilot clinic choice) is cheap to revise and should be, freely, as real usage teaches better answers.

## Reading order

1. [01-PRODUCT-CONTRACT.md](01-PRODUCT-CONTRACT.md) — what Appointment AI is, is not, and requires to activate.
2. [02-CORE-ARCHITECTURE.md](02-CORE-ARCHITECTURE.md) — the Core-vs-Configuration boundary that makes this reusable across industries.
3. [03-DATA-MODEL.md](03-DATA-MODEL.md) — the tenant-owned schema, including which candidate tables were rejected and why.
4. [04-BOOKING-STATE-MACHINE.md](04-BOOKING-STATE-MACHINE.md) — the 10 states an appointment moves through.
5. [05-AVAILABILITY-ENGINE.md](05-AVAILABILITY-ENGINE.md) — race-safe slot computation, the highest-technical-risk component in this blueprint.
6. [06-CLINIC-CONFIGURATION.md](06-CLINIC-CONFIGURATION.md) — the first, and only, industry configuration package.
7. [07-WEBSITE-EXPERIENCE.md](07-WEBSITE-EXPERIENCE.md) — the visitor-facing booking flow and its edge states.
8. [08-CLINIC-WORKSPACE.md](08-CLINIC-WORKSPACE.md) — the minimal staff-facing surface.
9. [09-AI-SAFETY-BOUNDARIES.md](09-AI-SAFETY-BOUNDARIES.md) — what the model may and may not do.
10. [10-MVP-BACKLOG.md](10-MVP-BACKLOG.md) — exact scope, deferrals, the first 10 implementation tasks, sprint count, acceptance criteria.
11. [11-CLINIC-PILOT.md](11-CLINIC-PILOT.md) — first target clinic, pilot offer, outreach milestones.
12. [12-VENDOR-DECISIONS.md](12-VENDOR-DECISIONS.md) — every named vendor, evaluated and (almost entirely) rejected for now.

## Relationship to existing documentation

This blueprint **refines and supersedes** the Appointment-AI-specific portions of the earlier generic MVP plan — specifically `docs/implementation/09-IMPLEMENTATION-BACKLOG.md` Sprint 5 (T-021–T-025) and the appointment-related entries in `docs/implementation/04-DATABASE-IMPLEMENTATION-PLAN.md` and `docs/implementation/06-MVP-EMPLOYEE-CONTRACTS.md` — with a materially deeper schema, a full state machine, and a proven concurrency mechanism, per [10-MVP-BACKLOG.md](10-MVP-BACKLOG.md) "Relationship to the existing generic MVP plan." It does **not** change anything about Lead Generation AI, the Website/Email channel contracts, tenancy, or the identity/auth foundation already built in T-001–T-003 — this blueprint is additive to that work, not a revision of it. It operates entirely within the six-layer architecture and seven-employee catalogue frozen in Blueprint v1.1 (`docs/20-Decisions.md`, 2026-07-18) — Appointment AI remains the Operations-category employee defined in `docs/05-AI-Employees.md`; nothing here proposes a new employee, a new channel, or a new architecture layer.

## Key numbers, for quick reference

- **Sprint count committed:** 4 (Sprint A–D, see [10-MVP-BACKLOG.md](10-MVP-BACKLOG.md)).
- **First coding task:** AC-001 (migrate the configuration schema), immediately followed by AC-002–AC-003 (the exclusion constraint and its concurrency test) before any product-facing code.
- **First pilot clinic type:** Physiotherapy (chiropractic as an equally-qualified backup) — [11-CLINIC-PILOT.md](11-CLINIC-PILOT.md).
- **Outreach can start now; a real clinic should not touch the product before pilot-ready (end of Sprint C).**
