# Architecture

> **Purpose:** Define the platform's layer model and the technical/security boundaries that hold across every feature.
> **Scope:** System-wide structure — not a specific module's implementation (see [09-Platform-Modules.md](09-Platform-Modules.md)) and not the database schema itself (see [10-Database.md](10-Database.md)).
> **Status:** Target architecture, not yet implemented — the repo currently contains only the default `create-next-app` scaffold.

## The six layers

The platform is organized into six strictly separated layers. Every feature belongs to exactly one layer; conflating layers (e.g., naming a channel as an employee, or putting business logic in an infrastructure engine) is an architecture bug. See [20-Decisions.md](20-Decisions.md) for the decision that made this model explicit.

| Layer | What it is | Customer/business-facing? | Doc |
|---|---|---|---|
| **1. Infrastructure Engines** | Internal technical subsystems that provide capabilities but carry no business responsibility of their own: the Knowledge Engine (stores/retrieves approved content), the Conversation Engine (stores messages/threads), the Automation Engine (backend routes + n8n, executes external actions), the Notification Engine (email/dashboard alerts), the Identity & Access Engine (auth, roles), and the Audit/Logging Engine. | No — invisible to the business, used by every layer above it | [03-Architecture.md](03-Architecture.md) (this file) |
| **2. Channels** | The medium a customer uses to reach the business: Website, Mobile application, Email, WhatsApp, Phone, Social media. | Yes, but only as "where," never "what" | [04-Channels.md](04-Channels.md) |
| **3. AI Employees** | Reusable templates defined purely by business responsibility (Customer Support AI, Lead Generation AI, Appointment AI, Review AI, Lead Recovery AI, Marketing Campaign AI). | Yes — this is "what" gets done | [05-AI-Employees.md](05-AI-Employees.md) |
| **4. AI Workforce** | A specific business's set of activated, configured employee instances — its roster. | Yes — this is the business's view of layer 3 | [06-AI-Workforce.md](06-AI-Workforce.md) |
| **5. Marketplace** | Discovery and distribution mechanism for additional employees, integrations, and packages beyond the first-party catalogue. Built on top of the layer-3 template contract. | Future — not part of v1 | [07-Marketplace.md](07-Marketplace.md) |
| **6. Industry Operating Systems** | Named, packaged configurations (recommended workforce + knowledge templates + channel defaults) for a specific industry, distributed the same way as any other marketplace package. | Future — not part of v1 | [08-Operating-Systems.md](08-Operating-Systems.md) |

Layers 5 and 6 are ordered deliberately: Industry Operating Systems are themselves a *kind* of marketplace package (a bundle of employees + config), so the Marketplace mechanism (layer 5) must exist before Industry Operating Systems (layer 6) can be built on top of it. See [16-Roadmap.md](16-Roadmap.md).

## Stack (current)

- **Framework**: Next.js (App Router), React, TypeScript
- **Styling**: Tailwind CSS
- **Hosting target**: Vercel (see [26-Deployment.md](26-Deployment.md))
- **Automation/external actions**: n8n and/or secure backend routes — never called directly from the browser
- **Database**: not yet chosen/provisioned — see [10-Database.md](10-Database.md) for the required shape once selected

> This project was just bootstrapped from `create-next-app`. The sections below describe the target architecture per [`CLAUDE.md`](../CLAUDE.md), to be built incrementally per [17-Sprints.md](17-Sprints.md), not what exists in code today.

## High-level shape

```
Customer (Website / WhatsApp / Phone / Email / Social)
        │
        ▼
   Channel Adapter          ← translates a channel's raw payload into a common conversation event
        │
        ▼
   AI Employee Runtime      ← resolves which employee(s) handle the event for this business
        │
        ├─▶ Knowledge lookup (business-approved content only)
        ├─▶ Conversation store (per business_id)
        ├─▶ Lead / Appointment / Review record creation
        └─▶ Escalation to human (if uncertain or requested)
        │
        ▼
   Secure backend routes / n8n  ← the only place external actions and secrets are used
        │
        ▼
   Notifications (email, dashboard) → Business dashboard
```

## Multi-tenancy

Every table, query, cache key, and background job scopes by `business_id`. There is no "shared" customer data across businesses. See [10-Database.md](10-Database.md) for schema conventions and [02-Core-Principles.md](02-Core-Principles.md) rule 4.

## Employee templates vs. instances

- **Employee template**: the reusable definition of a job (e.g., "Appointment AI") — its default behavior, prompts, and required configuration fields. Lives in the platform catalogue.
- **Employee instance**: a business's activated, configured copy of a template — its knowledge sources, channel bindings, and any business-specific overrides.

## Channels as a separate concern

Channels are adapters, not employees. A channel adapter's job is strictly: receive/send messages on that medium, normalize the payload, and pass it to the AI Employee Runtime. Channel-specific quirks (WhatsApp templates, phone/IVR, email threading) stay inside the adapter and never leak into employee logic. See [04-Channels.md](04-Channels.md).

## Security boundaries

- Frontend (browser/client components): no secrets, no direct third-party API calls that require a secret key.
- Backend routes (Next.js Route Handlers / Server Actions): hold and use secrets, validate `business_id` scoping on every request, enforce role-based access.
- n8n (or equivalent workflow layer): used for external actions that benefit from visual workflows, retries, or third-party orchestration (e.g., sending confirmation emails, notifying a business, syncing to external calendars).

## Role-based access

Every authenticated user belongs to a business and has a role within it (see [10-Database.md](10-Database.md) for the roles/permissions model). Role checks happen server-side, not just hidden in the UI.

## Logging and escalation

Every automated action (a message sent, an appointment created, an email fired) is logged with actor (which employee/instance), business_id, timestamp, and outcome. Any employee can escalate a conversation to a human teammate; escalations are visible in the dashboard's Conversations module.

## Build sequence

Architecture is built in the controlled stages defined in [`CLAUDE.md`](../CLAUDE.md) and tracked in [17-Sprints.md](17-Sprints.md) — auth and onboarding, then dashboard shell, then the employee catalogue, then knowledge, then the first Customer Support AI → Lead Generation AI → Appointment AI journey, before Review AI, Lead Recovery AI, Marketing Campaign AI, the Marketplace, Industry Operating Systems, or billing.
