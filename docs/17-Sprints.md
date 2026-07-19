# Sprints

> **Purpose:** Break the roadmap's phases into concrete, trackable sprints with explicit exit criteria.
> **Scope:** Sprint-level execution tracking for the v1 journey. Phase-level sequencing lives in [16-Roadmap.md](16-Roadmap.md); this file must never contradict it.
> **Status:** Living tracker — all 10 sprints currently `Not started`. This is the current priority document (see [00-START-HERE.md](00-START-HERE.md)).

This file is a living tracker. Update it as sprints start, finish, or get re-scoped — don't let it drift from what's actually happening in the repo. Each sprint should map to one or more phases in [16-Roadmap.md](16-Roadmap.md).

## How to use this file

- One section per sprint, in order.
- Each sprint lists its goal, the roadmap phase(s) it covers, and its exit criteria (what must be true/working to call it done).
- Mark a sprint's status as `Not started`, `In progress`, or `Done`.
- When a sprint finishes, log any resulting architectural or product decisions in [20-Decisions.md](20-Decisions.md) rather than leaving them buried here.

## Sprint 1 — Architecture & Database Design

**Status:** Not started
**Roadmap phase:** 1
**Goal:** Choose and provision a database, ratify the multi-tenant schema in [10-Database.md](10-Database.md).
**Exit criteria:** Core tables exist with `business_id` scoping enforced; provider choice recorded in [20-Decisions.md](20-Decisions.md).

## Sprint 2 — Auth & Business Onboarding

**Status:** Not started
**Roadmap phase:** 2
**Goal:** A business can sign up, create their business record, and invite teammates with roles.
**Exit criteria:** `businesses`, `users`, `business_users` populated end to end through real UI; role-based access enforced server-side.

## Sprint 3 — Shared Dashboard Shell

**Status:** Not started
**Roadmap phase:** 3
**Goal:** Navigation shell for all modules in [09-Platform-Modules.md](09-Platform-Modules.md), even where module content is still empty-state only.
**Exit criteria:** Every module is reachable, scoped to the logged-in business, with correct empty states.

## Sprint 4 — AI Employee Catalogue

**Status:** Not started
**Roadmap phase:** 4
**Goal:** Employee templates exist and are browsable; a business can activate an instance.
**Exit criteria:** Customer Support AI, Lead Generation AI, and Appointment AI templates exist; activation creates an `employee_instance` row.

## Sprint 5 — Knowledge System

**Status:** Not started
**Roadmap phase:** 5
**Goal:** Businesses can add knowledge content and explicitly approve it before it's usable.
**Exit criteria:** Draft vs. approved states work; only approved content is retrievable by an employee.

## Sprint 6 — Customer Support AI

**Status:** Not started
**Roadmap phase:** 6
**Goal:** Live chat answering from approved knowledge, storing conversations, across all four v1 channel adapters (Website, Email, WhatsApp, Phone — see [04-Channels.md](04-Channels.md)).
**Exit criteria:** A real website visitor conversation is answered correctly and appears in Conversations; Email, WhatsApp, and Phone adapters exist and route to the same employee (may land after the Website path if sequenced within the sprint, but are not deferred to a later sprint).

## Sprint 7 — Lead Generation AI

**Status:** Not started
**Roadmap phase:** 7
**Goal:** Conversations that show buying intent become leads automatically, via the Lead Generation AI employee.
**Exit criteria:** Leads module shows real leads sourced from real conversations, attributed to Lead Generation AI.

## Sprint 8 — Appointment AI

**Status:** Not started
**Roadmap phase:** 8
**Goal:** Booking intent detected mid-conversation hands off to Appointment AI, which collects details and creates a request.
**Exit criteria:** Appointments module shows a real appointment request created this way.

## Sprint 9 — Email Notifications

**Status:** Not started
**Roadmap phase:** 9
**Goal:** Confirmation email to the customer, notification to the business, both via a secure backend/n8n path.
**Exit criteria:** Both emails send reliably in test mode; production mode is a deliberate switch (see [25-Integrations.md](25-Integrations.md)).

## Sprint 10 — Analytics & Testing

**Status:** Not started
**Roadmap phase:** 10
**Goal:** Baseline analytics across the v1 journey; the full journey is tested end to end.
**Exit criteria:** [24-Release-Checklist.md](24-Release-Checklist.md) passes for the v1 journey.
