# First Customer Website Booking Experience

> **Purpose:** Define the visitor-facing booking flow in enough detail to build without further design decisions, including edge states.
> **Scope:** Website channel only, per [01-PRODUCT-CONTRACT.md](01-PRODUCT-CONTRACT.md) §8. Staff-facing behavior is [08-CLINIC-WORKSPACE.md](08-CLINIC-WORKSPACE.md).
> **Status:** Blueprint v1.

## Entry points

Two, both landing in the same flow from step 3 onward:

1. **Conversational handoff** — a visitor chatting with Lead Generation AI (or Customer Support AI) expresses booking intent; the Workflow Engine hands off to Appointment AI mid-conversation.
2. **Direct booking intent** — a visitor opens the widget already knowing they want to book (e.g., prompted by a "Book Now" affordance), skipping general Q&A entirely. Per [01-PRODUCT-CONTRACT.md](01-PRODUCT-CONTRACT.md) §9, Appointment AI must work standalone, so this path cannot assume a prior Lead Generation AI conversation exists.

## The 10-step flow

1. **Service selection** — visitor is asked (or picks from a short list) which service they want. If only one active service exists, this step is skipped and it's auto-selected — not shown as a redundant choice of one.
2. **Resource selection (optional)** — if more than one resource can perform the service, the visitor may pick a specific one ("any available" is always offered as the default/first option — MVP does not implement smarter assignment logic like round-robin load balancing, a visitor either names a preference or gets the first resource with an open slot).
3. **Availability offered** — 2–3 concrete slot options (matches the existing convention in `docs/implementation/03-FIRST-PRODUCTION-SLICE.md` Step 11), computed per [05-AVAILABILITY-ENGINE.md](05-AVAILABILITY-ENGINE.md), shown in the visitor's apparent timezone where determinable (browser timezone), falling back to the location's timezone with an explicit label ("times shown in Eastern Time") if not determinable.
4. **Slot held** — visitor picks one; `draft → held` fires immediately (not deferred until contact info is collected) so the slot is actually protected the moment the visitor commits to it, not just when they finish typing their name.
5. **Contact details collected** — name, email, phone (matches Lead Generation AI's existing contact-capture pattern and validation in `docs/implementation/06-MVP-EMPLOYEE-CONTRACTS.md`); reuses an existing `contacts` match by email if the visitor is already known.
6. **Booking confirmed** — `held → confirmed`; visitor sees an immediate in-widget confirmation (booking success does not wait on the confirmation email, per the existing "booking success is independent of notification success" principle in `docs/implementation/03-FIRST-PRODUCTION-SLICE.md` Step 14).
7. **Confirmation email sent** — asynchronous to step 6, via `notification_jobs` (see [03-DATA-MODEL.md](03-DATA-MODEL.md)), containing appointment details and a reschedule/cancel link.
8. **Reschedule or cancel (later, self-serve)** — the confirmation email's link takes the visitor back into a scoped version of this same flow (steps 1–3 re-run against the new time, or a direct cancel confirmation), authenticated only by a signed link token, no account/login required, matching the widget's existing no-login philosophy in `docs/implementation/07-MVP-CHANNEL-CONTRACTS.md`.
9. **Reschedule/cancellation confirmed** — same in-flow + async-email pattern as steps 6–7, via `appointment.rescheduled`/`appointment.cancelled`.
10. **Return to conversation (if entry point 1)** — if the flow started as a handoff mid-conversation, control can return to Lead Generation AI/Customer Support AI afterward for any remaining questions, rather than ending the interaction abruptly at confirmation.

## Edge states

- **Empty (no services configured):** Booking cannot start; the widget shows a generic "please contact us" fallback rather than a broken flow — this state should be rare in practice since activation is gated on having at least one service (`docs/appointment-ai/01-PRODUCT-CONTRACT.md` §6), but a service could be deactivated after activation, so the check is real, not decorative.
- **Loading:** Slot computation ([05-AVAILABILITY-ENGINE.md](05-AVAILABILITY-ENGINE.md)) is synchronous but not instant across many resources/date ranges; the widget shows a bounded loading indicator, not an indefinite spinner — a timeout falls back to the escalation state below rather than hanging.
- **No availability:** No open slots within the configured booking horizon — Appointment AI offers the next available slot beyond the visitor's requested window if one exists, or escalates per the existing rule in `docs/implementation/06-MVP-EMPLOYEE-CONTRACTS.md` ("no availability exists within a configured horizon").
- **Escalation:** Same visible behavior as Lead Generation AI's escalation state in `docs/implementation/06-MVP-EMPLOYEE-CONTRACTS.md` — a clear "a team member will follow up" message, and the widget stops presenting itself as continuing to book live.
- **Invalid slot (chosen slot no longer valid when submitted):** Happens when a `held` slot expires before contact info is submitted, or the visitor's browser held a stale offer. Handled by [04-BOOKING-STATE-MACHINE.md](04-BOOKING-STATE-MACHINE.md)'s `held → expired`/`held → failed` paths — the visitor is told plainly the slot is no longer available and re-shown current availability, never left on a dead-end screen.
- **Double-booking recovery:** The rare case where the exclusion constraint ([05-AVAILABILITY-ENGINE.md](05-AVAILABILITY-ENGINE.md)) rejects a confirm because someone else won the race in the same instant — same visible behavior as "invalid slot" above: apologize, re-offer, never show a false success.
- **Mobile:** The widget must be fully usable at mobile viewport widths — slot selection as a scrollable list, not a layout assuming desktop screen width (this is a testable requirement, not aspirational; matches `docs/implementation/07-MVP-CHANNEL-CONTRACTS.md`'s "must load asynchronously and never block the host page's render" for the same widget).
- **Accessibility:** Keyboard-navigable slot selection, ARIA labeling on the widget's interactive elements, and sufficient color contrast for the confirmation/error states — baseline accessibility, not a stretch goal, consistent with this being a public-facing booking flow a real business's real customers depend on.

## What this flow does not include

Payment collection, waitlist signup, group/multi-attendee booking, and account creation are all absent by design — see [10-MVP-BACKLOG.md](10-MVP-BACKLOG.md) for the full deferral list.
