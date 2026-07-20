# Blueprint-to-Code Traceability

> **Purpose:** Map every Blueprint v1.1 architectural component to what exists in this repository today and what must be built, so no engine, service, channel, or employee is implemented from a misremembered version of the architecture.
> **Scope:** The AI Core Platform engines, foundation services, V1 channels, and the two employees in the first production slice. Does not cover the five deferred employees or deferred channels — see [10-MVP-SPRINT-PLAN.md](10-MVP-SPRINT-PLAN.md) "After MVP."
> **Status:** Based on [01-CURRENT-CODEBASE-AUDIT.md](01-CURRENT-CODEBASE-AUDIT.md) — every "current repository implementation" cell below is "none" because nothing beyond the `create-next-app` scaffold exists. This is stated once here and not repeated as a caveat on every row.

## AI Core Platform — Engines

| Engine | Blueprint responsibility (`docs/03-Architecture.md`) | Current repo implementation | Required new implementation | Owning module | Dependencies | Testing requirement |
|---|---|---|---|---|---|---|
| **Knowledge Engine** | Retrieve approved business knowledge; no opinion on quality | None | `knowledge_entries`/`knowledge_sources` tables (approved-only), embedding pipeline, retrieval function returning content + source + confidence | Knowledge module ([09-Platform-Modules.md](../09-Platform-Modules.md)) | Postgres + pgvector, tenant auth | Unit: retrieval returns only approved content, scoped to `business_id`. Integration: Lead Generation AI gets correct answer for a seeded FAQ. |
| **Workflow Engine** | Decide what happens next: sequencing, conditions, waiting periods, approvals, human handoff, retry/fallback | None | State-machine/step-function layer (proposed: Inngest) driving each employee's decision points; `workflow_events` audit table | Shared, used by every employee | Job runner (Inngest), audit logging foundation service | Unit: each decision branch (continue / escalate / wait) tested in isolation. Integration: a full conversation drives the workflow through at least one wait + one escalation path. |
| **Conversation Engine** | Store messages/threads per `business_id`, channel-agnostic | None | `conversations`/`messages` tables, a single write/read API used by every channel adapter | Conversations module | Tenant auth, channel adapters | Unit: message ordering, thread continuity. Integration: same conversation is readable identically regardless of originating channel. |
| **Automation Engine** | Execute already-approved external actions; retry failures; record results | None | Action-execution layer (send email, create appointment, call external API) wrapping the Automation Engine's allowed action list; retry policy | Shared, invoked only by Workflow Engine decisions | Job runner, `integration_credentials`, `automation_logs` | Unit: each action type executes and logs correctly. Integration: a forced provider failure retries per policy and logs the failure. |
| **Analytics Engine** | Aggregate metrics across employees/channels/leads/appointments | None | `usage_events` table + aggregation queries backing the Analytics module | Analytics module | Depends on every other engine emitting events | Unit: an emitted event is queryable in aggregate. Integration: a full v1 journey produces a correct funnel count. |

## AI Core Platform — Foundation services

| Service | Blueprint responsibility | Current repo implementation | Required new implementation | Owning module | Dependencies | Testing requirement |
|---|---|---|---|---|---|---|
| **Authentication** | Verify who's calling | None | Supabase Auth (ratified) integration, session handling in Next.js middleware | Cross-cutting | Supabase project | Integration: sign-up/sign-in/sign-out round trip. |
| **Authorization** | Verify what the caller may do | None | Role model on `business_memberships`, server-side permission checks per route | Cross-cutting | Authentication, `business_memberships` | Unit: each role/action pair. Integration: a member without permission is rejected server-side even if the UI hides the button. |
| **Business memberships** | Link a user to a business with a role | None | `business_memberships` table, invite flow | Team module | Authentication, `businesses` | Integration: invited user can access only the business they were invited to. |
| **Multi-tenant data isolation** | No query ever crosses `business_id` | None | RLS policies on every tenant table + a server-side helper that always requires a resolved `business_id` | Cross-cutting | Database, authentication | **Mandatory:** automated test asserting a second seeded business cannot read the first business's rows, run against every tenant table. |
| **Audit logging** | Every automated action, employee action, workflow transition logged | None | Single logging helper called from Automation Engine and Workflow Engine, `audit_logs` table | Cross-cutting | Database | Unit: helper writes expected shape. Integration: a full v1 journey produces a complete, attributable audit trail. |
| **Secrets** | Never in frontend code, server-only | None | Vercel env vars per environment; `integration_credentials` reference table (pointer only, no secret value) | Cross-cutting | Deployment platform | Manual: grep build output/client bundle for known secret values before each release. |
| **Notifications** | "Business notified" delivery path | None | Minimal in-app notification + email-based business alert | Overview/Settings modules | Email integration, Automation Engine | Integration: appointment creation produces a business notification. |
| **Usage metering** | Track usage for future billing/limits | None | `usage_events` emission from each engine | Analytics/Settings | Analytics Engine | Deferred beyond MVP correctness testing — verify events emit, not billing math. |
| **Error monitoring** | Catch and surface runtime failures | None | Sentry (proposed) wired into Route Handlers/Server Actions | Cross-cutting | Sentry project | Manual: forced error in staging appears in monitoring within expected latency. |
| **Security controls** | General hardening (rate limits, input validation, etc.) | None | Rate limiting on public endpoints (website widget, inbound email webhook), input validation at every boundary | Cross-cutting | — | See [08-SECURITY-AND-TENANCY.md](08-SECURITY-AND-TENANCY.md) for the full checklist. |

## V1 Channels

| Channel | Blueprint status (`docs/04-Channels.md`) | Current repo implementation | Required new implementation | Owning module | Dependencies | Testing requirement | MVP status |
|---|---|---|---|---|---|---|---|
| **Website** | V1 | None | Embeddable widget, conversation-creation Route Handler, domain restriction | Channels module | Conversation Engine, auth | E2E: widget on a test page completes a full conversation | **In first production slice** |
| **Email** | V1 | None | Inbound webhook, outbound send via Resend (ratified), threading by contact | Channels module | Conversation Engine, Resend | E2E: inbound email creates a conversation; outbound reply delivers | **In first production slice** |
| **WhatsApp** | V1 (architecturally) | None | WhatsApp Business API (BSP) integration, template message handling | Channels module | Conversation Engine, a BSP account | Not built for first slice | **Deferred** — see decision below |
| **Phone** | V1 (architecturally) | None | Telephony/voice provider integration, IVR or voice-to-text pipeline | Channels module | Conversation Engine, telephony vendor | Not built for first slice | **Deferred** — see decision below |

**Reconciling with Blueprint v1.1:** Blueprint v1.1 (`docs/20-Decisions.md`) places Website, Email, WhatsApp, and Phone together as v1-scope channels, none of them "deferred." The current task's launch instruction narrows the **first production release** to Website and Email, with WhatsApp/Phone built after that release is stable — *unless* the audit found a production-ready reusable integration for either. [01-CURRENT-CODEBASE-AUDIT.md](01-CURRENT-CODEBASE-AUDIT.md) found **no** reusable integration of any kind for WhatsApp or Phone (or anything else) in this repository, so the "unless" condition is not met. This is a **sequencing** decision within the already-frozen architecture, not a change to it — WhatsApp and Phone remain correctly classified as v1-scope channels in Blueprint v1.1; they are simply built second within v1, immediately after Website/Email ship. See the final report's answer to "Can Website and Email launch before WhatsApp and Phone?"

## Initial AI Employees (first production slice)

| Employee | Blueprint responsibility (`docs/05-AI-Employees.md`) | Current repo implementation | Required new implementation | Owning module | Dependencies | Testing requirement |
|---|---|---|---|---|---|---|
| **Lead Generation AI** | Recognize buying intent, capture as a lead | None | Runtime that answers from Knowledge Engine, captures contact info, creates a `leads` row, hands off to Appointment AI on booking intent | AI Employees / Conversations / Leads modules | Knowledge Engine, Conversation Engine, Workflow Engine | See [06-MVP-EMPLOYEE-CONTRACTS.md](06-MVP-EMPLOYEE-CONTRACTS.md) |
| **Appointment AI** | Identify booking intent, collect details, create appointment request | None | Availability lookup, slot offering, `appointments` row creation, confirmation trigger | Appointments module | Workflow Engine, Automation Engine (confirmation email), `availability_rules` | See [06-MVP-EMPLOYEE-CONTRACTS.md](06-MVP-EMPLOYEE-CONTRACTS.md) |

The remaining five employees (Lead Recovery AI, Customer Support AI, Review Management AI, Marketing Campaign AI, Knowledge Governance AI) are out of scope for this traceability pass — they are unaffected by this plan and remain deferred per `docs/16-Roadmap.md`.

## Cross-cutting dependency order

This table is the basis for the sprint sequencing in [10-MVP-SPRINT-PLAN.md](10-MVP-SPRINT-PLAN.md):

```
Authentication + Authorization + Multi-tenant isolation + Audit logging
        │
        ▼
Knowledge Engine  ──────────────┐
        │                       │
        ▼                       ▼
Conversation Engine   (knowledge retrieval available to any employee)
        │
        ▼
Website channel  ──▶  Lead Generation AI  ──▶  Workflow Engine (escalation/handoff)
        │                       │
        ▼                       ▼
Email channel          Appointment AI  ──▶  Automation Engine (confirmation email)
        │                       │
        ▼                       ▼
Notifications          Analytics Engine + error monitoring
```

No engine or employee below a dependency in this chain can be meaningfully tested until the one above it exists — this ordering is binding on [09-IMPLEMENTATION-BACKLOG.md](09-IMPLEMENTATION-BACKLOG.md).
