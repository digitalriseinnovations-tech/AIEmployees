# API

> **Purpose:** Set the conventions for where API/server logic lives and how it must handle tenancy, roles, and secrets.
> **Scope:** Backend route and server-action conventions. Does not cover database schema ([10-Database.md](10-Database.md)) or third-party integration specifics ([25-Integrations.md](25-Integrations.md)).
> **Status:** Conventions defined ahead of implementation; no route exists yet in code.

## Where API logic lives

All access to tenant data, third-party integrations, and anything requiring a secret happens in **secure backend routes** (Next.js Route Handlers / Server Actions) or in **n8n** workflows triggered by those routes — never directly from client/browser code. See [03-Architecture.md](03-Architecture.md) and [02-Core-Principles.md](02-Core-Principles.md) rule 6.

A route that decides *whether* an action should happen (sequencing, conditions, approvals, human handoff) is calling into the **Workflow Engine**; a route that actually *performs* an already-approved external action (send email, send WhatsApp message, call a third-party API) is calling into the **Automation Engine**. Keep these calls distinct in code the same way they're distinct in [03-Architecture.md](03-Architecture.md) — a route should never let an Automation Engine call decide policy, and never let a Workflow Engine call reach an external API directly.

## Every request must resolve a business_id and a role

No backend route trusts a `business_id` passed from the client without verifying the authenticated user actually belongs to that business (see [10-Database.md](10-Database.md), `business_users`). Every route:

1. Authenticates the caller.
2. Resolves their business membership(s) and role.
3. Scopes every query it makes to the resolved `business_id` — never one supplied unchecked by the client.
4. Checks the role against the action being performed (role-based access, see [02-Core-Principles.md](02-Core-Principles.md) rule 4 and [03-Architecture.md](03-Architecture.md)).

## Secrets

- Integration secrets (WhatsApp Business API keys, email provider keys, telephony credentials, database service-role keys) are read only from server-side environment variables or a secrets manager, inside backend routes or n8n.
- A backend route may return the *result* of using a secret (e.g., "message sent") but never the secret itself, and never a payload that embeds it.
- See [25-Integrations.md](25-Integrations.md) for the test/production mode requirement per integration.

## Conventions (to ratify as the API is built)

- Prefer Next.js Route Handlers under a versioned path if external consumers are ever expected (e.g., `/api/v1/...`); Server Actions are fine for dashboard-only, first-party UI interactions.
- Every mutating action that an AI Employee or a human takes which affects real-world state (sending a message, creating an appointment, sending an email) writes an `automation_logs` row via the Automation Engine, and every Workflow Engine decision writes a `workflow_events` row (see [10-Database.md](10-Database.md)) — before or atomically with the action/decision itself.
- Errors returned to the client should never leak internals (stack traces, secret-adjacent config, other tenants' identifiers).

## Human escalation as an API concern

Escalating a conversation to a human is a first-class API action, not a UI-only state flip — it must be triggerable by an AI Employee mid-conversation (e.g., low confidence, explicit customer request) as well as by a human reviewing Conversations. See [02-Core-Principles.md](02-Core-Principles.md) rule 7 and [09-Platform-Modules.md](09-Platform-Modules.md).

## Open questions

Track provider-specific API decisions (which email service, which WhatsApp BSP, which telephony vendor) in [20-Decisions.md](20-Decisions.md) as they're made, and their integration details in [25-Integrations.md](25-Integrations.md).
