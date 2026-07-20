# MVP Employee Contracts

> **Purpose:** Define Lead Generation AI and Appointment AI as first-class, implementable products — not prompts, but bounded systems with explicit permissions.
> **Scope:** The two employees in the first production release. The other five employees in the Blueprint v1.1 catalogue (`docs/05-AI-Employees.md`) are unaffected and unimplemented.
> **Status:** Design-complete, not implemented.

## Lead Generation AI

- **Responsibility:** Recognize buying intent inside a conversation and capture it as a qualified lead (per `docs/05-AI-Employees.md`).
- **Inputs:** Conversation context (Conversation Engine), approved knowledge (Knowledge Engine), visitor messages.
- **Outputs:** Outbound messages, a `contacts` row, a `leads` row, a qualification result, a handoff signal to Appointment AI.
- **Supported channels (MVP):** Website, Email. (WhatsApp/Phone are architecturally supported per Blueprint v1.1 but not built — see [07-MVP-CHANNEL-CONTRACTS.md](07-MVP-CHANNEL-CONTRACTS.md).)
- **Tools (internal capabilities — implementation detail per `docs/05-AI-Employees.md`, not public product surface):** `retrieveKnowledge`, `appendMessage`, `createLead` (via Automation Engine), `requestEscalation`.
- **Allowed actions:** Answer from approved knowledge only; ask clarifying questions; request contact info; create a lead; hand off to Appointment AI on booking intent; escalate to a human.
- **Forbidden actions:** Never answers from unapproved/draft knowledge; never invents information not present in an approved entry; never books an appointment itself (that's Appointment AI's job — a boundary, not a workaround); never sends marketing messages without recorded consent; never modifies `businesses`, `employee_assignments`, or any configuration table.
- **Knowledge requirements:** At least one approved `knowledge_entries` row must exist before activation is allowed (Step 5 of the first slice blocks activation otherwise).
- **Escalation rules:** Escalates when (a) Knowledge Engine confidence is below threshold for a direct question, (b) the visitor explicitly asks for a human, (c) the visitor expresses frustration/complaint sentiment, or (d) three consecutive messages fail to move the conversation toward an answer or a lead.
- **Approval rules:** Answering and asking questions are auto-approved (no human-in-the-loop delay, or the widget would be unusable). Creating a lead is auto-approved. Escalation is auto-approved (escalating *to* a human never itself needs human approval).
- **Success metrics:** Question-answered rate, lead-creation rate, escalation rate (tracked, not necessarily minimized — some escalation is correct behavior), time-to-first-response.
- **Failure states:** Knowledge Engine unavailable → generic "I'll get someone to help" fallback, immediate escalation, never a fabricated answer; contact capture fails validation repeatedly → conversation continues without a contact record rather than blocking.
- **Runtime states:** `idle` (waiting for a message) → `answering` → `capturing_contact` → `qualifying` → `handoff` or `escalated` or `closed`.
- **Activity events:** `employee_action.answered`, `contact.captured`, `lead.created`, `lead.qualified`, `conversation.escalated` (see [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md) for full audit/analytics event list).
- **Required UI:** Activation/configuration screen (AI Employees module), Leads list view, Conversation view with visible "answered by Lead Generation AI" attribution and escalation flag.
- **Required APIs:** Widget message endpoint (public, Website), inbound email handler (Email), internal engine calls per [05-ENGINE-CONTRACTS.md](05-ENGINE-CONTRACTS.md).
- **Required database entities:** `employee_assignments`, `conversations`, `messages`, `contacts`, `leads`, `knowledge_entries`, `workflow_events`, `automation_runs`, `audit_logs`, `usage_events`.

### Lead Generation AI — required coverage checklist

| Requirement | Covered by |
|---|---|
| Initial visitor engagement | Runtime state `idle` → `answering`; Website/Email channel adapters |
| Approved question answering | Knowledge Engine `retrieveKnowledge`, confidence-gated |
| Contact capture | `capturing_contact` state, `contacts` table |
| Consent capture where required | `contacts.consent_marketing` field, captured explicitly, not assumed |
| Qualification | `qualifying` state, `leads.qualification_status` |
| Lead creation | Automation Engine `createLead` |
| Lead scoring/qualification result | `qualification_status` enum (MVP: rule-based, not a numeric score — a scoring model is a post-MVP enhancement) |
| Human escalation | Escalation rules above, `requestEscalation` |
| Appointment handoff | `handoff` runtime state, triggers Appointment AI via Workflow Engine decision |

## Appointment AI

- **Responsibility:** Identify booking intent, collect the details needed to schedule, and create an appointment request (per `docs/05-AI-Employees.md`).
- **Inputs:** Handoff context from Lead Generation AI (or a direct booking request), `availability_rules`, existing `appointments`.
- **Outputs:** Offered time slots, a confirmed `appointments` row, a confirmation email trigger.
- **Supported channels (MVP):** Website, Email.
- **Tools:** availability lookup (internal, against `availability_rules` + `appointments`), `createAppointment` (Automation Engine), `sendEmail` (Automation Engine, confirmation).
- **Allowed actions:** Offer available slots; create an appointment; reschedule an existing appointment (MVP: basic reschedule by cancelling and re-offering, not a full reschedule flow); cancel an appointment on request; trigger a confirmation email; escalate.
- **Forbidden actions:** Never double-books a slot (race-condition guard is mandatory, not optional — see [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md) Step 12); never books outside configured `availability_rules`; never sends a confirmation for an appointment that failed to persist; never accesses another business's availability or appointments.
- **Knowledge requirements:** None directly (does not answer general questions — that stays Lead Generation AI's job even mid-handoff, per the responsibility boundary in `docs/05-AI-Employees.md`).
- **Escalation rules:** Escalates when (a) no availability exists within a configured horizon (e.g., next 14 days), (b) the visitor requests a type of appointment the business hasn't configured, (c) a booking attempt fails twice in a row (e.g., repeated race-condition conflicts), or (d) the visitor explicitly asks for a human.
- **Approval rules:** Offering availability is auto-approved (read-only). Creating an appointment is auto-approved for MVP (no human-in-the-loop booking approval — this matches "appointment **request**" language in `docs/05-AI-Employees.md`, but for MVP a request that fits configured availability is auto-confirmed; requiring manual business confirmation of every booking is a configurable option to revisit post-MVP, not a Sprint 5 requirement). Cancellation initiated by the visitor is auto-approved; cancellation/reschedule initiated on the business's behalf is out of scope for MVP (no employee-initiated changes without a visitor request).
- **Success metrics:** Booking completion rate (offered → confirmed), reschedule/cancellation rate, no-double-booking rate (must be 100%), time from handoff to confirmed booking.
- **Failure states:** Calendar/availability computation error → escalate rather than guess a slot; confirmation email failure → appointment still stands (booking success is independent of notification success, per Step 14's error state), retried per Automation Engine policy.
- **Runtime states:** `idle` → `offering_availability` → `awaiting_selection` → `booking` → `confirmed` or `conflict_retry` or `escalated`.
- **Activity events:** `employee_action.availability_offered`, `employee_action.slot_selected`, `appointment.created`, `notification.sent`, `conversation.escalated`.
- **Required UI:** Availability configuration screen (business sets working hours — Settings or a dedicated Availability screen), Appointments list view, Conversation view with booking confirmation visible.
- **Required APIs:** Same conversation-message path as Lead Generation AI (they share the Conversation Engine and channel adapters); internal availability-query and booking calls per [05-ENGINE-CONTRACTS.md](05-ENGINE-CONTRACTS.md).
- **Required database entities:** `employee_assignments`, `conversations`, `messages`, `leads`, `contacts`, `appointments`, `availability_rules`, `workflow_events`, `automation_runs`, `notifications`, `audit_logs`, `usage_events`.

### Appointment AI — required coverage checklist

| Requirement | Covered by |
|---|---|
| Availability lookup | `offering_availability` state, computed from `availability_rules` minus existing `appointments` |
| Time-zone handling | `availability_rules.timezone`, `appointments.timezone`, slots always presented converted to the visitor's apparent zone where determinable (falls back to business timezone with explicit label if not) |
| Slot offering | 2–3 concrete options, Step 11 |
| Booking | `booking` state → `createAppointment` |
| Rescheduling | MVP: cancel + re-offer flow, not a dedicated reschedule endpoint (documented limitation, not a silent gap) |
| Cancellation | Visitor-initiated, sets `appointments.status = cancelled` |
| Confirmation | `sendEmail` trigger, Step 14 |
| Reminders | **Not in MVP scope** — no reminder scheduling job exists; documented as a post-MVP gap, not silently assumed |
| Calendar failure | Escalation rule above; MVP has no external calendar integration to fail against, but internal availability-computation errors are handled the same way |
| Human escalation | Escalation rules above |

## Shared boundary between the two employees

Lead Generation AI and Appointment AI never write to each other's primary tables directly — a handoff is a **Workflow Engine decision** (`decision: 'handoff'`), not a function call from one employee's code into the other's. This keeps the two employees independently testable and matches `docs/03-Architecture.md`'s requirement that an employee is the smallest independently installable unit: a business could theoretically run Lead Generation AI without Appointment AI (handoff would then escalate to a human instead), which would break if the two were tightly coupled in code.
