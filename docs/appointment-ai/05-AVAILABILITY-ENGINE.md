# Availability Engine

> **Purpose:** Define exactly how open slots are computed and how double-booking is made structurally impossible, not just unlikely. This is the single highest-technical-risk component of the whole blueprint (per the approved Sprint Review) and gets the deepest design pass in this folder.
> **Scope:** Slot generation, concurrency/locking, timezone and DST handling. Schema referenced here is defined in [03-DATA-MODEL.md](03-DATA-MODEL.md); state transitions in [04-BOOKING-STATE-MACHINE.md](04-BOOKING-STATE-MACHINE.md).
> **Status:** Blueprint v1.

## Design goal

**No double-booking is possible even under concurrent requests — enforced by the database, not by application-layer discipline.** An application-layer "check then insert" (query for conflicts, then insert if none found) is not sufficient: two concurrent requests can both pass the check before either commits. The guarantee must live in a constraint the database itself refuses to violate.

## The concurrency mechanism

**Postgres exclusion constraint**, declared on `appointments` (see [03-DATA-MODEL.md](03-DATA-MODEL.md)):

```sql
ALTER TABLE appointments
  ADD CONSTRAINT no_overlapping_bookings
  EXCLUDE USING gist (
    resource_id WITH =,
    tstzrange(starts_at, ends_at) WITH &&
  )
  WHERE (status IN ('held', 'confirmed'));
```

Requires the `btree_gist` Postgres extension (standard contrib extension, available on Supabase — flagged as a new addition to the ratified stack in [12-VENDOR-DECISIONS.md](12-VENDOR-DECISIONS.md), not a new vendor).

**Why this, and not a different approach:**

- **Rejected: application-layer "select then insert."** Race-prone under concurrency, as above. This is the exact failure mode [10-MVP-BACKLOG.md](10-MVP-BACKLOG.md)'s mandatory concurrency test exists to catch, and an exclusion constraint is the only approach that passes it by construction rather than by luck.
- **Rejected: `SELECT ... FOR UPDATE` row locking on a separate "slot" table.** Would require pre-materializing every possible slot as a row to lock, which conflicts with computing slots on the fly from rules (see below) and adds a second source of truth that must stay in sync with `availability_rules`/`availability_overrides`.
- **Rejected: serializable transaction isolation for every booking write.** Works, but is a blunter, more expensive tool (retries on serialization failure, application-level retry-loop complexity) for a problem the exclusion constraint solves declaratively and cheaply. Serializable isolation remains available as a defense-in-depth option later if a bug is ever found in the constraint's coverage, but is not needed as the primary mechanism.
- **Chosen: exclusion constraint.** Declarative, enforced unconditionally by Postgres regardless of application code correctness, requires no locking discipline from the application layer, and directly encodes the actual business rule ("this resource cannot have two overlapping held-or-confirmed appointments") rather than approximating it.

The `WHERE (status IN ('held', 'confirmed'))` clause is what makes `draft` (not yet a real claim on time) and every terminal state (`cancelled`, `completed`, `no_show`, `expired`, `failed` — already resolved, must not block a new booking) correctly excluded from the constraint.

## Hold expiry — lazy, not a background job

A `held` row's `held_until` timestamp is the only expiry mechanism. There is **no scheduled cleanup job for MVP** — the availability query (below) simply treats any `held` row with `held_until < now()` as if it doesn't exist when computing open slots, and the state-machine transition ([04-BOOKING-STATE-MACHINE.md](04-BOOKING-STATE-MACHINE.md)) flips its `status` to `expired` the next time any process reads or writes it. This is a deliberate MVP simplification: it is correct (an expired hold never blocks a real booking) even though the row's `status` column may lag reality briefly in the dashboard. A periodic sweep job is a plausible post-MVP addition purely for UI tidiness, not for correctness — noted as such rather than silently assumed necessary.

## Timezone and DST handling

- **`locations.timezone`** is the single source of truth for what "9am" means for that location's resources. MVP scopes one location per resource ([03-DATA-MODEL.md](03-DATA-MODEL.md)), so a resource's timezone is always its location's timezone — resource-specific timezones (a remote consultant in a different zone from their business's registered location) are an acknowledged deferral, not an oversight.
- **`availability_rules.start_time`/`end_time`** are stored as **local time** (Postgres `time`, no zone), interpreted against the resource's location timezone at slot-generation time — never pre-converted to UTC and stored that way. This is deliberate: a recurring "9am–5pm every Monday" rule must be reinterpreted through DST transitions each week (its UTC offset changes twice a year); storing it as a fixed UTC time would silently shift the actual local hours after the next DST change.
- **`appointments.starts_at`/`ends_at`** and **`availability_overrides.starts_at`/`ends_at`** are `timestamptz` (UTC internally) — these represent one specific instant, not a recurring rule, so UTC storage with zone-aware conversion at display time is correct and standard.
- **DST edge cases**, handled explicitly rather than ignored:
  - A recurring rule's local start/end time falling in a "spring forward" gap (a time that doesn't exist that day) or "fall back" ambiguity (a time that exists twice) is resolved using the IANA timezone database's standard resolution behavior (Postgres's `AT TIME ZONE` follows this) — not a custom rule. This is called out explicitly so it is tested, not assumed to "just work."
  - Slot generation always converts through the *location's* current offset for the *specific date* being generated, never a cached or assumed offset — a slot generated for a date six months out must use that date's correct future offset.

## Slot generation

Given a service (duration + buffers) and a date range:

1. For each resource capable of the service (via `resource_services`), fetch its `availability_rules` for the relevant days of week, in the resource's location timezone.
2. Subtract `availability_overrides` of type `blocked` overlapping that date range; add `extended` overrides as additional availability.
3. Subtract existing `held` (non-expired) and `confirmed` `appointments` for that resource, **expanded by the service's buffers** — a slot cannot start within another booking's `buffer_after_minutes`, nor end within the next booking's `buffer_before_minutes`.
4. Walk the remaining open time in fixed increments — **MVP default: 15-minute grid**, not the service's own duration — so two different-duration services offered by the same resource produce comparable, predictable start times (e.g., a 9:00 or 9:15 start, never a 9:07 start because a prior service happened to be 37 minutes). This is a simplicity choice, not a technical constraint; a finer or service-specific grid is a plausible later refinement.
5. Discard candidate slots that fall before the configured **minimum notice** (default: 2 hours from now) or beyond the configured **booking horizon** (default: 60 days from now) — both configurable per business via `employee_assignments.config` (see [03-DATA-MODEL.md](03-DATA-MODEL.md), "Rejected tables").
6. Return the remaining candidates as offered slots (see [07-WEBSITE-EXPERIENCE.md](07-WEBSITE-EXPERIENCE.md) for how many are shown and in what order).

This computation is **read-only** and does not itself need the exclusion constraint's protection — it is a best-effort offer. The constraint's job is solely to guarantee that whichever slot the visitor actually tries to hold cannot succeed if it has since become unavailable, which is what makes step 6's "best effort" safe to offer without a lock held across the entire visitor-facing interaction.

## What this section deliberately does not solve

- **Resource capacity > 1** (a table seating four, a class with multiple attendees) — the exclusion constraint as written assumes exclusive one-appointment-per-resource-per-instant. Extending it to a capacity-aware constraint (e.g., via a counting trigger or a different constraint shape) is real, non-trivial design work, correctly deferred per [02-CORE-ARCHITECTURE.md](02-CORE-ARCHITECTURE.md)'s "known gap" — not needed for Clinics.
- **Multi-resource bookings** (a service requiring a room *and* a practitioner simultaneously) — deferred; MVP's `appointments.resource_id` is singular.
