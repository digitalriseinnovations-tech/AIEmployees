# Current Codebase Audit

> **Purpose:** Establish ground truth about what exists in this repository today, capability by capability, so the implementation plan is built on fact rather than on what Blueprint v1.1 assumes.
> **Scope:** Code and configuration only — `app/`, `package.json`, `tsconfig.json`, `.gitignore`, and everything else at repo root outside `docs/`. Documentation content is treated as intent, not implementation.
> **Status:** Audit complete as of this pass. Repository inspected directly (file tree, `package.json`, `.gitignore`, env files, `app/layout.tsx`, `app/page.tsx`) — nothing was assumed from `docs/`.

## Headline finding

**The repository contains only the unmodified `create-next-app` scaffold.** There is no database, no auth, no API route, no server action, no background job, no external integration, and no line of product code. Every one of the 34 capabilities below is classified **absent**. This is not a gap list against a partially built product — it is a from-zero starting point. Treat every "recommended action" in this document as a build task, not a fix.

### What actually exists

| Path | Content |
|---|---|
| `app/layout.tsx` | Default root layout — Geist fonts, no auth/tenant context |
| `app/page.tsx` | Default `create-next-app` marketing page (Next.js logo, template links) |
| `app/globals.css` | Default Tailwind v4 import + light/dark CSS variables |
| `public/*.svg` | Default Next.js template icons |
| `package.json` | `next`, `react`, `react-dom`, Tailwind v4, TypeScript, ESLint. **No other dependency of any kind** — no ORM, no auth library, no queue library, no AI SDK, no testing framework beyond ESLint. |
| `.gitignore` | Standard Next.js ignores; `.env*` is ignored (no env file present yet) |

No `lib/`, `src/`, `components/`, `server/`, `api/`, `middleware.ts`, `prisma/`, `drizzle/`, `supabase/`, or test directory exists.

## Technology assumptions used in this and later implementation documents

The following stack was proposed here and has since been **ratified** in [docs/20-Decisions.md](../20-Decisions.md) (2026-07-20), except where marked still-proposed. Sprint 1 (see [09-IMPLEMENTATION-BACKLOG.md](09-IMPLEMENTATION-BACKLOG.md), Task T-001) is unblocked.

| Concern | Choice | Status | Why |
|---|---|---|---|
| Database | **Supabase PostgreSQL** | **Ratified** | Native Postgres Row Level Security directly satisfies `docs/10-Database.md`'s "enforce isolation as close to the data layer as possible" requirement, on a Vercel-compatible service. |
| Authentication | **Supabase Auth** | **Ratified** | Bundled with the database choice; avoids running a second identity system. |
| Tenant enforcement | **Postgres RLS + mandatory server-side business-membership checks** | **Ratified** | RLS alone is not trusted as the sole boundary — see [08-SECURITY-AND-TENANCY.md](08-SECURITY-AND-TENANCY.md). |
| File storage | **Supabase Storage** | **Ratified** | Bundled with the database choice; no separate object-storage vendor needed for MVP. |
| Hosting | **Vercel** | **Ratified** | Matches the existing Next.js scaffold and `docs/26-Deployment.md`. |
| Outbound/inbound email | **Resend** (send) + provider inbound webhook (receive) | **Ratified** | Vercel-ecosystem-native, has delivery/bounce webhooks needed for the Email channel contract. |
| Appointment availability | **Internally modeled** (no external calendar) | **Ratified** | Google/Outlook calendar integrations are explicitly deferred until the internal appointment workflow is stable. |
| ORM / schema | Prisma | Still proposed | Mature migration tooling, works cleanly with Supabase Postgres — not part of the product-owner's ratified list; revisit if a different preference emerges before Sprint 1. |
| Vector search | pgvector (Postgres extension, via Supabase) | Still proposed | Avoids a second data store for Knowledge Engine retrieval. |
| Background jobs / durable workflow | Inngest | Still proposed | Purpose-built for what the Workflow Engine needs (step functions, waits, retries). |
| AI model access | Anthropic API via the Vercel AI SDK | Still proposed | Standard tool-calling path from a Next.js server route. |
| Error monitoring | Sentry (or Vercel's built-in observability) | Still proposed | Needed before any employee ships to production. |

Every capability entry below assumes this stack **only for describing what a production-ready version would look like** — the "current status" and "missing components" columns describe today's repository regardless of stack.

## Classification legend

- **absent** — does not exist in any form.
- **visual_only** — UI exists but has no working logic/data behind it.
- **partially_implemented** — some real logic exists but is incomplete or unsafe to ship.
- **reusable_foundation** — solid, general-purpose code that the product layer can build on directly.
- **production_ready** — safe to point real tenant traffic at today.

## Summary table

| # | Capability | Classification |
|---|---|---|
| 1 | Authentication | absent |
| 2 | Authorization | absent |
| 3 | Users | absent |
| 4 | Businesses | absent |
| 5 | Business memberships | absent |
| 6 | Multi-tenant isolation | absent |
| 7 | Database access | absent |
| 8 | API conventions | absent |
| 9 | Background jobs | absent |
| 10 | Queues | absent |
| 11 | Webhooks | absent |
| 12 | Audit logging | absent |
| 13 | Secrets | absent |
| 14 | Notifications | absent |
| 15 | Usage tracking | absent |
| 16 | Error monitoring | absent |
| 17 | Analytics | absent |
| 18 | Knowledge storage | absent |
| 19 | Vector search | absent |
| 20 | Conversations | absent |
| 21 | Messages | absent |
| 22 | Contacts | absent |
| 23 | Leads | absent |
| 24 | Appointments | absent |
| 25 | Calendars | absent |
| 26 | Email | absent |
| 27 | Website chat | absent |
| 28 | Workflows | absent |
| 29 | Automations | absent |
| 30 | AI model access | absent |
| 31 | Agent execution | absent |
| 32 | Tools | absent |
| 33 | Prompts | absent |
| 34 | Integrations | absent |

Every row shares the same shape (file paths: none; database tables: none; reusable components: none; mocked components: none), so the detail below is grouped by theme and states what's **missing and required**, plus the security/tenant concerns that must be designed in from the first line of code rather than retrofitted.

## 1–6. Identity & tenancy (Authentication, Authorization, Users, Businesses, Business memberships, Multi-tenant isolation)

- **Current status:** absent. No auth provider, no session handling, no `middleware.ts`, no user or business concept anywhere in code.
- **Missing components:** sign-up/sign-in flow, session/JWT handling, `users`/`businesses`/`business_memberships` tables, role model, a server-side "resolve current business + role" helper used by every route.
- **Security concerns:** this is the highest-risk gap in the repository — every other capability depends on it. Building any product feature before this exists risks hard-coding an implicit single-tenant assumption that's expensive to unwind later.
- **Tenant-isolation concerns:** none enforced today because there is no concept of a tenant yet. This must be the very first thing built (see [09-IMPLEMENTATION-BACKLOG.md](09-IMPLEMENTATION-BACKLOG.md), Task 001) — per `docs/02-Core-Principles.md` rule 4, isolation must be enforced at the data layer, not bolted on after tables exist.
- **Recommended action:** Sprint 1 in full. Supabase Auth for identity; `business_memberships` table with `role` column; Postgres RLS policies keyed on `business_id` from day one, before any tenant-owned table is created.

## 7–8. Database access & API conventions

- **Current status:** absent. No ORM, no client, no `lib/db.ts`, no Route Handlers, no Server Actions.
- **Missing components:** Prisma (or equivalent) schema and client, a single server-side data-access entry point that always requires a resolved `business_id`, versioned Route Handler structure per `docs/11-API.md`.
- **Recommended action:** Establish the data-access pattern in Sprint 1 alongside auth — every subsequent table/route follows the same convention rather than each sprint inventing its own.

## 9–11. Background jobs, queues, webhooks

- **Current status:** absent. No job runner, no queue table, no inbound webhook route.
- **Missing components:** Inngest (proposed) wiring for Workflow Engine steps and Automation Engine retries; inbound webhook routes for email delivery/bounce events (Sprint 6) and, later, WhatsApp/telephony provider events.
- **Recommended action:** Introduce the job/queue mechanism no later than Sprint 4 (Lead Generation AI needs asynchronous retry-capable actions); do not build ad hoc `setTimeout`/fire-and-forget code as a placeholder, since that pattern is expensive to migrate off later.

## 12. Audit logging

- **Current status:** absent.
- **Missing components:** `audit_logs` table, a single logging helper called from the Automation Engine and Workflow Engine boundary, not from scattered call sites.
- **Recommended action:** Build the logging helper in Sprint 1 (even before there's anything meaningful to log) so every capability built afterward calls it from day one — retrofitting audit logging after several employees exist is how gaps happen. Required by `docs/02-Core-Principles.md` rule 7.

## 13. Secrets

- **Current status:** absent. No env file, no secrets manager wiring, `.env*` is gitignored but nothing populates it yet.
- **Missing components:** Vercel environment variable configuration per environment (local/preview/production), an `integration_credentials` reference table that stores *pointers* to secrets, never the secrets themselves (see [04-DATABASE-IMPLEMENTATION-PLAN.md](04-DATABASE-IMPLEMENTATION-PLAN.md)).
- **Security concerns:** none yet because nothing handles a secret today — but this is the pattern most likely to be gotten wrong under time pressure once integrations begin. Must be reviewed before the first real integration credential (email provider API key) is stored.
- **Recommended action:** Establish the pattern in Sprint 1, populate first real secret in Sprint 6 (email).

## 14. Notifications

- **Current status:** absent.
- **Missing components:** in-app/dashboard notification model, "business notified" delivery path used by the v1 journey's "business notified" step.
- **Recommended action:** Minimal version needed by Sprint 5 (appointment confirmations); full notification center is post-MVP.

## 15–17. Usage tracking, error monitoring, analytics

- **Current status:** absent. No Sentry/observability SDK, no analytics event table or provider.
- **Missing components:** error monitoring wired into every Route Handler/Server Action before production traffic; `usage_events` and analytics aggregation for the Analytics Engine.
- **Recommended action:** Error monitoring is a Sprint 1 concern (catch problems from the first deployed feature onward); usage/analytics aggregation is Sprint 7 per the roadmap, but raw event *emission* should start as early as Sprint 4 so there's history to aggregate later.

## 18–19. Knowledge storage & vector search

- **Current status:** absent.
- **Missing components:** `knowledge_sources`/`knowledge_entries` tables, approval-state field, pgvector column + embedding pipeline, retrieval function backing the Knowledge Engine contract ([05-ENGINE-CONTRACTS.md](05-ENGINE-CONTRACTS.md)).
- **Recommended action:** Sprint 2, ahead of any employee that needs to answer questions.

## 20–23. Conversations, messages, contacts, leads

- **Current status:** absent.
- **Missing components:** `conversations`, `messages`, `contacts`, `leads` tables; a Conversation Engine data-access layer; lead-qualification logic.
- **Recommended action:** Sprint 3 (conversation/message model + website widget) and Sprint 4 (leads, via Lead Generation AI).

## 24–25. Appointments, calendars

- **Current status:** absent.
- **Missing components:** `appointments` table, `availability_rules` table, a calendar integration or internally modeled availability (no calendar provider connected today).
- **Recommended action:** Sprint 5, building internally modeled availability (business sets working hours in-app). **Decided:** external Google/Outlook calendar integrations are deferred until the internal appointment workflow is stable (see [20-Decisions.md](../20-Decisions.md), 2026-07-20) — this is no longer an open question.

## 26–27. Email, website chat

- **Current status:** absent. No embeddable widget, no inbound/outbound email handling.
- **Missing components:** embeddable widget script + Route Handler for website chat (Sprint 3); Resend integration + inbound webhook for email (Sprint 6).
- **Recommended action:** As sequenced in `docs/16-Roadmap.md` and this plan's Sprint 3/6.

## 28–29. Workflows, automations

- **Current status:** absent. No Workflow Engine or Automation Engine code of any kind exists — these are pure Blueprint v1.1 concepts today, not implementations.
- **Missing components:** everything — see [05-ENGINE-CONTRACTS.md](05-ENGINE-CONTRACTS.md) for the target contract.
- **Recommended action:** Minimal versions needed starting Sprint 4 (Lead Generation AI's escalation/handoff logic already needs a workflow decision point).

## 30–33. AI model access, agent execution, tools, prompts

- **Current status:** absent. No AI SDK dependency in `package.json`, no prompt files, no tool-calling scaffold.
- **Missing components:** Anthropic API wiring, a tool-calling loop scoped per employee, versioned prompt storage, a hard boundary preventing an employee from calling a tool the Workflow Engine hasn't approved (see `docs/02-Core-Principles.md` rule 7 and [08-SECURITY-AND-TENANCY.md](08-SECURITY-AND-TENANCY.md) for prompt-injection/tool-permission concerns).
- **Recommended action:** Sprint 4, scoped tightly to Lead Generation AI's actual needs (answer from approved knowledge, capture contact, hand off) — do not build a general-purpose agent framework speculatively ahead of the first real employee.

## 34. Integrations

- **Current status:** absent. Zero third-party integrations of any kind.
- **Recommended action:** First integration is the email provider (Sprint 6); WhatsApp/Phone integrations are explicitly out of scope for the first production slice (see [07-MVP-CHANNEL-CONTRACTS.md](07-MVP-CHANNEL-CONTRACTS.md)).

## Overall recommended action

Do not start on any employee-, channel-, or engine-specific feature before Sprint 1 (auth, tenancy, audit foundation) is real and verified. Every capability above depends on `business_id`-scoped access existing first; building anything else earlier guarantees a retrofit.
