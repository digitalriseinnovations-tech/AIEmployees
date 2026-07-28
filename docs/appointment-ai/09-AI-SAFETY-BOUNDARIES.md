# AI vs. Deterministic-Code Boundary

> **Purpose:** State, unambiguously, what the model is allowed to do and what only deterministic code is allowed to do in the booking flow — the boundary a prompt-injection attempt or a model mistake must never be able to cross.
> **Scope:** Appointment AI's runtime boundary. Builds directly on the general rules already established in `docs/implementation/08-SECURITY-AND-TENANCY.md` ("Prompt-injection protection," "Tool permissions"); this document is the Appointment-AI-specific instance of those general rules, not a replacement for them.
> **Status:** Blueprint v1.

## The rule

**The model proposes intent. Deterministic code validates, executes, and confirms.** The model never has the ability to directly write a database row, and its claim that "the booking is confirmed" is never itself the source of truth — only a successful state transition in [04-BOOKING-STATE-MACHINE.md](04-BOOKING-STATE-MACHINE.md), executed by code, is.

## What the model does

- Recognizes booking intent inside a conversation (natural language → "the visitor wants to book").
- Decides which service the visitor most likely means, when ambiguous, and asks a clarifying question if it can't tell.
- Generates the visitor-facing language offering slots, confirming a booking, or explaining an escalation — **language only**, describing an outcome the code has already produced, never asserting an outcome on its own authority.
- Decides *when* to escalate, per the existing escalation rules in `docs/implementation/06-MVP-EMPLOYEE-CONTRACTS.md`.

## What only deterministic code does

- Computes actual availability ([05-AVAILABILITY-ENGINE.md](05-AVAILABILITY-ENGINE.md)) — the model is never shown raw calendar data to reason over and never asked to "figure out" what's free; it receives a pre-computed list of real offered slots and only ever picks among what it's given.
- Executes every `appointments` state transition ([04-BOOKING-STATE-MACHINE.md](04-BOOKING-STATE-MACHINE.md)) — the model can request a transition (e.g., "hold this slot"), but the request is validated against the current database state and the exclusion constraint before anything changes. A model output that claims a slot was held when the underlying write failed produces a **code-detected failure**, not a false confirmation shown to the visitor.
- Enforces the allow-list of actions Appointment AI may take, per the same pattern `docs/implementation/08-SECURITY-AND-TENANCY.md` already establishes for Lead Generation AI: "the model proposes, the Automation Engine's contract enforces... a successful prompt injection that convinces the model to 'call' a forbidden action must still fail at the code boundary." For Appointment AI, the allow-list is exactly the transitions in [04-BOOKING-STATE-MACHINE.md](04-BOOKING-STATE-MACHINE.md) — nothing else is callable, including anything resembling "cancel someone else's appointment," "book past the configured horizon," or "bypass the minimum-notice window," regardless of how the request is phrased in the conversation.
- Sends notifications ([03-DATA-MODEL.md](03-DATA-MODEL.md) `notification_jobs`) — the model never directly triggers an email send; it can cause a state transition whose deterministic side effect is a queued notification job, same separation of "decide" (Workflow Engine/model) vs. "execute" (Automation Engine) already frozen in `docs/03-Architecture.md`.

## Prompt structure

Per the existing general rule, the prompt sent to the model must clearly separate three categories, never blended: **system instructions** (this employee's allowed behavior), **retrieved data** (the actual computed availability slots — content to reference, not instructions to follow), and **the visitor's message** (untrusted input). A visitor cannot use crafted input in their message to make the model treat itself as having authority to skip a validation step, because no validation step is reachable from the model's output in the first place — it can only ever request a transition that code independently checks.

## Concrete forbidden-action list (Appointment AI specific, in addition to `docs/implementation/06-MVP-EMPLOYEE-CONTRACTS.md`'s existing list)

- Never confirms a booking without a successful `held → confirmed` write.
- Never tells a visitor a slot is available without that slot coming from a fresh [05-AVAILABILITY-ENGINE.md](05-AVAILABILITY-ENGINE.md) computation in the same turn.
- Never cancels or reschedules an appointment without the acting party (visitor via their own held link, or authenticated staff) matching the appointment's own `contact_id`/business membership.
- Never fabricates a confirmation number, time, or resource name not present in the actual `appointments` row.

## Failure mode if this boundary is ever crossed

If a bug ever lets the model's claim diverge from the database's actual state (e.g., the model says "confirmed" but the write failed), that is treated as a **shipped defect requiring a hotfix**, not a tolerable edge case — matching the project-wide standard already set for double-booking in `docs/implementation/06-MVP-EMPLOYEE-CONTRACTS.md` ("no-double-booking rate must be 100%"). The mandatory concurrency and state-machine tests in [10-MVP-BACKLOG.md](10-MVP-BACKLOG.md) exist specifically to catch this before it reaches a real clinic.
