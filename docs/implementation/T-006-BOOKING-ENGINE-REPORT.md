# T-006 — Booking Engine: Implementation Report

> **Scope:** Availability computation, the four booking-state-machine RPCs, conflict mapping, audit logging, notification-outbox creation, a thin API boundary, correlation IDs, and tests — per the approved T-006 Sprint Review and its adjustments. No booking UI, clinic workspace, AI conversation, Prompt Manager, Human Escalation Manager, calendar sync, reminders, payments, website pages, or configuration UI.

## 0. Final pre-commit stress test (requested before commit)

`tests/appointments/booking-stress.test.ts`: 20 genuinely concurrent `hold_appointment_slot` calls (via `Promise.allSettled`, same authenticated client issuing 20 independent network requests — request-level concurrency, not simulated) against the identical resource/time.

| Metric | Result |
|---|---|
| Total requests | 20 |
| Successes | 1 |
| Conflicts (`slot_conflict`) | 19 |
| Unexpected exceptions (rejected promises / non-`slot_conflict` failures) | 0 |
| Deadlocks (SQLSTATE `40P01`) | 0 |
| Execution time | 227–412ms across 4 consecutive runs |
| Final `appointments` row count for that resource/time | 1 |
| Final `audit_events` count (`appointment.held`) | 1 |

Run 4 consecutive times, identical outcome every time. No duplicate bookings, no unexpected exceptions, no deadlocks, no inconsistent state — exactly the documented expectation.

## 1. What was built

### Migrations (2, applied to the hosted dev project)
- `20260729140000_add_correlation_id_columns.sql` — adds nullable `correlation_id uuid` to `appointment_events` and `notification_jobs` (not `appointments` — see §5).
- `20260729140001_create_appointment_booking_rpcs.sql` — `hold_appointment_slot`, `confirm_appointment_hold`, `request_appointment_reschedule`, `cancel_appointment`. All `SECURITY DEFINER`, locked `search_path`, EXECUTE granted to `authenticated` only **in the same migration** (matching the T-003 precedent — built in from the start, not retrofitted like T-005's `is_business_member` overload had to be). Verified empirically after applying: `anon` gets `42501` on all four.

### Application code
- `lib/appointments/availability.ts` — `computeAvailableSlots()`: weekly rules − overrides (blocked/extended) − occupying appointments (buffer-expanded, stale-hold-filtered) → 15-minute grid → minimum-notice/horizon filtered. DST-aware via a standard `Intl.DateTimeFormat`-based single-pass offset calculation, no new dependency added.
- `lib/appointments/booking.ts` — `holdAppointmentSlot`, `confirmAppointmentHold`, `requestAppointmentReschedule`, `cancelAppointment`. Each takes an already-authenticated client (same DI pattern as `lib/auth/tenant-context-internal.ts`) and returns the discriminated `BookingResult<T>` union — this *is* the conflict-error mapping the T-005 report deferred.
- `app/api/appointments/{availability,hold,confirm,reschedule,cancel}/route.ts` — the thin API boundary added by this sprint's adjustment #1. Each route: authenticate → parse → delegate to the matching service function → map the result to JSON + status code via `httpStatusForBookingFailure()`. No independent logic beyond that.

### Tests (27 new, all passing)
`tests/appointments/availability.test.ts` (8), `booking-hold-confirm.test.ts` (7), `booking-reschedule-cancel.test.ts` (7), `booking-flow-e2e.test.ts` (1), `booking-rls.test.ts` (4), `booking-stress.test.ts` (1, see §0).

## 2. Adjustments from the approved plan, as implemented

- **API boundary (adjustment #1):** implemented as described — 5 thin Route Handlers, no UI, no public booking page linked to them.
- **Notification outbox (adjustment #2):** unchanged from the original plan — `notification_jobs` rows are created by `confirm`/`reschedule`/`cancel`, status always `pending`; no delivery worker, no Resend call, anywhere in this sprint.
- **Correlation IDs (adjustment #3):** implemented, not just documented — judged "practical": two nullable columns (`appointment_events.correlation_id`, `notification_jobs.correlation_id`), a `p_correlation_id uuid default null` parameter on all four RPCs (server-generates one via `gen_random_uuid()` if the caller omits it), returned on **both** success and failure branches of every `BookingResult`. `audit_events` needed no column change — its existing `metadata` jsonb already carries `correlation_id`. Deliberately **not** added to `appointments` itself — see §5 for the reasoning; this was a design choice, not a shortcut.
- **Scope exclusions (adjustment #4):** verified against the final diff — no file under `app/(dashboard)`, no clinic workspace, no `lib/runtime/`, no Prompt Manager/Human Escalation Manager, no calendar/payment/reminder code, no new pages.

## 3. API/RPC behavior actually implemented

| RPC | Behavior |
|---|---|
| `hold_appointment_slot` | Validates service/resource/capability, computes `ends_at` from the service's duration, inserts a `held` row. A conflict (`23P01`) is caught internally and returned as `conflict: true` — never a thrown exception. |
| `confirm_appointment_hold` | Requires an active (non-expired) `held` row; sets `contact_id` (caller-supplied, see §5), writes `appointment.confirmed`, logs to `audit_events`, creates a `pending` `confirmation` notification job. |
| `request_appointment_reschedule` | Two sequential `UPDATE`s in one transaction — `reschedule_requested` then `confirmed` at the new time — so the full documented event pair is produced even though nothing outside the transaction ever observes the intermediate state. A conflict on the second `UPDATE` reverts the status; the original booking (time, status) is left exactly as it was. |
| `cancel_appointment` | Restricted to `status = 'confirmed'` only, matching the state machine's one documented incoming edge to `cancellation_requested` — a `held` slot has no cancel RPC and is left to expire naturally. Two sequential `UPDATE`s, same pattern as reschedule. |

Every RPC requires only **active membership of any role** — booking is an operational action, not configuration, confirmed by test (`booking-rls.test.ts`: a plain `member` can hold/confirm/reschedule/cancel; a non-member of the business cannot).

## 4. Test results

- Availability: 8/8 — basic grid generation, occupying-appointment exclusion, buffer respect, override blocking, minimum notice, booking horizon, "any available" vs. specific resource, and the DST case (same weekly rule resolves to `13:00Z` in July / `14:00Z` in November for `America/Toronto`, proving real IANA-timezone-aware conversion, not a fixed offset).
- Hold/confirm: 7/7 — including the **genuine parallel-RPC conflict test** (two independent authenticated sessions, real `Promise.all`, not simulated) proving the conflict is returned as data, never a raised exception; and a full audit trail check (`appointment_events`, `audit_events`, `notification_jobs` all correct, correlation ID threaded through when explicitly passed).
- Reschedule/cancel: 7/7 — including the conflict-revert test (original booking provably untouched after a failed reschedule attempt).
- Full-flow integration: 1/1 — availability → hold → confirm → reschedule → cancel, all four side-effect tables checked at every step, the complete 6-event `appointment_events` trail asserted in order.
- Tenant isolation/role restriction: 4/4.
- Stress: 1/1 (4 consecutive runs, see §0) — 20 concurrent holds, exactly 1 success / 19 conflicts every time.
- **Total new: 27/27. Full suite: 156/156 (18 files), zero regressions.**
- Lint, typecheck, production build, bundle-secret check: all pass.

## 5. Deviations and honest notes

1. **`contact_id` remains a caller-supplied opaque UUID, no FK** — continuing T-005's already-approved deviation (`contacts` table doesn't exist), not a new one.
2. **Minimum-notice (2h) and booking-horizon (60 days) are hard-coded constants** in `availability.ts`, not read from real per-business configuration — `employee_assignments`/`employee_definitions` don't exist in this repository. Flagged in the Sprint Review, unchanged since.
3. **`correlation_id` was NOT added to `appointments` itself** — it identifies a request/attempt (which may not produce a lasting resource, e.g. a conflicted hold), not the resulting booking; `appointment_events` already has one row per attempt, which is the correct home for it.
4. **`reschedule_requested` remains schema-supported but not externally observable this sprint** — the reschedule RPC is one atomic call; a future multi-step UI ("browse new times while the old slot stays visibly reserved") can use the same persisted state without a schema change.
5. **Full authenticated live-curl verification of the 5 API routes was attempted but not completed.** An unauthenticated smoke test against all 5 routes passed cleanly (`401` JSON, no crashes, proving routing/imports/compilation are correct end to end). A follow-up attempt to reconstruct a real signed-in session via curl (matching the T-003 technique) hit a `Connection closed` error inside the **existing, untouched** sign-in Server Action itself — reproducible independent of any T-006 code, and judged to be a dev-session-specific environmental issue, not a regression to chase down inside this sprint's scope. Confidence in the routes instead rests on: they are genuinely thin (parse → delegate → map status, near-zero independent logic) and every function they delegate to is exhaustively tested against the real hosted database.
6. **Minor, precedent-consistent information signal, not fixed:** an RPC's "not found" vs. "not permitted" exception text theoretically lets a caller distinguish "this appointment ID doesn't exist" from "it exists but isn't yours." Same shape already accepted in `create_business_with_owner`/`log_audit_event`'s existing error design; not treated as a new gap requiring a fix.

## 6. What Sprint C / a future sprint still needs

- Real contact matching/creation (once `contacts` exists).
- Real per-business availability configuration (once `employee_assignments` exists).
- The actual notification delivery worker (Resend integration) — `notification_jobs` rows are ready and waiting.
- A booking UI (website widget) and clinic workspace UI, both explicitly out of this sprint.
- If a public, unauthenticated booking surface is ever built, its own RLS/grant path (domain allow-list, rate limiting) — today's RPCs are `authenticated`-only by design.
