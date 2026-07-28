# Clinic Pilot Definition

> **Purpose:** Choose a first target clinic type and define what "pilot" actually means and when outreach should start.
> **Scope:** Go-to-market judgment, not engineering. Readiness milestones referenced here are defined in [10-MVP-BACKLOG.md](10-MVP-BACKLOG.md).
> **Status:** Blueprint v1 — a recommendation, not a signed contract with a real clinic.

## Candidates evaluated

Physiotherapy, chiropractic, counselling, dental, wellness, cosmetic, veterinary, and small-specialist clinics — the candidate list this task was scoped against.

## Recommendation: Physiotherapy (chiropractic as an equally-qualified backup)

**Why physiotherapy fits best:**

- **Resource model matches Core exactly.** A physio clinic is typically one or a handful of practitioners, each independently bookable — the cleanest possible instance of "Resource = a person," no room/equipment coupling to model around.
- **Service complexity matches MVP.** Overwhelmingly two service shapes — initial assessment and follow-up session — which is precisely the default Clinic Configuration catalogue in [06-CLINIC-CONFIGURATION.md](06-CLINIC-CONFIGURATION.md), not a coincidence but the reason that default was chosen.
- **High booking frequency.** Physio patients typically return weekly over several weeks, so a pilot clinic generates a meaningful volume of real bookings (and therefore real signal on the booking flow and the concurrency guarantee) quickly, rather than waiting months for enough data to matter.
- **Low regulatory/intake complexity.** No insurance pre-authorization workflows, no imaging/lab integration expectations a clinic owner might reasonably assume "booking software" should handle — keeps the pilot inside this blueprint's actual scope instead of surfacing a stream of out-of-scope requests in week one.
- **Low incumbent lock-in.** Many small physio/chiro practices run on spreadsheets, generic Website contact forms, or a basic booking widget rather than an entrenched practice-management suite — less displacement friction than dental (often on established practice-management software with billing/insurance ties) or veterinary (often bundled with clinical records systems).

**Why not the others, briefly:** Dental, veterinary, and cosmetic clinics carry meaningfully higher resource/equipment coupling (a dental chair, an operatory, imaging equipment) and often expect insurance/billing integration a first pilot has no business promising. Counselling is schedule-simple like physiotherapy but carries higher data-sensitivity expectations (mental health records) that add compliance weight not worth taking on for a first, unproven pilot. Small-specialist clinics are too heterogeneous a category to reason about generically.

**Chiropractic** shares physiotherapy's exact profile (single-resource-type, two-service-shape, recurring visits, low incumbent lock-in) and is named as an equally valid first choice if a physiotherapy prospect isn't available when outreach begins — not a fallback in the sense of "worse," just untested in this specific write-up.

## Pilot offer summary

A hand-held pilot, not a self-serve signup: the team configures or closely assists configuring the clinic's services/resources/hours (Sprint C's Clinic Workspace, per [10-MVP-BACKLOG.md](10-MVP-BACKLOG.md)), monitors early bookings directly, and treats the pilot clinic's real usage as the acceptance test this blueprint's design decisions have been made against on paper. In exchange, the pilot clinic gets free or heavily discounted access during the pilot window and a direct line to shape what ships next — standard pilot terms, not a unique commercial structure invented here (commercial/pricing terms belong in `docs/29-Pricing.md`, out of this blueprint's scope).

## Demo-, pilot-, and production-readiness — restated for outreach planning

See [10-MVP-BACKLOG.md](10-MVP-BACKLOG.md) for the full definitions. For outreach purposes specifically:

- **Conversations and relationship-building with prospective clinics can begin immediately** — there is no engineering gate on talking to people, understanding their actual booking pain points, or validating the physiotherapy/chiropractic choice above against real feedback. This should start now, in parallel with Sprint A, not wait for any implementation milestone.
- **A real clinic should not touch the live product before pilot-ready (end of Sprint C).** Letting a real clinic depend on the product before Sprint C's exit criteria (self-serve configuration, real notifications, workspace management) risks a bad first impression on the one relationship this blueprint is explicitly designed to earn — and giving a real clinic write access to a database before AC-003's concurrency test is proven (Sprint A) risks the single worst possible failure mode (a real double-booking) on a real patient.
- **Demo-ready (end of Sprint B)** is the right point to *show* the product to a prospective pilot clinic — a live walkthrough on seeded data — to close the pilot commitment, ahead of actually onboarding them at Sprint C.

## Earliest sales and outreach milestones

| Milestone | Timing | What it unlocks |
|---|---|---|
| Prospect conversations begin | Now | Validate the physiotherapy/chiropractic choice, build a short list of candidate pilot clinics |
| First live demo to a prospect | End of Sprint B (demo-ready) | Close a signed/verbal pilot commitment |
| First real clinic onboarded | End of Sprint C (pilot-ready) | Real bookings, real signal, the actual acceptance test for this blueprint |
| Open beyond a hand-held pilot | End of Sprint D (production-ready) | A second clinic can be onboarded with less hands-on support |
