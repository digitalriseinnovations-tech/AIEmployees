# Core vs. Clinic Configuration Boundary

> **Purpose:** Draw the one line that determines whether Appointment AI is a reusable product or nine separate booking engines wearing a shared logo.
> **Scope:** The generic domain model (Core) and what is deliberately pushed into configuration (Clinic Configuration, and by extension any future industry configuration). Concrete tables in [03-DATA-MODEL.md](03-DATA-MODEL.md).
> **Status:** Blueprint v1. The mapping below is designed to be *provably* right for Clinics and *plausibly* right elsewhere — see the discipline note at the end.

## The rule

**Core owns structure. Configuration owns vocabulary and defaults.** If a concept changes shape between industries (a different number of fields, a different relationship, a different state), it belongs in Core as a generic structure. If it only changes labels, examples, or starting values, it belongs in configuration. Anything that can't be decided this way yet is deferred, not guessed — see [10-MVP-BACKLOG.md](10-MVP-BACKLOG.md).

## Generic domain concepts (Core — industry-blind)

| Core concept | Definition | Owned by |
|---|---|---|
| **Location** | A place or site the business operates from, with a timezone. | [03-DATA-MODEL.md](03-DATA-MODEL.md) `locations` |
| **Resource** | The bookable unit whose time is actually being reserved — a person or an asset. | `resources` |
| **Service** | A bookable offering with a duration, optionally requiring specific resource capability. | `services` |
| **Resource capability** | Which resources can deliver which services. | `resource_services` |
| **Customer** | The person booking. **Not a new table** — reuses the platform-wide `contacts` table (see [03-DATA-MODEL.md](03-DATA-MODEL.md) §"Why no `customers` table"). | `contacts` (platform CRM core, `docs/implementation/04-DATABASE-IMPLEMENTATION-PLAN.md`) |
| **Availability rule** | A recurring weekly schedule for a resource. | `availability_rules` |
| **Availability override** | A one-off exception (blocked time, closure) for a resource. | `availability_overrides` |
| **Appointment** | An instance of Service + Resource + Location + time range + Customer. | `appointments` |
| **Appointment event** | The appointment's own lifecycle timeline. | `appointment_events` |

None of these names or shapes are clinic-specific. A clinic's "Doctor" is a Resource; a salon's "Stylist" is a Resource; a restaurant's "Table" is a Resource. This is the entire reusability bet, and it is made here, in the schema — not in prompts, not in UI copy.

## Cross-industry mapping (illustrative, not built)

| Industry | Location | Resource | Service | Customer-facing label |
|---|---|---|---|---|
| **Clinic (built this blueprint)** | Clinic site | Practitioner (doctor, physio, therapist) | Consultation, follow-up, procedure | "Patient" |
| Dentist | Dental office | Dentist / hygienist | Cleaning, checkup, procedure | "Patient" |
| Salon | Salon location | Stylist | Haircut, color, treatment | "Client" |
| Spa | Spa location | Therapist / room | Massage, facial, treatment | "Guest" |
| Restaurant | Restaurant location | Table (resource capacity = seats, deferred — see §"Known gap") | Reservation (duration = seating window) | "Guest" |
| Cleaning company | Service area (location = the *business's* base, not the job site — deferred field) | Cleaner or crew | Standard clean, deep clean | "Customer" |
| Daycare | Daycare site | Staff member handling tours (**not** an enrollment slot — Appointment AI books tours/trial days only, never a child's ongoing enrollment) | Facility tour, trial day | "Parent" |
| Consultant | Office or "remote" (a Location row with no physical address) | The consultant themself | Discovery call, session | "Client" |
| Vet clinic | Clinic site | Veterinarian / vet tech | Checkup, vaccination, procedure | "Pet owner" |

This table is a design check, not a commitment — none of these nine rows beyond Clinic is validated against a real customer, and none is built. Its purpose is to catch a Core design that secretly only works for Clinics before code is written, not to pre-plan nine industries.

## What is deliberately industry-specific (Clinic Configuration)

- **Terminology**: "Doctor" vs "Stylist" vs "Table," "Patient" vs "Client" vs "Guest" — label overrides only, stored as configuration strings, never new columns.
- **Service catalogue starting defaults**: A clinic configuration ships suggested services ("New Patient Consultation," "Follow-up") a clinic owner can edit or replace; it is a starting point, not a constraint enforced by Core.
- **Intake fields**: What a booking form asks for beyond name/contact — e.g., "reason for visit" for a clinic vs. "vehicle make/model" for an auto shop (out of this blueprint's scope, illustrative only). See [06-CLINIC-CONFIGURATION.md](06-CLINIC-CONFIGURATION.md).
- **Cancellation/reschedule policy defaults**: e.g., "must cancel 24 hours ahead" — a configured value on the business's Appointment AI instance, not a Core rule.
- **Escalation copy and rules specific to a clinical setting** (e.g., "this looks urgent, please call the clinic directly" phrasing) — configuration content, not Core logic.

## Known gap this blueprint does not resolve

Resources with **capacity greater than one** (a restaurant table seating four covers per slot, a class with multiple attendees) do not fit the Core model as designed here — Core assumes one appointment consumes one resource's time exclusively (see [05-AVAILABILITY-ENGINE.md](05-AVAILABILITY-ENGINE.md)). This is flagged honestly as a **known limitation of Blueprint v1**, not silently papered over: it means the Restaurant and group-class rows in the mapping table above are *not yet* provably correct, only plausible pending a capacity concept being added to Core later. Clinics do not need this (one practitioner, one patient, one slot), so it does not block this blueprint's MVP.

## Discipline note

Per the approved Sprint Review recommendation: this mapping is deliberately not exhaustively engineered for all nine industries before a second one is a real customer. It exists to prove the Clinic-shaped Core doesn't accidentally bake in a clinic-only assumption (e.g., "every resource is a licensed person" — false for Restaurant's Table, caught by this exercise and left as the honest gap above, not forced to fit). The correctness bar for this blueprint is: **provably right for Clinics, plausibly right elsewhere, honest about what isn't yet either.**
