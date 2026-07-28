# Runtime Boundaries

> **Purpose:** The single most important document in this sprint, per this task's own instruction — exactly what belongs in the Runtime, the Employee, the Industry Package, Business Configuration, and the Channel Adapter, with no overlap.
> **Scope:** A decision rule plus a worked table, so a future "where does X go" question has one place to check before it becomes an ad hoc call made differently by two different employees.
> **Status:** Blueprint v1.

## The rule

**If it would be duplicated by the next employee, it belongs in the Runtime. If it's true only for this employee regardless of which business runs it, it belongs in the Employee. If it only changes labels/defaults for an industry, it belongs in the Industry Package. If it's one business's actual data, it belongs in Business Configuration. If it only concerns translating a medium's message format, it belongs in the Channel Adapter.** This mirrors, at one more level of granularity, the same Core-vs-Configuration rule already established in [docs/appointment-ai/02-CORE-ARCHITECTURE.md](../appointment-ai/02-CORE-ARCHITECTURE.md) — this document generalizes it across every employee, not just Appointment AI.

## Ownership table

| Concern | Owned by | Not owned by |
|---|---|---|
| The employee lifecycle (Installed → Archived) | **Runtime** | Employee — an employee's code never redefines what "Paused" means |
| The execution pipeline shape (Conversation → Intent → Decision → Action → Outcome → Audit → Analytics) | **Runtime** | Employee — an employee cannot skip Audit, or run Action before Decision |
| The five AI Core Platform engines' contracts (Conversation, Knowledge, Workflow, Automation, Analytics) | **Runtime**, consuming **AI Core Platform** (layer 1, `docs/03-Architecture.md`) | Employee — an employee calls these, never reimplements them |
| Prompt Manager, Human Escalation Manager | **Runtime** | Employee — an employee configures *when* to escalate (field 9, [02-AI-EMPLOYEE-CONTRACT.md](02-AI-EMPLOYEE-CONTRACT.md)), never *how* escalation itself is mechanically performed |
| The AI Employee Contract shape (13 fields) | **Runtime** | Employee — the shape is fixed; the *values* are the employee's |
| Generic observability metrics (health, readiness, latency, etc.) | **Runtime** | Employee — an employee supplies its own success-metric *definitions* (field 11), not a new metrics *mechanism* |
| An employee's own domain state machine (e.g., Appointment AI's 10-state booking machine) | **Employee** | Runtime — this is Appointment AI's alone; a future employee's domain state machine (if it has one) will look nothing like it, and the Runtime must not assume every employee has one |
| An employee's own domain schema (e.g., `locations`, `appointments`, `availability_rules`) | **Employee** | Runtime — the Runtime has no tables of its own beyond what already exists at the platform layer |
| An employee's allowed/forbidden Action list | **Employee** | Runtime — the Runtime provides the Automation Engine; the employee provides its own allow-list, per `docs/implementation/08-SECURITY-AND-TENANCY.md`'s "Tool permissions" |
| An employee's specific escalation *rules* (when) | **Employee** | Runtime — only the escalation *mechanism* (how) is shared |
| Terminology/label overrides ("Practitioner" vs. "Stylist") | **Industry Package** | Employee — the Employee's own contract and code always use Core terms internally ([docs/appointment-ai/02-CORE-ARCHITECTURE.md](../appointment-ai/02-CORE-ARCHITECTURE.md)) |
| Seeded default rows (default service catalogue) | **Industry Package** | Runtime, Employee — these are starting data, not code, and are always editable by the business afterward |
| Policy default *values* (default minimum notice, default cancellation-notice copy) | **Industry Package**, overridable by **Business Configuration** | — |
| One business's actual services/resources/hours/appointments | **Business Configuration** (tenant data) | Industry Package — a package only ever seeds this, never reads it back |
| One business's `employee_assignments.config` overrides | **Business Configuration** | — |
| Translating a channel's raw payload to/from the common conversation event | **Channel Adapter** | Runtime, Employee — per `docs/04-Channels.md`, unchanged by this document |
| Provider auth/credentials for a channel (WhatsApp Business API, a telephony provider) | **Channel Adapter** | — |
| Deciding *what* to say, or *whether* something is a booking intent | **Employee**, via the **Runtime**'s pipeline | Channel Adapter — a channel never interprets content, per `docs/04-Channels.md`'s existing "what a channel adapter never owns" |

## Worked example: where would "add SMS reminders" go?

A concrete test of the table above, since reminders are a known, explicitly deferred feature ([docs/appointment-ai/10-MVP-BACKLOG.md](../appointment-ai/10-MVP-BACKLOG.md)):

- **New Channel Adapter?** Only if SMS itself doesn't exist yet as a channel — it doesn't (deferred, `docs/04-Channels.md`). That's a Channel Adapter concern, separate from reminders themselves.
- **New Employee capability?** Yes — "send a reminder before an appointment" is Appointment AI's own business rule (field 7) and a new Action (field 8) on its own domain data (`appointments`), scheduled by a mechanism the Employee needs (a job runner — correctly flagged as not-yet-needed in [docs/appointment-ai/12-VENDOR-DECISIONS.md](../appointment-ai/12-VENDOR-DECISIONS.md)).
- **Runtime change?** None. The pipeline shape, lifecycle, and shared components are unaffected — Action stage gains one more allow-listed function, same as any other capability addition.
- **Industry Package change?** Only the reminder's default copy/timing ("24 hours before" vs. a different default), if that turns out to vary by industry — not proven either way yet, correctly left open rather than guessed.

This is the kind of question this document exists to answer in one pass instead of a debate — and the answer confirms the boundary lines above hold up under a real, near-term feature, not just Appointment AI's already-built scope.

## What would violate these boundaries (anti-patterns to catch in review)

- An employee reimplementing conversation storage, audit logging, or analytics aggregation instead of calling the existing engines — a Runtime violation.
- The Runtime assuming every employee has a booking-shaped domain state machine, or hard-coding Appointment AI concepts (slots, resources) into a supposedly generic pipeline stage — an Employee-concern leaking into the Runtime.
- An Industry Package shipping a new table, a new code path, or a new Automation Engine action — anything beyond labels/seeds/defaults, per [docs/appointment-ai/06-CLINIC-CONFIGURATION.md](../appointment-ai/06-CLINIC-CONFIGURATION.md)'s existing rule, now generalized to every future industry package.
- A Channel Adapter deciding content or business logic (e.g., a WhatsApp adapter deciding a message "sounds like a booking") instead of passing it through the pipeline's Intent stage — already forbidden by `docs/04-Channels.md`, restated here because this runtime is exactly where the temptation to shortcut it would show up first.
