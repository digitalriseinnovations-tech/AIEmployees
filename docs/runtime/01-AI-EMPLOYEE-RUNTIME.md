# AI Employee Runtime

> **Purpose:** Define the smallest reusable runtime every AI Employee inherits — its lifecycle, its execution pipeline, and the shared components worth building now versus later.
> **Scope:** Implementation detail inside Blueprint layer 3 (AI Employees), per `docs/03-Architecture.md`'s "What is deliberately not a layer." **This is not a new architecture layer** — it does not add a seventh layer, a sixth AI Core Platform engine, or a new customer-facing concept. It is the shared shape every employee's internal implementation follows, built on top of the five engines and foundation services already frozen in Blueprint v1.1.
> **Status:** Blueprint v1 for the runtime, same revision discipline as [docs/appointment-ai/00-START-HERE.md](../appointment-ai/00-START-HERE.md). Appointment AI is the first implementation built on it.

## A naming correction, stated up front

This task's own examples named "Phone AI," "Email AI," "WhatsApp AI," and "Sales AI" as employees, and "Knowledge AI" as a shorthand. **These are not real employees.** Per `docs/05-AI-Employees.md` and the frozen catalogue in `docs/20-Decisions.md` (2026-07-18), Website/Email/WhatsApp/Phone are channels, never employees; "Sales" is a Marketplace category containing Lead Generation AI and Lead Recovery AI, not an employee itself; "Knowledge AI" is Knowledge Governance AI. This document uses the real catalogue names throughout and treats the task's examples as informal shorthand for "how would a Phone-channel interaction fit this pipeline," not as a proposal to reopen the employee catalogue. See [00-START-HERE.md](00-START-HERE.md) for how this is reflected in this sprint's output.

## 1. AI Employee lifecycle

The lifecycle of one business's **employee instance** (`employee_assignments` — Blueprint layer 4, AI Workforce), not the platform-wide template. Refines, and does not replace, the `employee_assignments.status` enum already sketched in `docs/implementation/04-DATABASE-IMPLEMENTATION-PLAN.md` (`active`/`paused`) — that enum was a placeholder ahead of this design; the 8 states below are what it should actually become. No table is created by this document.

| State | Meaning |
|---|---|
| **Installed** | The business has activated the employee template — an `employee_assignments` row exists, referencing a template and version, with no configuration yet. |
| **Configuring** | The business is supplying the employee's required inputs (per its own contract — see [02-AI-EMPLOYEE-CONTRACT.md](02-AI-EMPLOYEE-CONTRACT.md)'s "Configuration" field). Not yet handling real traffic. |
| **Training** | Optional. Some employees need setup beyond configuration values before they're trustworthy — e.g., a future employee reviewing example content or historical data. **Skippable**: an employee whose activation gate is fully satisfied by configuration (Appointment AI is one — see [00-START-HERE.md](00-START-HERE.md) §8) goes `Configuring → Ready` directly, never passing through `Training`. This state exists for employees that need it, not because every employee must use it — see the "avoid abstractions Appointment AI will never use" instruction this task set. |
| **Ready** | The activation gate is satisfied; the employee handles real conversations/traffic. |
| **Paused** | Human-initiated, short-term: the business has temporarily stopped routing new work to this employee. Configuration is preserved; resuming is a single action. Health checks continue running. |
| **Maintenance** | System-initiated, not human-initiated: a dependency the employee needs (e.g., the Knowledge Engine, the Automation Engine) is failing health checks. Distinct from `Paused` precisely because a human didn't choose this — it's diagnostic, and should be visibly different in the dashboard so staff know "this isn't us, it's the system." |
| **Disabled** | Human-initiated, longer-term than `Paused`: the business has deliberately turned the employee off. Unlike `Paused`, reactivating a `Disabled` employee returns to `Configuring`, not straight to `Ready` — enough time may have passed that its configuration should be re-confirmed (e.g., availability rules pointing at a resource that no longer exists). |
| **Archived** | Terminal. The business removed the employee or closed its account. History (its `appointments`, `leads`, audit trail) is retained, never hard-deleted, per the project's existing soft-delete convention (`docs/10-Database.md`). No outgoing transitions — matches the same "terminal states never transition further" convention already used in [docs/appointment-ai/04-BOOKING-STATE-MACHINE.md](../appointment-ai/04-BOOKING-STATE-MACHINE.md). |

### Valid transitions

```
Installed ──▶ Configuring
Configuring ──▶ Training           (only if this employee type requires it)
Configuring ──▶ Ready              (activation gate satisfied, no Training needed)
Training ──▶ Ready
Ready ──▶ Paused                   (business pauses)
Ready ──▶ Maintenance              (system detects degraded health)
Paused ──▶ Ready                   (business resumes)
Maintenance ──▶ Ready              (health restored)
Maintenance ──▶ Disabled           (business chooses to disable rather than wait)
Ready / Paused / Maintenance ──▶ Disabled   (business deactivates)
Disabled ──▶ Configuring           (business reactivates — must re-confirm configuration)
Disabled ──▶ Archived              (business removes the employee)
Archived ──▶ (none — terminal)
```

Any transition not listed is invalid and rejected, same discipline as the booking state machine.

**This lifecycle is not the same thing as any employee's own domain state machine.** Appointment AI's 10-state booking machine ([docs/appointment-ai/04-BOOKING-STATE-MACHINE.md](../appointment-ai/04-BOOKING-STATE-MACHINE.md)) describes what happens to one *appointment*; this lifecycle describes what happens to the *employee instance itself*. Conflating the two is exactly the kind of mistake this document exists to prevent — see [03-RUNTIME-BOUNDARIES.md](03-RUNTIME-BOUNDARIES.md).

## 2. AI execution model — the shared pipeline

```
Conversation → Intent → Decision → Action → Outcome → Audit → Analytics
```

Every stage maps to something already frozen in `docs/03-Architecture.md` wherever possible — this pipeline does not introduce new AI Core Platform engines.

| Stage | What happens | Owned by |
|---|---|---|
| **Conversation** | A message arrives (or an internal trigger fires) and is stored as part of a thread. | **Conversation Engine** (existing, `docs/03-Architecture.md`) |
| **Intent** | The employee's runtime assembles context (conversation history, retrieved knowledge if relevant, the employee's contract) via the **Prompt Manager** (new — §4) and calls the model to produce a structured intent (e.g., "wants to book a follow-up visit"). | Runtime-level step, not a new platform engine — see §4 |
| **Decision** | Given the intent, current state, and the employee's configured business rules, decide what happens next: answer, ask a clarifying question, take an action, hand off, or escalate. | **Workflow Engine** (existing — "decides what happens next," `docs/03-Architecture.md`) |
| **Action** | Execute the approved action against an external or internal system (create an appointment, send an email, create a lead). | **Automation Engine** (existing — "executes the approved action") |
| **Outcome** | The actual result of the action (success, conflict, failure) is captured and fed back into the conversation/domain state. | Not a separate engine — the Action stage's return value, handled by the employee's own runtime code |
| **Audit** | Every transition above is logged. | **Audit logging foundation service** (existing) + any employee-specific domain trail (e.g., `appointment_events`) |
| **Analytics** | Aggregate metrics across employees, channels, and outcomes. | **Analytics Engine** (existing) |

### How each named example fits

**Appointment AI** ([docs/appointment-ai/](../appointment-ai/)): Conversation (a Website chat) → Intent ("wants to book a follow-up") → Decision (Workflow Engine: offer availability, or escalate if none exists) → Action (Automation Engine, via Appointment AI Core's own state machine: hold → confirm) → Outcome (booked / conflict / failed, per [docs/appointment-ai/04-BOOKING-STATE-MACHINE.md](../appointment-ai/04-BOOKING-STATE-MACHINE.md)) → Audit (`appointment_events` + `audit_logs`) → Analytics (booking completion rate, per `docs/implementation/06-MVP-EMPLOYEE-CONTRACTS.md`'s existing success metrics).

**Review Management AI** (deferred, catalogued in `docs/05-AI-Employees.md`, not built): Conversation (an inbound reply to a review request, or a trigger after a completed appointment) → Intent ("this is a 5-star review" vs. "this is a complaint") → Decision (Workflow Engine: publish/thank, or escalate a negative review to a human before any public response) → Action (Automation Engine: send a review-request message, or post an acknowledgement) → Outcome (review recorded, or escalated) → Audit → Analytics (response rate, rating trend). Same pipeline, zero new components required — this is the actual proof this runtime is reusable, not just asserted to be.

**Customer Support AI over the Phone channel** (the task's "Phone AI" example, corrected — Phone is a channel, `docs/04-Channels.md`, and this pipeline is channel-blind by design): Conversation (a call, transcribed to text by the Phone channel adapter — the still-open voice-architecture question in `docs/implementation/07-MVP-CHANNEL-CONTRACTS.md` is a channel-adapter concern, resolved before this stage, invisible to the pipeline once resolved) → Intent → Decision → Action → Outcome → Audit → Analytics, identical in shape to the Website case. This is the entire point of the Channel Adapter boundary (§5): the pipeline never changes per channel.

**Knowledge Governance AI** (deferred, not built): Conversation is replaced by a **trigger**, not a customer message — this employee's "conversation" is internal (a scheduled or event-driven check of the knowledge base), which the pipeline accommodates because "Conversation" here really means "the unit of work that starts a pipeline run," not necessarily a customer-facing chat. Intent ("this FAQ looks stale") → Decision (Workflow Engine: suggest an update vs. auto-flag) → Action (Automation Engine: create a suggested-change record, notify a human) → Outcome (suggestion created) → Audit → Analytics (knowledge coverage score). Flagged honestly: this is the one example where the pipeline's fit is least proven, since no customer conversation exists — correct per this task's own discipline ("plausible," not "proven," until built).

## 3. Shared runtime components — recommended now vs. not yet

Per this task's explicit instruction, **not every component in the example list is needed.** Each is evaluated against what Appointment AI genuinely requires.

| Component | Verdict | Reasoning |
|---|---|---|
| **Conversation Engine** | Reuse (exists) | Already a frozen AI Core Platform engine. |
| **Workflow Engine** | Reuse (exists) | Already owns the Decision stage. |
| **Automation Engine** | Reuse (exists) | Already owns the Action stage. |
| **Analytics Engine** | Reuse (exists) | Already owns the Analytics stage. |
| **Knowledge Engine / "Knowledge Adapter"** | Reuse (exists) | Appointment AI doesn't need retrieval at all (per [docs/appointment-ai/01-PRODUCT-CONTRACT.md](../appointment-ai/01-PRODUCT-CONTRACT.md) §5); when an employee does, it calls the existing Knowledge Engine directly. A separate "Knowledge Adapter" would just be a redundant wrapper around an already-clean contract (`retrieveKnowledge`) — rejected. |
| **Audit logging / "Audit Engine"** | Reuse (exists, as a foundation service, not an engine) | Already exists per `docs/03-Architecture.md`'s foundation-services list. Naming it "Audit Engine" here would risk a future reader thinking it's a 6th AI Core Platform engine — it isn't, and this document deliberately keeps calling it what `docs/03-Architecture.md` already calls it. |
| **Channel Adapter** | Reuse (exists) | Already defined, `docs/04-Channels.md`. |
| **Prompt Manager** | **Build now** | Genuinely new and genuinely needed: every employee needs a consistent way to assemble system instructions, retrieved content, conversation history, and the visitor's message into a model call — with the strict separation `docs/implementation/08-SECURITY-AND-TENANCY.md`'s prompt-injection protection already mandates. Appointment AI needs this immediately for intent recognition and slot-offering language ([docs/appointment-ai/09-AI-SAFETY-BOUNDARIES.md](../appointment-ai/09-AI-SAFETY-BOUNDARIES.md)). Building it as a shared module now (not duplicated inside Appointment AI's own code) is what makes the *next* employee cheap. |
| **Human Escalation Manager** | **Build now, formalizing an existing pattern** | Every employee designed so far (Lead Generation AI, Appointment AI) already has its own escalation rules and its own "mark conversation escalated, notify a human" logic, described independently in each employee's contract. That's the duplication this whole runtime exists to prevent. Formalize as one shared component: given a reason and a conversation, mark it escalated and notify — each employee still owns *when* to call it (its own escalation rules stay employee-specific, per [03-RUNTIME-BOUNDARIES.md](03-RUNTIME-BOUNDARIES.md)), but not *how* escalation itself works. |
| **"Intent Engine"** | **Not a new platform engine** | Intent recognition is a runtime-level step (a Prompt Manager–assembled model call), not a new AI Core Platform engine — see §2. Naming it as a peer of Workflow/Automation/Knowledge/Conversation/Analytics would be an unapproved architecture change; this document does not propose one. |
| **"Decision Engine"** | **Rejected — already exists** | This is the Workflow Engine under a different name. Building a second one would violate the frozen Workflow/Automation boundary in `docs/03-Architecture.md`. |
| **"Action Executor"** | **Rejected — already exists** | This is the Automation Engine under a different name. Same reasoning as above. |
| **Business Rules Engine** | **Not needed now** | Appointment AI's rules (availability, cancellation policy, escalation thresholds) are already well-modeled as data (`availability_rules`) and configuration (`employee_assignments.config`, per [docs/appointment-ai/03-DATA-MODEL.md](../appointment-ai/03-DATA-MODEL.md)'s "Rejected tables"), not generic rule expressions needing an evaluation engine. Building one now, before a second employee proves the same generic shape is actually needed, is exactly the premature abstraction this task's instructions warn against. Revisit if/when two employees need the same rule-evaluation shape and hand-rolling it twice becomes the worse option. |
| **Notification Adapter** | **Not needed now** | Already covered by the Automation Engine's existing send-action contract (`sendEmail`) plus, for Appointment AI specifically, `notification_jobs` ([docs/appointment-ai/03-DATA-MODEL.md](../appointment-ai/03-DATA-MODEL.md)). A dedicated adapter layer on top would have nothing to adapt yet — Resend is the only provider, per the ratified stack. |

**Net for Appointment AI's first implementation:** consume the five existing engines and the audit/notification foundation services as-is; build exactly two new shared modules — **Prompt Manager** and **Human Escalation Manager**. Everything else in the example list is either already built or correctly deferred.

## 4. Prompt Manager (new, minimal)

Assembles a model call from four clearly separated inputs — system instructions (the employee's contract, §[02-AI-EMPLOYEE-CONTRACT.md](02-AI-EMPLOYEE-CONTRACT.md)), retrieved knowledge (if the employee uses the Knowledge Engine), conversation history (from the Conversation Engine), and the current message (untrusted) — enforcing the same structural separation already mandated in `docs/implementation/08-SECURITY-AND-TENANCY.md`. It does not decide anything; it only assembles and calls. Every employee's Intent and Decision-support model calls go through it, so the injection-protection structure is enforced once, centrally, rather than re-implemented per employee.

## 5. Channel model

Channels are **not** AI Employees — restated here because this task's own example list blurred the line. Website, WhatsApp, Phone, Email, SMS, Instagram, Facebook Messenger, and voice are communication adapters (`docs/04-Channels.md`), unchanged by this runtime. One employee instance can be bound to several channels simultaneously (Appointment AI over Website, WhatsApp, and Phone, per `docs/04-Channels.md`'s existing example); the pipeline in §2 runs identically regardless of which channel originated the Conversation stage — a channel adapter's only job is producing a normalized conversation event, same as before this document. This runtime introduces no new channel concept and no new adapter interface beyond what `docs/04-Channels.md` already defines.

## 6. Skill model

Restating, not reopening, the existing decision (`docs/20-Decisions.md`, 2026-07-18): **AI Skills is not a layer, and an employee is not "a collection of skills."** An employee remains a first-class, independently installable product defined by its responsibility (`docs/05-AI-Employees.md`). Internal capabilities (e.g., Appointment AI's "check availability" step) stay implementation detail inside that employee's own runtime code, never a marketplace listing, never shared *as a product* across employees — even though the underlying *code* (e.g., the Prompt Manager) may be shared, the capability is not sold or configured as a separable unit. The relationship: **Employee** (the product) uses **Business Rules** (its own configured logic) and **Configurations** (industry + business layers, §7) and is bound to **Channels** (§5) — none of these four is a "skill," and none of them is itself independently installable the way an employee is.

## 7. Configuration model

Five layers, each adding specificity, none skippable in the sense of being reachable out of order:

```
Reusable Runtime            ← this document: the pipeline, the lifecycle, shared components
   ↓
Reusable Employee            ← the platform-owned template (employee_definitions, Blueprint layer 3)
   ↓
Industry Configuration       ← e.g., Clinic Configuration (docs/appointment-ai/06-CLINIC-CONFIGURATION.md): labels, seeded defaults, policy copy — never schema, never a new code path
   ↓
Business Configuration       ← one business's actual data: its employee_assignments.config, its own services/resources/hours rows
   ↓
User Preferences             ← an individual staff member's own settings (e.g., their notification preferences)
```

**User Preferences is explicitly not built.** No table or mechanism for it exists yet, and none is proposed here — flagged honestly as a real layer in the conceptual model that has no implementation, not silently assumed to exist. It matters for completeness of the model (a future "email me every new booking" per-staff-member toggle belongs here, not in Business Configuration, which is business-wide) but nothing in Appointment AI's MVP needs it.

## 8. Observability — generic runtime metrics

Tracked per employee instance, aggregated by the existing Analytics Engine, sourced from the existing `usage_events` table (`docs/implementation/04-DATABASE-IMPLEMENTATION-PLAN.md`) — no new metrics-storage table is proposed:

- **Health** — are this employee's dependencies (Knowledge Engine, Automation Engine, model provider) currently reachable. Drives `Ready → Maintenance` (§1).
- **Readiness** — is this employee instance currently able to accept new work (derived from lifecycle state + a live health check, not lifecycle state alone).
- **Conversations** — count/rate of pipeline runs started.
- **Actions** — count/rate of Automation Engine executions attempted, by outcome.
- **Escalations** — count/rate of Human Escalation Manager invocations, by reason.
- **Failures** — count/rate of Outcome-stage failures (distinct from escalations — a failure is a system/logic problem; an escalation is often a correct, intended outcome).
- **Latency** — time from Conversation to Outcome, per pipeline run.
- **Successful outcomes** — the employee-specific definition of "worked" (for Appointment AI: a `confirmed` booking; per-employee metric definitions live in each employee's own contract, not here).
- **Human handoffs** — count/rate of conversations that ended in a human taking over, whether via escalation or a configured handoff between employees (e.g., Lead Generation AI → Appointment AI, per `docs/implementation/06-MVP-EMPLOYEE-CONTRACTS.md`'s existing handoff description).

These are the generic shape; each employee's own contract (§[02-AI-EMPLOYEE-CONTRACT.md](02-AI-EMPLOYEE-CONTRACT.md)) supplies its specific success-metric definitions on top.
