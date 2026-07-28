# Booking State Machine

> **Purpose:** The exact states an `appointments` row can be in, what triggers each transition, and what happens on each one — so "what does the system do when X" is never improvised at implementation time.
> **Scope:** The `appointments.status` enum and its transitions. Concurrency mechanics behind `held` are in [05-AVAILABILITY-ENGINE.md](05-AVAILABILITY-ENGINE.md).
> **Status:** Blueprint v1.

## The 10 states

| State | Meaning |
|---|---|
| `draft` | A visitor is mid-flow selecting service/resource/time. Not yet a real hold on any resource's time. |
| `held` | A specific slot is provisionally locked (protected by the exclusion constraint in [05-AVAILABILITY-ENGINE.md](05-AVAILABILITY-ENGINE.md)) while the visitor completes contact details. |
| `confirmed` | The booking is committed. The customer and business both consider this a real appointment. |
| `reschedule_requested` | A reschedule is in progress — the old time is being released and a new one selected. Transient. |
| `cancellation_requested` | A cancellation is in progress — exists so a cancellation reason can be captured before the terminal write. Transient. |
| `cancelled` | Terminal. The appointment will not happen; explicitly cancelled by the visitor or staff. |
| `completed` | Terminal. The appointment time has passed and the visit happened. |
| `no_show` | Terminal. The appointment time has passed and the customer did not show up. |
| `expired` | Terminal. A `held` slot's hold window elapsed before the visitor completed the booking — nobody cancelled anything; it just timed out. |
| `failed` | Terminal. A booking attempt could not be completed — a conflict retry was exhausted, or a system error occurred — distinct from `cancelled` because nothing was ever actually confirmed. |

Ten states, and no two of them mean the same thing — `cancelled` vs `failed` vs `expired` all look similar from the outside ("no appointment happened") but have different causes and matter differently for support conversations and analytics ("did we lose bookings to a technical problem" is a different question from "did customers change their minds").

## Transitions

```
draft ──(slot selected, hold acquired)──▶ held
held ──(hold window elapses, no confirmation)──▶ expired
held ──(contact details submitted, hold still valid)──▶ confirmed
held ──(conflict on confirm — slot taken by someone else first)──▶ failed
confirmed ──(visitor or staff requests a new time)──▶ reschedule_requested
reschedule_requested ──(new slot held+confirmed successfully)──▶ confirmed  [same row, starts_at/ends_at updated]
reschedule_requested ──(no new slot chosen / abandoned)──▶ confirmed  [reverts to original time, no-op reschedule]
confirmed ──(visitor or staff requests cancellation)──▶ cancellation_requested
cancellation_requested ──(cancellation confirmed)──▶ cancelled
cancellation_requested ──(visitor backs out)──▶ confirmed
confirmed ──(appointment time passes, staff marks attended)──▶ completed
confirmed ──(appointment time passes, staff marks no-show OR unmarked after a grace period)──▶ no_show
```

## Per-transition detail

### `draft → held`
- **Trigger:** Visitor selects a concrete time slot for a service/resource.
- **Side effect:** Attempt an `INSERT`/`UPDATE` setting `status='held'`, `held_until = now() + hold_window` (proposed: 2 minutes). The exclusion constraint from [05-AVAILABILITY-ENGINE.md](05-AVAILABILITY-ENGINE.md) is the actual guard — if it fires, this transition never completes (see `failed`, below).
- **Audit event:** `appointment.held`.
- **Notification:** None (too early — nothing confirmed yet).

### `held → expired`
- **Trigger:** `held_until` passes with no `confirmed` transition. Checked lazily — the availability query treats a `held` row past its `held_until` as if it were `expired` without a background job (see [05-AVAILABILITY-ENGINE.md](05-AVAILABILITY-ENGINE.md) "Hold expiry"); the row's `status` column is flipped to `expired` the next time any process touches it (a later booking attempt on the same resource, or a lightweight periodic sweep — not required for correctness, only for tidiness).
- **Audit event:** `appointment.expired`.
- **Notification:** None.

### `held → confirmed`
- **Trigger:** Visitor submits contact details before `held_until`.
- **Side effect:** `contact_id` is set (matched or created in `contacts`, same matching rule as Lead Generation AI's contact capture), `status='confirmed'`, `held_until` cleared.
- **Audit event:** `appointment.confirmed`.
- **Notification:** `notification_jobs` row created, `notification_type='confirmation'`.
- **Invalid-transition handling:** If `held_until` has already passed by the time this write is attempted, the transition is rejected server-side and the visitor is routed to `held → expired`'s outcome (re-offer current availability), never silently confirmed on a stale hold.

### `held → failed`
- **Trigger:** The exclusion constraint rejects the confirming write (someone else's `held`/`confirmed` row for the same resource now overlaps) — this is the actual double-booking prevention firing.
- **Side effect:** No row is committed in this state on the *losing* attempt; the visitor-facing flow re-offers current availability rather than retrying blindly. If retried automatically once and still conflicting, escalate per `docs/implementation/06-MVP-EMPLOYEE-CONTRACTS.md`'s existing escalation rule ("a booking attempt fails twice in a row").
- **Audit event:** `appointment.failed`.
- **Notification:** None to the customer (they're still in-flow, being re-offered slots); no silent failure.

### `confirmed → reschedule_requested → confirmed`
- **Trigger:** Visitor (via a link in their confirmation email) or staff (via the workspace) requests a new time.
- **Side effect:** The **same row** transitions through `reschedule_requested` back to `confirmed` with updated `starts_at`/`ends_at` — not a new `appointments` row. A new-row design was considered and rejected: it would fragment the audit trail across two rows for what is, from the customer's perspective, one ongoing appointment, and would complicate the exclusion constraint (which resource-time range is "the real" booking during the transition window). The old time is released the moment the new hold succeeds (itself going through `draft → held → confirmed` internally against the new slot, with the same race-safety guarantee), and `appointment_events.previous_starts_at`/`previous_ends_at` preserves the prior time.
- **Audit event:** `appointment.reschedule_requested`, then `appointment.rescheduled`.
- **Notification:** `notification_jobs` row, `notification_type='reschedule'`.

### `confirmed → cancellation_requested → cancelled`
- **Trigger:** Visitor (via email link) or staff requests cancellation.
- **Side effect:** `cancellation_requested` exists as a distinct (if brief) state purely to attach an optional `reason` before the terminal write — most implementations will move through it in the same request, not as a separate user-visible step for the visitor-initiated path, but it's real state, not skipped, so staff-initiated cancellation with a reason has somewhere to record it.
- **Audit event:** `appointment.cancellation_requested`, then `appointment.cancelled`.
- **Notification:** `notification_jobs` row, `notification_type='cancellation'`.

### `confirmed → completed` / `confirmed → no_show`
- **Trigger:** Staff action in the Clinic Workspace after the appointment time passes (see [08-CLINIC-WORKSPACE.md](08-CLINIC-WORKSPACE.md)). **Not automatic** for MVP — no background job auto-marks appointments as completed; an unmarked past-due `confirmed` appointment simply stays `confirmed` until a staff member acts. This is an explicit, honest MVP limitation (a "did everyone actually show up" report would require this to be tracked), not a silent gap.
- **Audit event:** `appointment.completed` or `appointment.no_show`.
- **Notification:** None.

## Invalid transitions

Any transition not listed above (e.g., `cancelled → confirmed`, `completed → held`) is rejected at the application layer with an explicit error, never silently coerced. Terminal states (`cancelled`, `completed`, `no_show`, `expired`, `failed`) have **no outgoing transitions** — a customer who wants to book again after a cancellation creates a **new** `appointments` row, starting again from `draft`. This keeps "one row = one appointment attempt's full history" true without exception.
