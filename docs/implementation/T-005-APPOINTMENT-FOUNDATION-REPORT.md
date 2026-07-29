# T-005 — Appointment AI Foundation: Implementation Report

> **Scope:** AC-001–AC-003 only, per the approved T-005 sprint plan — database foundation, RLS, and the race-safe double-booking guarantee for the 9 Appointment AI tables. No booking UI, clinic workspace, runtime modules, notifications delivery, or conversational logic.

## 0. Pre-commit review addendum

Before this work was committed, a self-review pass checked the diff against this project's established security posture and found one real gap: the new `is_business_member(uuid, text[], text[])` overload (§1, migration `...09`) was missing the EXECUTE lockdown its sibling 2-arg function already has (`docs/20-Decisions.md`, 2026-07-21), so it was directly callable by `anon` via PostgREST RPC. No data was ever actually exposed (the function deterministically returns `false` for an unauthenticated caller), but it was a real regression against an established hardening pattern. Fixed via a 12th migration, `20260725193011_lock_down_is_business_member_role_overload_execute.sql`, and re-verified empirically against the hosted project. See `docs/20-Decisions.md` (2026-07-29) for the full record. All counts below (migrations, tests, etc.) include this fix.

## 1. Exact migrations created

12 new migrations, all applied cleanly to the hosted dev project (`digital-rise-ai-employees-dev`, ref `rdyocbshohlmkxtmauri`), confirmed via `supabase migration list` (all show matching `local`/`remote` timestamps):

| Migration | Purpose |
|---|---|
| `20260725193000_create_locations.sql` | `locations` table |
| `20260725193001_create_services.sql` | `services` table |
| `20260725193002_create_resources.sql` | `resources` table |
| `20260725193003_create_resource_services.sql` | `resource_services` capability join table |
| `20260725193004_create_availability_rules.sql` | `availability_rules` table |
| `20260725193005_create_availability_overrides.sql` | `availability_overrides` table |
| `20260725193006_create_appointments.sql` | `appointments` table, `btree_gist` extension, exclusion constraint, hold-expiry trigger |
| `20260725193007_create_appointment_events.sql` | `appointment_events` table |
| `20260725193008_create_notification_jobs.sql` | `notification_jobs` table |
| `20260725193009_is_business_member_role_overload.sql` | New 3-arg overload of `is_business_member` (role-aware), additive only |
| `20260725193010_rls_policies_appointment_ai.sql` | RLS policies + grants for all 9 tables |
| `20260725193011_lock_down_is_business_member_role_overload_execute.sql` | Pre-commit review fix — see §0 |

## 2. Final schema summary

9 new tenant-owned tables, matching `docs/appointment-ai/03-DATA-MODEL.md`: `locations`, `services`, `resources`, `resource_services`, `availability_rules`, `availability_overrides`, `appointments`, `appointment_events`, `notification_jobs`. Every table has `business_id`, standard timestamps, and (except `appointment_events`, append-only) an `updated_at` trigger. `services`/`resources`/`appointments` carry `ON DELETE RESTRICT` toward `locations`/`resources`/`services` respectively, matching the "no hard delete of a referenced row" rule in the data model doc.

## 3. RLS summary for each table

| Table | Read | Write |
|---|---|---|
| `locations`, `services`, `resources`, `resource_services`, `availability_rules`, `availability_overrides` | All active members (`is_business_member(business_id, ['active'])`) | `owner`/`admin` only (`is_business_member(business_id, ['active'], ['owner','admin'])`) |
| `appointments`, `appointment_events`, `notification_jobs` | All active members | **No client grant at all** — writes this sprint go only through the service-role admin client (tests) and the two `SECURITY DEFINER` triggers on `appointments`. A real write path (booking RPC or scoped anon policy) is Sprint B's job, matching the exact precedent already set for `businesses` in T-001. |

`anon` has no grant on any of the 9 tables — confirmed by test (`42501` on every table).

## 4. Cross-business integrity constraints

Implemented via the standard Postgres composite-foreign-key pattern: every child table adds `unique(business_id, id)` to its parent and every FK is declared as `(business_id, parent_id) references parent(business_id, id)`, not a bare `parent_id references parent(id)`. This makes a cross-business reference **structurally impossible**, not just conventionally avoided:

- `services.location_id`, `resources.location_id` → composite FK to `locations(business_id, id)`.
- `resource_services.resource_id`/`.service_id` → composite FKs to `resources`/`services`, both anchored to the row's own `business_id` — a resource and service from different businesses cannot both satisfy the same row's single `business_id`.
- `availability_rules.resource_id`, `availability_overrides.resource_id` → composite FK to `resources`.
- `appointments.location_id`/`.resource_id`/`.service_id` → composite FKs to `locations`/`resources`/`services`.
- `appointment_events.appointment_id`, `notification_jobs.appointment_id` → composite FK to `appointments`.

All 12 cross-business scenarios in `tests/appointments/cross-business-integrity.test.ts` (location-from-another-business, resource-from-another-business, mismatched resource/service pairs in both directions, mismatched appointment components, wrong-business appointment_events/notification_jobs) are rejected at the database layer. One empirically-verified edge case: cascading a whole-business delete (test cleanup) does **not** conflict with the `RESTRICT` FKs on `location_id` — Postgres resolves the cascade correctly regardless of internal ordering (verified directly against the hosted project before writing any test).

## 5. Exclusion constraint definition

```sql
alter table public.appointments add constraint appointments_no_overlapping_bookings
  exclude using gist (
    resource_id with =,
    tstzrange(starts_at, ends_at) with &&
  )
  where (status in ('held', 'confirmed', 'reschedule_requested', 'cancellation_requested'));
```

Requires the `btree_gist` extension (enabled in the same migration). Raises Postgres SQLSTATE `23P01` (`exclusion_violation`) on conflict.

## 6. Which states block a resource

**Corrected from the original blueprint sketch during implementation** (this task's item 3 explicitly asked to verify this carefully): `docs/appointment-ai/05-AVAILABILITY-ENGINE.md`'s original `WHERE (status IN ('held', 'confirmed'))` was too narrow. Re-reading `docs/appointment-ai/04-BOOKING-STATE-MACHINE.md`'s own transition list: during `reschedule_requested`, "the old time is released the moment the new hold succeeds, not before" — meaning the row's original time is still a live promise and must stay protected; during `cancellation_requested`, "visitor backs out" is a valid transition back to `confirmed`, meaning the appointment is still real and must also stay protected. The implemented, correct occupancy set is:

- **Occupying (block):** `held`, `confirmed`, `reschedule_requested`, `cancellation_requested`.
- **Not occupying:** `draft` (no real claim yet), and every terminal state — `cancelled`, `completed`, `no_show`, `expired`, `failed`.

Verified by test: `reschedule_requested` blocks a new hold on the same resource/time (`23P01`); `draft` and `cancelled` do not.

## 7. Hold-expiry behavior

Postgres exclusion/index predicates cannot reference `now()` (not immutable), so the constraint alone cannot "see" that a `held` row's `held_until` has passed. Implemented a `SECURITY DEFINER` `BEFORE INSERT OR UPDATE` trigger (`expire_stale_holds_for_resource`) that, immediately before any row enters an occupying status, flips any **other**, genuinely stale (`held_until < now()`) `held` row on the same resource to `expired` — in the same transaction, before the exclusion constraint is evaluated for the incoming row. A live hold (`held_until` still in the future) is never touched. This makes the guarantee correct with **no cron job required** — verified directly by test: a hold created already-expired does not block a new hold, and the stale row is confirmed flipped to `status='expired'`, `held_until=null` afterward.

**Read-path note, not fixed this sprint:** this trigger only self-heals at *write* time. A plain `SELECT`-based availability query (Sprint B) must still explicitly filter `held_until >= now()` when computing open slots — the trigger does not make an expired-but-unwritten row disappear from a read. Recorded as a Sprint B requirement (§13).

## 8. Concurrency-test method and results

**Method:** two independent `createAdminClient()` instances (genuinely separate connections/requests), firing simultaneous `.insert()` calls via `Promise.allSettled` — never a sequential simulation. Six scenarios covered: (a) same resource/same time → exactly one wins, one gets `23P01`; (b) same resource/different time → both succeed; (c) `draft` does not block `held`; (d) `cancelled` does not block; (e) `reschedule_requested` does block; (f) an already-expired hold does not block, and is confirmed flipped to `expired`.

**Results — run 5 times consecutively, as required:**

| Run | Result |
|---|---|
| 1 | 6/6 passed |
| 2 | 6/6 passed |
| 3 | 6/6 passed |
| 4 | 6/6 passed |
| 5 | 6/6 passed |

**5/5 clean consecutive runs, 30/30 total assertions passed.**

## 9. Tenant-isolation results

`tests/appointments/rls.test.ts` + `tests/appointments/cross-business-integrity.test.ts`: all 9 tables confirmed — `anon` gets `42501` on every table; Business B's owner cannot read Business A's `locations`/`resources`/`appointments`; Business A's owner and member can. 23 RLS assertions, all passing.

## 10. Role-restriction results

Confirmed: a `member` cannot insert/update/delete `locations`/`resources`/`services` (update/delete are silently filtered to zero rows by RLS, not a hard error — the table-level grant exists, RLS narrows which rows match); an `owner` can. Verified via a direct admin-client check that a member's failed delete attempt left the row genuinely untouched.

## 11. Full test and quality-check results

- **Full suite:** 128/128 passed (12 files) — the pre-existing 68 tests plus 60 new Appointment AI tests, zero regressions.
- **Lint:** clean.
- **TypeScript (`tsc --noEmit`):** clean (one real typing gap found and fixed in `concurrency.test.ts` — a loosely-typed `overrides: Record<string, unknown>` helper parameter was tightened to an explicit required-fields type).
- **Production build (`next build`):** succeeds — no application code was touched this sprint, as expected.
- **Bundle-secret check:** passed (run with the real service-role key present in the shell, for the full literal-value check, not just the name-heuristic).

## 12. Deviations from the approved blueprint

1. **`contact_id`, `lead_id`, `source_conversation_id` (on `appointments`) and `recipient_contact_id` (on `notification_jobs`) have no foreign key.** `docs/appointment-ai/03-DATA-MODEL.md` specifies these as FKs to `contacts`/`leads`/`conversations` — none of those three platform tables exist yet in this repository (they belong to unbuilt Lead Generation AI / Conversation Engine work). This is a build-sequencing gap, not a flaw in the Appointment AI design itself, so per this task's instruction it is reported rather than silently worked around: these columns exist as plain `uuid` columns now (nullable, except `recipient_contact_id` which is `NOT NULL` with no FK). A follow-up migration should add the composite FKs once those tables exist.
2. **Exclusion constraint occupancy states corrected** (`held`/`confirmed`/`reschedule_requested`/`cancellation_requested`, not just `held`/`confirmed`) — see §6. A correction to `docs/appointment-ai/05-AVAILABILITY-ENGINE.md`'s original sketch, surfaced by implementing the actual constraint against the full state machine, not a design change.
3. **Hold-expiry implemented as a database trigger**, not left as a purely "application queries treat it as expired" convention as `docs/appointment-ai/05-AVAILABILITY-ENGINE.md` originally described — necessary so the guarantee holds without requiring a cron job, per this task's explicit requirement 4. See §7.
4. **Domain-level conflict mapping not implemented this sprint** (correctly out of scope — application code belongs to Sprint B). Documented for Sprint B: catch a Postgres error with `code === '23P01'` (and, if needed for disambiguation, `error.details`/constraint name `appointments_no_overlapping_bookings`) and map it to a discriminated-union result (e.g. `{ ok: false, reason: 'slot_conflict' }`, matching this project's existing `AuthzResult`-style convention) — never surface the raw Postgres error to a caller.

No other deviations. The 9-table shape, all column names/types, and the RLS/audit conventions match `docs/appointment-ai/03-DATA-MODEL.md` exactly.

## 13. Risks remaining for Sprint B

- The availability/slot-generation query must explicitly filter `held_until >= now() OR held_until IS NULL` when reading `held` rows — the write-path trigger does not make an expired-but-unread row invisible to a plain `SELECT` (§7).
- The exact conflict-error mapping (§12.4) needs to be implemented as real application code, not just documented.
- `contact_id`/`lead_id`/`source_conversation_id` FKs should be added the moment `contacts`/`leads`/`conversations` exist, so a business-mismatched value isn't silently possible in the meantime (currently unenforced at the DB layer for these three columns only).
- No write path exists yet for `appointments`/`appointment_events`/`notification_jobs` for any authenticated role — Sprint B must decide the shape of that path (a `SECURITY DEFINER` RPC, matching `create_business_with_owner`'s precedent, is the most consistent option) before any booking UI can function.

## 14. Git status and diff summary

Branch `feat/t005-appointment-ai-foundation`. The `docs/appointment-ai/` and `docs/runtime/` blueprint folders (T-004, T-004.5) were committed separately, docs-only, per instruction, before this implementation commit. This implementation commit contains:

```
 M lib/supabase/database.types.ts        (regenerated, +508/-4)
 M tests/setup/fixtures.ts                (+108, appointment-domain fixtures)
 M docs/20-Decisions.md                   (+ pre-commit review finding, §0)
?? supabase/migrations/20260725193000_create_locations.sql
?? supabase/migrations/20260725193001_create_services.sql
?? supabase/migrations/20260725193002_create_resources.sql
?? supabase/migrations/20260725193003_create_resource_services.sql
?? supabase/migrations/20260725193004_create_availability_rules.sql
?? supabase/migrations/20260725193005_create_availability_overrides.sql
?? supabase/migrations/20260725193006_create_appointments.sql
?? supabase/migrations/20260725193007_create_appointment_events.sql
?? supabase/migrations/20260725193008_create_notification_jobs.sql
?? supabase/migrations/20260725193009_is_business_member_role_overload.sql
?? supabase/migrations/20260725193010_rls_policies_appointment_ai.sql
?? supabase/migrations/20260725193011_lock_down_is_business_member_role_overload_execute.sql
?? tests/appointments/                    (schema, cross-business-integrity, rls, concurrency — 60 tests)
?? docs/implementation/T-005-APPOINTMENT-FOUNDATION-REPORT.md  (this file)
```
