# Appointment AI Core — Data Model

> **Purpose:** The concrete, tenant-owned schema for the booking domain — the single most expensive-to-reverse artifact in this blueprint, so it gets the deepest design pass.
> **Scope:** Booking-domain tables only. Identity/tenancy (`businesses`, `business_memberships`), CRM (`contacts`), conversation (`conversations`, `messages`), and workforce (`employee_definitions`, `employee_assignments`) already exist as concepts in `docs/implementation/04-DATABASE-IMPLEMENTATION-PLAN.md` and are reused, not redefined, here.
> **Status:** Design-complete, not implemented. No migration exists yet — this document is the input to the first coding task in [10-MVP-BACKLOG.md](10-MVP-BACKLOG.md).

## Global conventions

Same as `docs/implementation/04-DATABASE-IMPLEMENTATION-PLAN.md`: every table has `id` (UUID), `business_id` (UUID, not null, FK to `businesses.id`, indexed) unless noted platform-level, `created_at`/`updated_at` (timestamptz), and standard tenant RLS (`USING (business_id = current_setting('app.current_business_id')::uuid)`) enforced per `docs/implementation/08-SECURITY-AND-TENANCY.md`. Not repeated per table below except where a table deviates.

## Rejected tables (and why — this is a design decision, not an oversight)

The task brief asked this blueprint to evaluate `employee_installations`, `appointment_configurations`, and `customers` as candidate tables. All three are rejected in favor of reusing what the platform already owns:

- **`employee_installations` → reuse `employee_assignments`.** This is already the platform-wide "business's activated, configured instance of an employee template" table (Blueprint layer 4, AI Workforce). A second, booking-specific version of the same concept would just be the same row duplicated under a different name — a real regression against `docs/03-Architecture.md`'s "an employee is the smallest independently installable unit" principle, not a refinement of it.
- **`appointment_configurations` → reuse `employee_assignments.config` (jsonb).** Simple, business-editable scalar settings (booking horizon in days, minimum notice in hours, default buffer minutes, terminology overrides — see [06-CLINIC-CONFIGURATION.md](06-CLINIC-CONFIGURATION.md)) don't need their own relational table; they need a key/value bag, which `employee_assignments.config` already is. A dedicated table would need a migration and RLS policy to hold data that has no relationships, no need for indexing, and no query pattern beyond "load the whole thing for this business." Introducing one now would be exactly the kind of premature structure the approved Sprint Review recommendation warned against.
- **`customers` → reuse `contacts`.** `contacts` is already the platform's single CRM identity table, shared with Lead Generation AI (`docs/implementation/06-MVP-EMPLOYEE-CONTRACTS.md`). A booking-specific `customers` table would fork identity in two directions the moment a visitor who already exists as a `contacts` row goes on to book an appointment — exactly the "same person, two records" bug class multi-tenant CRM systems exist to prevent. Appointment AI Core is a *consumer* of the Conversation Engine's identity model, the same way Lead Generation AI is; it does not own identity.

Rejecting these three keeps this blueprint's new-table footprint to exactly what changes shape across bookings — nine tables, not twelve.

## New tables

### `locations`

- **Purpose:** A place or site the business operates from, with its own timezone (see [02-CORE-ARCHITECTURE.md](02-CORE-ARCHITECTURE.md)).
- **Columns:** `id`, `business_id`, `name`, `timezone` (IANA string, e.g. `America/Toronto`), `address` (nullable — a remote-only business may have no physical address), `created_at`, `updated_at`.
- **Constraints:** `timezone` not null, must be a valid IANA zone (application-layer validation; Postgres has no native IANA-zone type check).
- **Indexes:** `business_id`.
- **Delete behavior:** No hard delete for MVP — a location with any `resources` or `appointments` referencing it cannot be removed, only deactivated (`is_active` flag). Prevents orphaning historical appointments.
- **RLS:** Standard tenant RLS; writable by `owner`/`admin` only (matches `availability_rules`' existing precedent in `docs/implementation/04-DATABASE-IMPLEMENTATION-PLAN.md`).
- **Audit:** `location.created`, `location.updated`.
- **MVP scope:** **Exactly one active `locations` row per business is supported by the UI/workflow for MVP** (the schema allows more; the product does not surface multi-location management yet — see [10-MVP-BACKLOG.md](10-MVP-BACKLOG.md) deferrals). This is a product-surface constraint, not a schema constraint, so multi-location is additive later, not a migration.

### `services`

- **Purpose:** A bookable offering with a duration.
- **Columns:** `id`, `business_id`, `location_id` (FK), `name`, `description` (nullable), `duration_minutes` (int, > 0), `buffer_before_minutes` (int, default 0), `buffer_after_minutes` (int, default 0), `is_active` (bool, default true), `created_at`, `updated_at`.
- **Constraints:** `duration_minutes > 0`; buffers `>= 0`.
- **Indexes:** `business_id`; `(business_id, location_id)`.
- **Delete behavior:** No hard delete — deactivate via `is_active`. A deactivated service can no longer be offered for new bookings but historical `appointments` referencing it remain valid.
- **RLS:** Standard tenant RLS; writable by `owner`/`admin`.
- **Audit:** `service.created`, `service.updated`, `service.deactivated`.
- **MVP scope:** Included. Price is **not** a column (deferred — no payments in MVP, see [10-MVP-BACKLOG.md](10-MVP-BACKLOG.md)); adding it later is additive.

### `resources`

- **Purpose:** The bookable unit whose time is reserved — a person or asset.
- **Columns:** `id`, `business_id`, `location_id` (FK), `name`, `resource_type` (`person` | `asset` — kept generic per [02-CORE-ARCHITECTURE.md](02-CORE-ARCHITECTURE.md), not `practitioner`), `is_active` (bool, default true), `created_at`, `updated_at`.
- **Constraints:** MVP: one `location_id` per resource (a resource does not float across locations yet — see deferral list).
- **Indexes:** `business_id`; `(business_id, location_id)`.
- **Delete behavior:** No hard delete — deactivate. A deactivated resource stops appearing in new-booking availability but historical `appointments` remain intact.
- **RLS:** Standard tenant RLS; writable by `owner`/`admin`.
- **Audit:** `resource.created`, `resource.updated`, `resource.deactivated`.
- **MVP scope:** Included. Capacity (a resource bookable by more than one customer at once) is **not modeled** — see the known gap in [02-CORE-ARCHITECTURE.md](02-CORE-ARCHITECTURE.md). Every resource is implicitly capacity-1.

### `resource_services`

- **Purpose:** Which resources can deliver which services — a many-to-many join, not a jsonb list, because it must be queryable ("which resources can do X") in the availability engine's hot path.
- **Columns:** `id`, `business_id`, `resource_id` (FK), `service_id` (FK).
- **Constraints:** Unique on `(resource_id, service_id)`.
- **Indexes:** `(business_id, service_id)` (availability lookup direction: "given a service, which resources qualify"); `resource_id`.
- **Delete behavior:** Hard delete is fine — it's a capability link, not a historical record; removing a capability doesn't invalidate past appointments (which reference `resource_id` and `service_id` directly, not through this join).
- **RLS:** Standard tenant RLS; writable by `owner`/`admin`.
- **Audit:** Not independently audited — covered by `resource.updated`/`service.updated` at the UI layer where this is typically edited (a resource's "which services do you perform" checklist).
- **MVP scope:** Included — required from day one, since even a single-practitioner clinic needs to state which services that one resource covers.

### `availability_rules`

- **Purpose:** A resource's recurring weekly schedule. Refines (does not replace) the same-named table already sketched in `docs/implementation/04-DATABASE-IMPLEMENTATION-PLAN.md` — that draft was business-level; this blueprint scopes it to `resource_id`, since availability is a property of the resource (a specific doctor's hours), not the business as a whole.
- **Columns:** `id`, `business_id`, `resource_id` (FK), `day_of_week` (0–6), `start_time` (time, local to the resource's location timezone), `end_time` (time, local), `created_at`, `updated_at`.
- **Constraints:** `end_time > start_time`; unique on `(resource_id, day_of_week, start_time, end_time)` to prevent accidental duplicate rows (overlapping-but-distinct rows on the same day are allowed — e.g., a split shift 9am–12pm and 2pm–5pm are two legitimate rows).
- **Indexes:** `(business_id, resource_id, day_of_week)`.
- **Delete behavior:** Hard delete is fine — this is forward-looking configuration, not a historical record. Changing a resource's hours does not retroactively alter already-confirmed `appointments`.
- **RLS:** Standard tenant RLS; writable by `owner`/`admin`.
- **Audit:** `availability_rule.created`, `availability_rule.deleted`.
- **MVP scope:** Included. See [05-AVAILABILITY-ENGINE.md](05-AVAILABILITY-ENGINE.md) for why `start_time`/`end_time` are stored as local time, not `timestamptz`.

### `availability_overrides`

- **Purpose:** A one-off exception to a resource's recurring schedule — a block (unavailable) or, less commonly, an extension (extra availability), e.g., a doctor blocking out a Friday afternoon or a clinic closing for a public holiday.
- **Columns:** `id`, `business_id`, `resource_id` (FK), `override_type` (`blocked` | `extended`), `starts_at` (timestamptz — unlike `availability_rules`, an override is a specific date/time, not recurring, so UTC is correct here), `ends_at` (timestamptz), `reason` (nullable, free text, staff-facing only), `created_at`, `updated_at`.
- **Constraints:** `ends_at > starts_at`.
- **Indexes:** `(business_id, resource_id, starts_at)`.
- **Delete behavior:** Hard delete is fine (forward-looking configuration, same reasoning as `availability_rules`).
- **RLS:** Standard tenant RLS; writable by `owner`/`admin`.
- **Audit:** `availability_override.created`, `availability_override.deleted`.
- **MVP scope:** **Manual, one-off blocks only.** Recurring exceptions (e.g., "closed every Christmas") are deferred — a business re-enters a block each year for MVP. This is a real, acknowledged limitation, not a silent gap — see [10-MVP-BACKLOG.md](10-MVP-BACKLOG.md).

### `appointments`

- **Purpose:** An instance of Service + Resource + Location + time range + Customer. Refines the same-named table in `docs/implementation/04-DATABASE-IMPLEMENTATION-PLAN.md` with the fields the race-safe engine and state machine actually require.
- **Columns:** `id`, `business_id`, `location_id` (FK), `resource_id` (FK), `service_id` (FK), `contact_id` (FK to `contacts`, nullable only in the `draft` state — see [04-BOOKING-STATE-MACHINE.md](04-BOOKING-STATE-MACHINE.md)), `lead_id` (FK to `leads`, nullable — only set when the booking originated from a Lead Generation AI handoff), `starts_at` (timestamptz), `ends_at` (timestamptz), `status` (enum — the 10 states in [04-BOOKING-STATE-MACHINE.md](04-BOOKING-STATE-MACHINE.md)), `held_until` (timestamptz, nullable — only set while `status = 'held'`), `source_channel` (enum, matches `conversations.channel`), `source_conversation_id` (FK to `conversations`, nullable), `notes` (nullable, staff-facing), `created_at`, `updated_at`.
- **Constraints:** `ends_at > starts_at`. **The concurrency-critical constraint:** `EXCLUDE USING gist (resource_id WITH =, tstzrange(starts_at, ends_at) WITH &&) WHERE (status IN ('held', 'confirmed'))` — see [05-AVAILABILITY-ENGINE.md](05-AVAILABILITY-ENGINE.md) for the full rationale. Requires the `btree_gist` Postgres extension.
- **Indexes:** `(business_id, resource_id, starts_at)` (availability queries); `(business_id, status)` (workspace list views); `contact_id`.
- **Delete behavior:** **No hard delete, ever.** Every terminal state (`cancelled`, `completed`, `no_show`, `expired`, `failed`) is a status, not a deletion — this is the audit trail. Matches the project's existing `ON DELETE SET NULL`-style philosophy of preserving history over tidiness.
- **RLS:** Standard tenant RLS. The public booking flow (Website, unauthenticated visitor) does **not** go through the authenticated-user RLS path — same distinction `docs/implementation/04-DATABASE-IMPLEMENTATION-PLAN.md` already draws for `channel_connections`'s public widget endpoint: validated via `channel_connections.config` domain allow-list, not a logged-in session.
- **Audit:** `appointment.held`, `appointment.confirmed`, `appointment.reschedule_requested`, `appointment.rescheduled`, `appointment.cancellation_requested`, `appointment.cancelled`, `appointment.completed`, `appointment.no_show`, `appointment.expired`, `appointment.failed` — one per state transition, mirrored into `appointment_events` (next table) for the domain-specific timeline and into `workflow_events`/`automation_runs` for the platform-wide engine audit trail, per the existing split in `docs/10-Database.md` ("Logging table shape").
- **MVP scope:** Included, full state machine. Reschedule is modeled as **updating the same row's `starts_at`/`ends_at`** (with the previous time preserved in `appointment_events`), not a new row — see [04-BOOKING-STATE-MACHINE.md](04-BOOKING-STATE-MACHINE.md) for why.

### `appointment_events`

- **Purpose:** The append-only lifecycle timeline of one appointment — distinct from `workflow_events` (which records the *AI's decision process*) and `automation_runs` (which records *external actions executed*). This table records the *appointment's own history* regardless of whether a human or the AI caused the change, which is what the Clinic Workspace's timeline view (see [08-CLINIC-WORKSPACE.md](08-CLINIC-WORKSPACE.md)) actually needs to render without joining three tables.
- **Columns:** `id`, `business_id`, `appointment_id` (FK), `event_type` (matches the `appointment.*` audit events above), `actor_type` (`visitor` | `staff_user` | `employee_assignment` | `system`), `actor_id` (nullable, polymorphic — same pattern as `audit_logs.actor_id` in `docs/implementation/04-DATABASE-IMPLEMENTATION-PLAN.md`), `previous_starts_at` / `previous_ends_at` (nullable, populated only on `rescheduled`), `reason` (nullable, e.g., a cancellation reason), `created_at`.
- **Indexes:** `(business_id, appointment_id, created_at)`.
- **Delete behavior:** Append-only, no delete or update path — same immutability rule as `audit_logs` (`docs/implementation/08-SECURITY-AND-TENANCY.md`).
- **RLS:** Standard tenant RLS; write-only from server-side code.
- **Audit:** This table *is* the audit trail for the appointment domain; it does not itself need a separate audit event.
- **MVP scope:** Included — required from the first booking, since the Clinic Workspace's minimal timeline view depends on it.

### `notification_jobs`

- **Purpose:** Outbound, customer-facing transactional notifications about a specific appointment (confirmation, reschedule notice, cancellation notice). Deliberately **separate from** the platform's `notifications` table (`docs/implementation/04-DATABASE-IMPLEMENTATION-PLAN.md`), which is staff-facing ("appointment booked," "escalation needs attention" — read by a business user in-app). Conflating "notify the customer their booking is confirmed" with "notify the staff member something happened" would blur two different audiences and delivery-tracking needs into one table.
- **Columns:** `id`, `business_id`, `appointment_id` (FK), `notification_type` (`confirmation` | `reschedule` | `cancellation`), `channel` (`email` — only value in MVP), `recipient_contact_id` (FK to `contacts`), `status` (`pending`, `sent`, `delivered`, `failed`), `attempt_count` (int, default 0), `sent_at` (nullable), `created_at`, `updated_at`.
- **Indexes:** `(business_id, appointment_id)`; `status` (for retry sweeps).
- **Delete behavior:** No hard delete — retained as delivery-audit history, same reasoning as `automation_runs`.
- **RLS:** Standard tenant RLS; write-only from server-side Automation Engine code.
- **Audit:** `notification.sent`, `notification.delivery_failed` — same event names `docs/implementation/03-FIRST-PRODUCTION-SLICE.md` Step 14 already defines; this table is the appointment-domain-specific instance of that general concept, not a competing one.
- **MVP scope:** Confirmation only is wired end to end for MVP; `reschedule`/`cancellation` notification types exist in the enum from day one (avoiding a schema change later) but sending them is in scope for [10-MVP-BACKLOG.md](10-MVP-BACKLOG.md)'s explicit inclusion list, not a stretch goal — cancellation/reschedule without a notice back to the customer would be a real product gap, not an acceptable MVP cut. **Reminders are not a `notification_type` here at all** — reminders require a scheduled job (a different mechanism, deferred per [10-MVP-BACKLOG.md](10-MVP-BACKLOG.md)), not just a new enum value.

## Summary table

| Table | New? | Tenant-owned | MVP |
|---|---|---|---|
| `locations` | Yes | Yes | Yes (single active location per business) |
| `services` | Yes | Yes | Yes |
| `resources` | Yes | Yes | Yes |
| `resource_services` | Yes | Yes | Yes |
| `availability_rules` | Refines existing draft | Yes | Yes |
| `availability_overrides` | Yes | Yes | Yes (manual, one-off only) |
| `appointments` | Refines existing draft | Yes | Yes (full state machine) |
| `appointment_events` | Yes | Yes | Yes |
| `notification_jobs` | Yes | Yes | Yes (confirmation, reschedule, cancellation) |
| `contacts` | Reused, not new | Yes | Already planned |
| `employee_assignments` | Reused, not new | Yes | Already planned |
