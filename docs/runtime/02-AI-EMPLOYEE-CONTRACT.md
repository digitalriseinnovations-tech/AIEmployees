# AI Employee Contract

> **Purpose:** The one shape every employee exposes, so the runtime, the dashboard, and future tooling can treat any employee generically without inspecting its internals.
> **Scope:** The contract's fields and what each means. Not a schema — most fields are already satisfied by existing tables/docs; see the mapping at the end of each field.
> **Status:** Blueprint v1. Worked example throughout is Appointment AI, since it's the first (and only) implemented instance of this contract.

## Why a contract, not just a convention

`docs/implementation/06-MVP-EMPLOYEE-CONTRACTS.md` already documents Lead Generation AI and Appointment AI this way informally, field by field, without naming the fields as a reusable shape. This document names that shape once, so the *next* employee's design doc is written by filling in the same 13 fields, not by reinventing which questions matter.

## The 13 fields

### 1. Identity
Which employee template this is, and which version of it this instance was created from. *Appointment AI:* `employee_definitions` row "Appointment AI," versioned — matches `docs/10-Database.md`'s existing templates-vs-instances split.

### 2. Purpose
The one-sentence responsibility statement, unchanged from activation to activation. *Appointment AI:* "Identifies booking intent, collects the details needed to schedule, and creates an appointment request" (`docs/05-AI-Employees.md`).

### 3. Capabilities
What it can do, in plain terms — the "allowed actions" list already required by `docs/implementation/06-MVP-EMPLOYEE-CONTRACTS.md`. *Appointment AI:* offer availability, hold and confirm a slot, reschedule, cancel, escalate — per [docs/appointment-ai/01-PRODUCT-CONTRACT.md](../appointment-ai/01-PRODUCT-CONTRACT.md) §4.

### 4. Inputs
What the pipeline's Conversation/Intent stages feed it. *Appointment AI:* conversation context, a recognized booking intent, computed availability (never raw calendar data — per [docs/appointment-ai/09-AI-SAFETY-BOUNDARIES.md](../appointment-ai/09-AI-SAFETY-BOUNDARIES.md)).

### 5. Outputs
What records/events it produces. *Appointment AI:* an `appointments` row, `appointment_events`, `notification_jobs`, the standard audit/analytics events — [docs/appointment-ai/01-PRODUCT-CONTRACT.md](../appointment-ai/01-PRODUCT-CONTRACT.md) §7.

### 6. Configuration
What a business must/can set. Required-to-activate values gate `Configuring → Ready` (§1 of [01-AI-EMPLOYEE-RUNTIME.md](01-AI-EMPLOYEE-RUNTIME.md)); optional values are tunable afterward. *Appointment AI:* required — at least one location, service, resource, availability rule ([docs/appointment-ai/01-PRODUCT-CONTRACT.md](../appointment-ai/01-PRODUCT-CONTRACT.md) §6); optional — minimum notice, booking horizon, terminology overrides ([docs/appointment-ai/06-CLINIC-CONFIGURATION.md](../appointment-ai/06-CLINIC-CONFIGURATION.md)).

### 7. Business rules
Employee-specific logic that isn't a generic runtime concern — deliberately **not** run through a shared "Business Rules Engine" (rejected in [01-AI-EMPLOYEE-RUNTIME.md](01-AI-EMPLOYEE-RUNTIME.md) §3.). *Appointment AI:* the entire booking state machine ([docs/appointment-ai/04-BOOKING-STATE-MACHINE.md](../appointment-ai/04-BOOKING-STATE-MACHINE.md)) and availability computation ([docs/appointment-ai/05-AVAILABILITY-ENGINE.md](../appointment-ai/05-AVAILABILITY-ENGINE.md)) live here, owned entirely by this employee.

### 8. Actions
The Automation Engine's allow-listed function surface this employee may call — the actual enforcement point per `docs/implementation/08-SECURITY-AND-TENANCY.md`'s "Tool permissions." *Appointment AI:* hold, confirm, reschedule, cancel, send confirmation/reschedule/cancellation notification — nothing else is callable, regardless of what a conversation seems to ask for ([docs/appointment-ai/09-AI-SAFETY-BOUNDARIES.md](../appointment-ai/09-AI-SAFETY-BOUNDARIES.md)).

### 9. Escalations
When this employee hands off to a human, and via the shared Human Escalation Manager (§3, [01-AI-EMPLOYEE-RUNTIME.md](01-AI-EMPLOYEE-RUNTIME.md)) *how*. *Appointment AI:* no availability within horizon, unconfigured appointment type requested, two consecutive booking failures, explicit human request — `docs/implementation/06-MVP-EMPLOYEE-CONTRACTS.md`'s existing rules, unchanged.

### 10. Audit events
The full set of state-transition events this employee emits. *Appointment AI:* the `appointment.*` events in [docs/appointment-ai/03-DATA-MODEL.md](../appointment-ai/03-DATA-MODEL.md), mirrored into `appointment_events`, `workflow_events`/`automation_runs`, and `audit_logs` per the existing three-way split (`docs/10-Database.md`, "Logging table shape").

### 11. Metrics
The employee's own definitions layered on top of the generic runtime metrics (§8, [01-AI-EMPLOYEE-RUNTIME.md](01-AI-EMPLOYEE-RUNTIME.md)). *Appointment AI:* booking completion rate, reschedule/cancellation rate, no-double-booking rate (must be 100%), handoff-to-confirmed latency — `docs/implementation/06-MVP-EMPLOYEE-CONTRACTS.md`'s existing success metrics.

### 12. Health status
Live: `healthy` / `degraded` / `down`, based on whether this employee's dependencies (Automation Engine, model provider, and for Appointment AI specifically the database's exclusion-constraint path) are currently reachable. Drives the lifecycle's `Ready → Maintenance` transition automatically; nothing else does.

### 13. Configuration status / Readiness status
Two related but distinct booleans, both derived, neither stored redundantly:
- **Configuration status** (`incomplete` / `complete`) — has §6's required configuration been supplied. Gates `Configuring → Ready`.
- **Readiness status** (`ready` / `not_ready`) — can this instance accept new work *right now*: `complete` configuration **and** `healthy` status **and** lifecycle state `= Ready`. An employee can be fully configured and still not-ready (e.g., `Paused`, or `Ready` but currently `degraded`) — these are different questions and a dashboard showing only one would hide real operational state.

## What this contract is not

Not a database table. Fields 1, 2, 6 map to existing rows (`employee_definitions`, `employee_assignments`); fields 4, 5, 7, 8, 9, 10 map to existing behavior already described per-employee in `docs/implementation/06-MVP-EMPLOYEE-CONTRACTS.md`-style docs; fields 3, 11, 12, 13 are newly named here but computed from existing data, not new storage. This document names the shape so every future employee's design doc answers the same 13 questions — it does not require restructuring anything already built.
