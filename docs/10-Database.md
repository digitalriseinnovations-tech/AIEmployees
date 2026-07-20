# Database

> **Purpose:** Define the required multi-tenant schema shape and non-negotiable data conventions for whichever database is chosen.
> **Scope:** Schema/data-layer conventions (part of layer 1, AI Core Platform, in [03-Architecture.md](03-Architecture.md)). Does not cover API access patterns ([11-API.md](11-API.md)) or hosting ([26-Deployment.md](26-Deployment.md)).
> **Status:** Provider ratified — **Supabase PostgreSQL** (see [20-Decisions.md](20-Decisions.md), 2026-07-20) — but no database is provisioned in this repo yet (stage 1 of [`CLAUDE.md`](../CLAUDE.md)'s development sequence, not started). The entity plan below stays conceptual here; the concrete implementation plan is [docs/implementation/04-DATABASE-IMPLEMENTATION-PLAN.md](implementation/04-DATABASE-IMPLEMENTATION-PLAN.md).

## Non-negotiable conventions

- **Every tenant-owned table has a `business_id` column**, indexed, and every query filters by it — no exceptions, no "shared" rows.
- Row-level isolation should be enforced as close to the data layer as possible (e.g., database-level row security if the chosen provider supports it), not solely in application code, so a missed `WHERE` clause can't leak data across tenants.
- No table, schema, or database is created per industry or per business. One schema serves everyone. See [08-Operating-Systems.md](08-Operating-Systems.md).
- Foreign keys should reference within the same `business_id` wherever practical, to make cross-tenant joins structurally awkward rather than merely discouraged.

## Core entities (draft — ratify via 20-Decisions.md as schema work begins)

| Entity | Purpose | Key fields (indicative) |
|---|---|---|
| `businesses` | A tenant. | id, name, industry_package, created_at |
| `users` | Human accounts. | id, email, auth fields |
| `business_users` | Role-based membership linking a user to a business. | business_id, user_id, role |
| `employee_templates` | Platform catalogue of employee types. | id, name, responsibility, category (Sales/Operations/Customer Experience/Marketing/Knowledge — see [05-AI-Employees.md](05-AI-Employees.md)), supported_channels, version |
| `employee_instances` | A business's activated, configured employee. | id, business_id, template_id, template_version, config, status |
| `channels` | A business's connected channel (a WhatsApp number, website widget, inbox, etc.). | id, business_id, type, credentials_ref, status |
| `employee_channel_bindings` | Which instances are active on which channels. | employee_instance_id, channel_id |
| `knowledge_items` | Approved business knowledge content. | id, business_id, content, approved_at |
| `conversations` | A thread of interaction with a customer. | id, business_id, channel_id, employee_instance_id, status |
| `messages` | Individual messages within a conversation. | id, conversation_id, sender_type, content, created_at |
| `leads` | A captured prospect. | id, business_id, source_conversation_id, status |
| `appointments` | A requested/confirmed appointment. | id, business_id, lead_id, requested_time, status |
| `reviews` | Tracked/requested reviews. | id, business_id, source, rating, content |
| `automation_logs` | Audit trail of every action the Automation Engine executes. | id, business_id, actor_employee_instance_id, action, payload, result, created_at |
| `workflow_events` | Audit trail of every Workflow Engine decision/state transition (conditions evaluated, waiting periods, approval steps, handoff triggers). | id, business_id, conversation_id, employee_instance_id, event_type, from_state, to_state, created_at |
| `escalations` | Handoffs from an AI Employee to a human. | id, business_id, conversation_id, reason, resolved_by |

Note `credentials_ref` on `channels`: the row references where a secret lives (e.g., a secrets manager key), it never stores the secret itself. See [11-API.md](11-API.md) and [02-Core-Principles.md](02-Core-Principles.md) rule 6.

## Templates vs. instances at the data layer

`employee_templates` is platform-owned and has no `business_id`. `employee_instances` is tenant-owned, references a template and the version it was created from, and stores the business's own configuration separately from the template's defaults — so updating a template never silently mutates a business's already-running instance. See [02-Core-Principles.md](02-Core-Principles.md) rule 5.

## Logging table shape

`automation_logs` and `workflow_events` together must capture enough to answer "which employee, for which business, did or decided what, when, with what result" without joining half the schema — this is what makes [02-Core-Principles.md](02-Core-Principles.md) rule 7 (every automated action, employee action, and workflow transition is logged) actually auditable. Keep the two tables separate: `automation_logs` records what the Automation Engine *executed*; `workflow_events` records what the Workflow Engine *decided* — merging them would blur the same boundary [03-Architecture.md](03-Architecture.md) draws between the two engines.

## Choosing a provider

Decided: **Supabase PostgreSQL**, with Postgres Row Level Security plus mandatory server-side business-membership checks for tenant enforcement, and Supabase Auth/Storage for the adjacent identity and file-storage foundation services. See [20-Decisions.md](20-Decisions.md) (2026-07-20) for the full rationale and [docs/implementation/04-DATABASE-IMPLEMENTATION-PLAN.md](implementation/04-DATABASE-IMPLEMENTATION-PLAN.md) for the concrete entity plan.
