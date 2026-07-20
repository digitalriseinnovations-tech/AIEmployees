# Architecture

> **Purpose:** Define the platform's layer model, its engines and foundation services, and the technical/security boundaries that hold across every feature.
> **Scope:** System-wide structure — not a specific module's implementation (see [09-Platform-Modules.md](09-Platform-Modules.md)) and not the database schema itself (see [10-Database.md](10-Database.md)).
> **Status:** Frozen as Blueprint v1.1 — see [20-Decisions.md](20-Decisions.md). Not yet implemented; the repo currently contains only the default `create-next-app` scaffold.

## The six layers

The public architecture is frozen at six layers. Every feature belongs to exactly one layer; conflating layers (e.g., naming a channel as an employee, or exposing an internal capability as its own layer) is an architecture bug.

```
AI Core Platform
   → Channels
      → AI Employees
         → AI Workforce
            → Marketplace
               → Industry Operating Systems
```

| Layer | What it is | Customer/business-facing? | Doc |
|---|---|---|---|
| **1. AI Core Platform** | Five internal engines (Knowledge, Workflow, Conversation, Automation, Analytics) plus a set of foundation services (auth, audit logging, secrets, etc.) — see below. Carries no business responsibility of its own. | No — invisible to the business, used by every layer above it | [03-Architecture.md](03-Architecture.md) (this file) |
| **2. Channels** | The medium a customer uses to reach the business. V1: Website, Email, WhatsApp, Phone. Deferred: SMS, Instagram, Facebook Messenger, Google Business, mobile application surfaces. | Yes, but only as "where," never "what" | [04-Channels.md](04-Channels.md) |
| **3. AI Employees** | Seven independently installable templates, each defined purely by business responsibility, grouped into business-function categories (Sales, Operations, Customer Experience, Marketing, Knowledge). | Yes — this is "what" gets done | [05-AI-Employees.md](05-AI-Employees.md) |
| **4. AI Workforce** | A specific business's set of activated, configured employee instances — its roster. | Yes — this is the business's view of layer 3 | [06-AI-Workforce.md](06-AI-Workforce.md) |
| **5. Marketplace** | Discovery and distribution mechanism for additional employees, integrations, and packages beyond the first-party catalogue, browsable by business-function category. Built on top of the layer-3 template contract. | Future — not part of v1 | [07-Marketplace.md](07-Marketplace.md) |
| **6. Industry Operating Systems** | Named, packaged configurations (recommended workforce + knowledge templates + channel defaults) for a specific industry, distributed the same way as any other marketplace package. | Future — not part of v1 | [08-Operating-Systems.md](08-Operating-Systems.md) |

Layers 5 and 6 are ordered deliberately: Industry Operating Systems are themselves a *kind* of marketplace package (a bundle of employees + config), so the Marketplace mechanism (layer 5) must exist before Industry Operating Systems (layer 6) can be built on top of it. See [16-Roadmap.md](16-Roadmap.md).

### What is deliberately not a layer

Reusable internal capabilities, tools, and workflows that an employee uses to perform its job (e.g., the specific steps Appointment AI takes to check availability) are **implementation detail**, documented — if at all — inside the relevant employee's technical model in [05-AI-Employees.md](05-AI-Employees.md). They are never promoted to a public architecture layer, never independently installable, and never a Marketplace listing of their own. An AI Employee is the smallest unit a customer can hire, configure, or remove. See [02-Core-Principles.md](02-Core-Principles.md) rule 3 and [20-Decisions.md](20-Decisions.md).

## AI Core Platform: engines vs. foundation services

Layer 1 splits into two kinds of internal building block. Keep this distinction — an "engine" owns a domain concern with real decision-making logic; a "foundation service" is infrastructure every engine and module depends on but that isn't itself a domain engine.

### Engines

| Engine | Owns |
|---|---|
| **Knowledge Engine** | Stores and retrieves approved business knowledge content. Pure retrieval — it does not decide what content should exist; that's Knowledge Governance AI's job (an employee, layer 3), not this engine's. |
| **Workflow Engine** | Sequencing, conditions, workflow state, waiting periods, approval steps, human handoff, retry and fallback logic. **Decides what happens next.** |
| **Conversation Engine** | Stores messages/threads per `business_id`, regardless of originating channel. |
| **Automation Engine** | Execution of approved external actions: send email, send WhatsApp message, create calendar event, update CRM, trigger n8n, send notifications, call external APIs. **Executes the approved action.** |
| **Analytics Engine** | Aggregates metrics across employees, channels, leads, and appointments for the Analytics module ([09-Platform-Modules.md](09-Platform-Modules.md)). |

**Workflow Engine vs. Automation Engine — the boundary that must never blur:** the Workflow Engine is the decision-maker (what should happen next, given this conversation's state, and does it need a human?); the Automation Engine is the executor (given an already-approved action, carry it out against an external system). A feature that decides *whether* to send a confirmation email belongs in the Workflow Engine; the code that actually calls the email provider's API belongs in the Automation Engine. Never let one reimplement the other's job.

### Foundation services

Documented explicitly as foundation services, not as engines, because they don't make domain decisions — they make everything else safe and observable:

- Authentication
- Authorization
- Business memberships
- Multi-tenant data isolation
- Audit logging
- Secrets and integration credentials
- Notifications
- Usage metering
- Error monitoring
- Security controls

**Every automated action, every employee action, and every workflow transition must be audit logged.** This is a binding requirement (see [02-Core-Principles.md](02-Core-Principles.md) rule 7), and audit logging is a foundation service available to the Workflow Engine, the Automation Engine, and every employee — not something each one reimplements separately.

## Stack (current)

- **Framework**: Next.js (App Router), React, TypeScript
- **Styling**: Tailwind CSS
- **Hosting target**: Vercel (see [26-Deployment.md](26-Deployment.md))
- **Automation/external actions**: n8n and/or secure backend routes, invoked only by the Automation Engine — never called directly from the browser
- **Database**: Supabase PostgreSQL (ratified, see [20-Decisions.md](20-Decisions.md)) — not yet provisioned in this repo; see [10-Database.md](10-Database.md) for schema conventions

> This project was just bootstrapped from `create-next-app`. The sections below describe the target architecture per [`CLAUDE.md`](../CLAUDE.md), to be built incrementally per [17-Sprints.md](17-Sprints.md), not what exists in code today.

## High-level shape

```
Customer
  (Website / Email / WhatsApp / Phone — v1
   SMS / Instagram / Facebook Messenger / Google Business / mobile app surfaces — deferred)
        │
        ▼
   Channel Adapter          ← translates a channel's raw payload into a common conversation event
        │
        ▼
   AI Employee Runtime      ← resolves which employee(s) handle the event for this business
        │
        ├─▶ Knowledge Engine lookup (business-approved content only)
        ├─▶ Conversation Engine (stores messages/threads, per business_id)
        ├─▶ Lead / Appointment / Review record creation
        │
        ▼
   Workflow Engine          ← decides what happens next (conditions, waiting periods, approvals, human handoff, retry/fallback)
        │
        ▼
   Automation Engine        ← executes the approved external action (backend routes / n8n)
        │
        ▼
   Notifications (email, dashboard) → Business dashboard
```

Escalation to a human can be triggered by the AI Employee Runtime or the Workflow Engine at any point in this flow; it is not a separate path bolted on afterward.

## Multi-tenancy

Every table, query, cache key, and background job scopes by `business_id`. There is no "shared" customer data across businesses. See [10-Database.md](10-Database.md) for schema conventions and [02-Core-Principles.md](02-Core-Principles.md) rule 4.

## Employee templates vs. instances

- **Employee template**: the reusable definition of a job (e.g., "Appointment AI") — its default behavior, prompts, and required configuration fields. Lives in the platform catalogue.
- **Employee instance**: a business's activated, configured copy of a template — its knowledge sources, channel bindings, and any business-specific overrides.

## Channels as a separate concern

Channels are adapters, not employees. A channel adapter's job is strictly: receive/send messages on that medium, normalize the payload, and pass it to the AI Employee Runtime. Channel-specific quirks (WhatsApp templates, phone/IVR, email threading) stay inside the adapter and never leak into employee logic. The channel model must stay extensible — adding a new adapter (e.g., Instagram) must never require changing an employee template. See [04-Channels.md](04-Channels.md).

## Security boundaries

- Frontend (browser/client components): no secrets, no direct third-party API calls that require a secret key.
- Backend routes (Next.js Route Handlers / Server Actions): hold and use secrets, validate `business_id` scoping on every request, enforce role-based access.
- Automation Engine (backend routes + n8n): the only place external actions and integration secrets are used, and only for actions the Workflow Engine has already approved.

## Role-based access

Every authenticated user belongs to a business and has a role within it (see [10-Database.md](10-Database.md) for the roles/permissions model). Role checks happen server-side, not just hidden in the UI.

## Logging and escalation

Every automated action, employee action, and workflow transition (a message sent, an appointment created, an email fired, a handoff to a human) is logged via the audit logging foundation service, with actor (which employee/instance or engine), business_id, timestamp, and outcome. Any employee can escalate a conversation to a human teammate; escalations are visible in the dashboard's Conversations module.

## Build sequence

Architecture is built in the controlled stages defined in [`CLAUDE.md`](../CLAUDE.md) and tracked in [17-Sprints.md](17-Sprints.md) — auth and onboarding, then dashboard shell, then the employee catalogue, then knowledge, then the first Customer Support AI → Lead Generation AI → Appointment AI journey (over Website, Email, WhatsApp, and Phone), before Review Management AI, Lead Recovery AI, Marketing Campaign AI, Knowledge Governance AI, deferred channel adapters (SMS, Instagram, Facebook Messenger, Google Business, mobile app surfaces), the Marketplace, Industry Operating Systems, or billing.
