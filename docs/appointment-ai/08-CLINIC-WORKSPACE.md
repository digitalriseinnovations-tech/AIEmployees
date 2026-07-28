# Minimal Clinic Staff Workspace

> **Purpose:** Define the smallest staff-facing surface that makes Appointment AI Core actually usable by a real clinic — not a full practice-management UI.
> **Scope:** Staff-facing screens only. Visitor-facing flow is [07-WEBSITE-EXPERIENCE.md](07-WEBSITE-EXPERIENCE.md).
> **Status:** Blueprint v1.

## Design principle

Minimal means: a clinic owner can configure their booking setup and see/manage what's been booked, without needing engineering help — and nothing more. Anything beyond that (calendar views with drag-and-drop rescheduling, staff-to-staff messaging, reporting dashboards) is explicitly out of scope for this blueprint's MVP; see [10-MVP-BACKLOG.md](10-MVP-BACKLOG.md).

## Required screens

### 1. Configuration — Locations, Services, Resources
- Create/edit the business's one active `location` ([03-DATA-MODEL.md](03-DATA-MODEL.md)).
- CRUD `services` (name, duration, buffers).
- CRUD `resources` (name, type) and their `resource_services` capability mapping (checkbox list: "which services does this practitioner perform").
- Owner/admin only, per the existing role restriction in `docs/implementation/08-SECURITY-AND-TENANCY.md` ("write access to configuration... restricted to owner/admin").

### 2. Availability configuration
- Per-resource weekly hours (`availability_rules`) — a simple day-of-week × time-range editor, not a full calendar widget.
- One-off blocks (`availability_overrides`, `blocked` type only for MVP per [03-DATA-MODEL.md](03-DATA-MODEL.md)) — "block this resource from X to Y."

### 3. Appointments list
- A filterable list (by status, by resource, by date range) of `appointments` — **a list view, not a calendar/grid view**, for MVP. A calendar view is a plausible, expected post-MVP enhancement but is a genuinely separate UI investment (drag-and-drop, visual overlap handling) not required to make the product usable — a clinic can operate from a sorted list of upcoming bookings on day one.
- Each row shows: customer name/contact, service, resource, time, status.
- Row-level actions: mark `completed`, mark `no_show` (both per [04-BOOKING-STATE-MACHINE.md](04-BOOKING-STATE-MACHINE.md), staff-only, manual), cancel (with reason), reschedule (opens the same slot-selection flow the visitor uses, per [07-WEBSITE-EXPERIENCE.md](07-WEBSITE-EXPERIENCE.md) step 8, staff-initiated instead of visitor-initiated).
- Read access is available to all business members (per `docs/implementation/08-SECURITY-AND-TENANCY.md`'s "read access is generally available to all members"); mutating actions (cancel, reschedule, mark status) follow the same role rule as configuration.

### 4. Appointment detail / timeline
- Opening a single appointment shows its `appointment_events` history ([03-DATA-MODEL.md](03-DATA-MODEL.md)) — created, held, confirmed, any reschedules with previous times, cancellation reason if applicable. This is the direct payoff of `appointment_events` existing as its own table: a staff member can see "what happened to this booking" without engineering access to raw audit tables.

### 5. Manual booking (staff-initiated)
- Staff can create a booking on a customer's behalf (e.g., a phone call that isn't yet a channel — see [12-VENDOR-DECISIONS.md](12-VENDOR-DECISIONS.md) on Phone) through the same service/resource/slot-selection flow as the Website widget, reusing the same `draft → held → confirmed` path and the same race-safety guarantee — never a separate, less-safe "admin override" write path directly into `appointments`.

## What is explicitly not built

- Calendar/grid visual view (see §3).
- Recurring appointment series (e.g., "book this patient every Tuesday") — a real feature, deliberately deferred, not silently assumed trivial.
- Staff-to-staff notes/messaging beyond the single `notes` field already on `appointments`.
- Multi-location switching UI (moot for MVP's single-location scope).
- Reporting/analytics beyond what the platform-wide Analytics module (`docs/09-Platform-Modules.md`) already provides generically.
