# MVP Sprint Plan

> **Purpose:** Sequence the 36 tasks in [09-IMPLEMENTATION-BACKLOG.md](09-IMPLEMENTATION-BACKLOG.md) into a controlled, dependency-respecting sprint order.
> **Scope:** The first production release only (Lead Generation AI + Appointment AI, Website + Email).
> **Status:** Recommended plan, not started. This follows the sprint sequence given in this task's instructions, since the codebase audit ([01-CURRENT-CODEBASE-AUDIT.md](01-CURRENT-CODEBASE-AUDIT.md)) found nothing that would justify a different order — there is no existing code whose shape should change the sequence.

## Why this order and not another

The dependency chain in [02-BLUEPRINT-TRACEABILITY.md](02-BLUEPRINT-TRACEABILITY.md) ("Cross-cutting dependency order") is strict: tenancy before knowledge, knowledge before conversations, conversations before employees, Lead Generation AI before Appointment AI (handoff direction), and both employees before the second channel (Email) — because Email should reuse the same employee runtimes and Conversation Engine rather than duplicate them. Nothing in the empty repository provides a reason to deviate from the sequence given in this task's instructions.

## Sprint 1 — Authentication, authorization, tenant model, business creation, business membership, audit foundation

- **Tasks:** T-001, T-002, T-003, T-004, T-005, T-006
- **Goal:** A user can sign up, create a business, invite a teammate, and it is provable that no other business can see that data.
- **Exit criteria:** [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md) Steps 1–2 pass manually; T-006's tenant-isolation suite passes in CI.
- **Do not start Sprint 2 before this passes** — every later sprint depends on it.

## Sprint 2 — Knowledge-source foundation, business profile, approved FAQs, knowledge retrieval, knowledge testing

- **Tasks:** T-007, T-008, T-009, T-010 (business profile fields are a small addition to T-005's business record, not a separate task)
- **Goal:** A business can enter and approve knowledge, and it's retrievable by semantic query.
- **Exit criteria:** [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md) Steps 3–4 pass manually; T-010's fixture is available for Sprint 4.

## Sprint 3 — Conversation model, message model, website widget, widget configuration

- **Tasks:** T-011, T-012, T-013, T-014
- **Goal:** A real visitor can send a message through an embedded widget and have it stored as a conversation, even before any employee answers it.
- **Exit criteria:** [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md) Steps 5–6 pass manually against a real embedded widget on a test page.

## Sprint 4 — Lead Generation AI runtime, lead capture, lead qualification, escalation

- **Tasks:** T-015, T-016, T-017, T-018, T-019, T-020
- **Goal:** Lead Generation AI answers real questions from approved knowledge, captures contacts, creates qualified leads, and escalates correctly when it can't help.
- **Exit criteria:** [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md) Steps 7–10 and 17 (escalation path) pass manually and via automated integration tests.

## Sprint 5 — Availability model, Appointment AI, booking, confirmation

- **Tasks:** T-021, T-022, T-023, T-024, T-025
- **Goal:** A qualified lead can be booked into a real appointment slot, with no possibility of a double-booking.
- **Exit criteria:** [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md) Steps 11–13 pass manually; T-023's concurrency test passes.

## Sprint 6 — Email channel, notifications, retries, delivery tracking

- **Tasks:** T-026, T-027, T-028, T-029
- **Goal:** The entire journey built in Sprints 3–5 works identically when the customer reaches out by email instead of website chat, and the visitor and business both receive reliable email notifications.
- **Exit criteria:** [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md) Steps 14–15 pass manually over both Website and Email; a full email-originated conversation completes Steps 6–17 successfully.

## Sprint 7 — Analytics, employee activity, operational dashboard, error monitoring

- **Tasks:** T-030, T-031, T-032
- **Goal:** The business (and the team building the product) can see what happened, in aggregate, and be alerted when something breaks.
- **Exit criteria:** [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md) Step 16 passes; a forced error is visible in error monitoring within expected latency.

## Sprint 8 — Security review, end-to-end testing, seeded demo business, deployment readiness

- **Tasks:** T-033, T-034, T-035, T-036
- **Goal:** The full 17-step journey is automated, security-reviewed, demoable, and deployable.
- **Exit criteria:** `docs/24-Release-Checklist.md` passes in full; T-033's automated suite is green in CI; T-034's security review has no open, unlogged gaps.

## After MVP (explicitly out of this plan)

Per [02-BLUEPRINT-TRACEABILITY.md](02-BLUEPRINT-TRACEABILITY.md) and `docs/16-Roadmap.md`, the following are deliberately **not** in any sprint above:

- WhatsApp and Phone channel adapters (build immediately after Sprint 8 stabilizes in production, per this task's instructions — not before).
- Review Management AI, Lead Recovery AI, Marketing Campaign AI, Knowledge Governance AI.
- The Marketplace and Industry Operating Systems layers.
- Billing.
- A full RBAC/permissions system beyond the MVP role enum.
- Reminders for booked appointments (explicitly flagged as a gap in [06-MVP-EMPLOYEE-CONTRACTS.md](06-MVP-EMPLOYEE-CONTRACTS.md), not silently assumed).
- Data export and data deletion tooling (flagged as gaps in [08-SECURITY-AND-TENANCY.md](08-SECURITY-AND-TENANCY.md); should be prioritized early post-MVP given legal exposure, even though they're not in the 8 sprints above).

## Adjusting this plan

Per this task's instruction, this order should only change if the repository proves a different order is safer. Re-evaluate this plan if, during Sprint 1, the chosen database/auth provider (once ratified in `docs/20-Decisions.md`) turns out to impose a different natural sequence — but do not reorder speculatively before that.
