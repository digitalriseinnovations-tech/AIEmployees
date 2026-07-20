# Database Implementation Plan

> **Purpose:** Compare `docs/10-Database.md`'s conceptual schema with the actual repository (which has no schema at all) and define the minimum concrete entities needed for the first production slice.
> **Scope:** Entities required by [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md). Deferred employees/channels get placeholder-compatible fields where cheap (e.g., a `channel` enum that already includes `whatsapp`/`phone`) but no dedicated tables yet.
> **Status:** Planning only — **no migrations are created by this document**, per instruction. Database provider ratified as **Supabase PostgreSQL** (see [20-Decisions.md](../20-Decisions.md), 2026-07-20) — Sprint 1 is unblocked.

## Comparison with docs/10-Database.md

`docs/10-Database.md` lists a draft conceptual schema against a now-ratified provider (Supabase PostgreSQL) that is not yet provisioned. This document narrows that draft to what the first production slice actually needs, adds fields the conceptual version left implicit (qualification status, consent, RLS policy), and splits `automation_logs` into `automation_runs` + `workflow_events` per the Workflow/Automation Engine boundary frozen in Blueprint v1.1. Every table below is **new** — there is no existing schema to reuse or migrate from, so the "existing table reuse" field is "none" throughout and is stated once here rather than repeated 23 times.

## Global conventions (apply to every table below unless noted)

- `id`: UUID primary key.
- `business_id`: UUID, not null, foreign key to `businesses.id`, indexed — the tenant key for every tenant-owned table.
- `created_at` / `updated_at`: timestamptz, defaulted.
- RLS policy pattern (Postgres): `USING (business_id = current_setting('app.current_business_id')::uuid)` set per-request after authorization resolves the caller's active business — see [08-SECURITY-AND-TENANCY.md](08-SECURITY-AND-TENANCY.md).
- Migration requirement: every table is a **new migration**, additive only (no destructive changes possible since nothing exists yet).

## Identity & tenancy

### `users`
- **Purpose:** Human account record, one per person, independent of any business.
- **Tenant key:** None (platform-level, not tenant-owned).
- **Important fields:** `id`, `email` (unique), auth provider fields (managed by Supabase Auth if adopted — this table may be a thin mirror of the auth provider's user table rather than the source of truth).
- **Relationships:** One-to-many with `business_memberships`.
- **Indexes:** Unique on `email`.
- **RLS/authz policy:** A user may only read/update their own row.
- **Migration requirement:** New.
- **Existing table reuse:** None.
- **Data-retention:** Retain until account deletion request; see [08-SECURITY-AND-TENANCY.md](08-SECURITY-AND-TENANCY.md) data-deletion policy.

### `businesses`
- **Purpose:** A tenant.
- **Tenant key:** `id` is the tenant key referenced by every other table's `business_id`.
- **Important fields:** `id`, `name`, `profile` (description, hours, contact info — Step 3 of the first slice), `industry_package` (nullable, unused until industry OS work), `created_at`.
- **Relationships:** One-to-many with almost every other table.
- **Indexes:** None beyond primary key needed at MVP scale.
- **RLS/authz policy:** Readable/writable only by members of the business.
- **Migration requirement:** New — first table created, before any other tenant-owned table.
- **Existing table reuse:** None.
- **Data-retention:** Retain per business's active subscription/account status; define hard-delete policy before any real customer data is stored.

### `business_memberships`
- **Purpose:** Links a user to a business with a role — the foundation-service table for authorization.
- **Tenant key:** `business_id`.
- **Important fields:** `id`, `business_id`, `user_id`, `role` (enum: `owner`, `admin`, `member` for MVP), `status` (`invited`, `active`), `invited_at`, `accepted_at`.
- **Relationships:** Many-to-one with `businesses` and `users`.
- **Indexes:** Unique on (`business_id`, `user_id`); index on `user_id` (a user may belong to multiple businesses).
- **RLS/authz policy:** A user can read memberships only for businesses they belong to; only `owner`/`admin` can write new memberships.
- **Migration requirement:** New, alongside `businesses`.
- **Existing table reuse:** None.
- **Data-retention:** Retain for audit purposes even after a member is removed (soft-delete via `status`, not hard delete).

### `roles` / `permissions`
- **Purpose:** Fine-grained permission model.
- **Recommendation for MVP:** **Do not build separate `roles`/`permissions` tables yet.** A hard-coded enum (`owner`/`admin`/`member`) on `business_memberships` with permission checks in code covers everything the first production slice needs (Steps 1–17 never require more than "can manage the business" vs. "can view"). Building a full RBAC permission table now is speculative complexity ahead of a real requirement — revisit when a second role-differentiated feature (e.g., billing-only access) actually appears.
- **Migration requirement:** None for MVP; document as a deferred decision in [09-IMPLEMENTATION-BACKLOG.md](09-IMPLEMENTATION-BACKLOG.md) if a future sprint needs it.

## CRM core

### `contacts`
- **Purpose:** A person who has interacted with the business (may or may not become a lead).
- **Tenant key:** `business_id`.
- **Important fields:** `id`, `business_id`, `name` (nullable — may be captured partially), `email`, `phone`, `consent_marketing` (boolean, with timestamp), `created_via_conversation_id`.
- **Relationships:** One-to-many with `conversations`, `leads`.
- **Indexes:** Index on (`business_id`, `email`) for contact matching (Step 8's "matched by email" logic).
- **RLS/authz policy:** Standard tenant RLS.
- **Migration requirement:** New.
- **Existing table reuse:** None.
- **Data-retention:** Subject to the business's own privacy policy and applicable law (e.g., deletion-on-request) — see [08-SECURITY-AND-TENANCY.md](08-SECURITY-AND-TENANCY.md).

### `leads`
- **Purpose:** A captured, qualifiable prospect.
- **Tenant key:** `business_id`.
- **Important fields:** `id`, `business_id`, `contact_id`, `source_conversation_id`, `source_channel`, `qualification_status` (`unqualified`, `needs_follow_up`, `qualified`), `created_by_employee_assignment_id`.
- **Relationships:** Many-to-one with `contacts`, `conversations`; one-to-many with `appointments`.
- **Indexes:** Index on `business_id`, index on `contact_id`.
- **RLS/authz policy:** Standard tenant RLS.
- **Migration requirement:** New.
- **Existing table reuse:** None.
- **Data-retention:** Retain per business retention policy; no special MVP requirement beyond standard tenant data rules.

## Conversation

### `conversations`
- **Purpose:** A thread of interaction with a contact, channel-agnostic.
- **Tenant key:** `business_id`.
- **Important fields:** `id`, `business_id`, `channel` (enum: `website`, `email`, `whatsapp`, `phone` — enum includes deferred channels now so no schema change is needed when they ship), `contact_id` (nullable until captured), `employee_assignment_id`, `status` (`active`, `escalated`, `closed`).
- **Relationships:** One-to-many with `messages`; many-to-one with `contacts`, `channel_connections`.
- **Indexes:** Index on `business_id`, index on `status` (for escalation queries).
- **RLS/authz policy:** Standard tenant RLS.
- **Migration requirement:** New.
- **Existing table reuse:** None.
- **Data-retention:** Retain per business retention policy; conversations may contain PII from `contacts` and are in scope for data-deletion requests.

### `messages`
- **Purpose:** Individual messages within a conversation.
- **Tenant key:** `business_id` (denormalized from `conversations` for direct RLS without a join).
- **Important fields:** `id`, `business_id`, `conversation_id`, `sender_type` (`visitor`, `employee`, `human`), `content`, `knowledge_entry_id` (nullable, traceability for Step 7), `created_at`.
- **Relationships:** Many-to-one with `conversations`.
- **Indexes:** Index on `conversation_id`, ordered by `created_at`.
- **RLS/authz policy:** Standard tenant RLS.
- **Migration requirement:** New.
- **Existing table reuse:** None.
- **Data-retention:** Same as `conversations`.

## Scheduling

### `appointments`
- **Purpose:** A requested/confirmed appointment.
- **Tenant key:** `business_id`.
- **Important fields:** `id`, `business_id`, `lead_id`, `contact_id`, `starts_at`, `ends_at`, `timezone`, `status` (`confirmed`, `rescheduled`, `cancelled`), `source_channel`.
- **Relationships:** Many-to-one with `leads`, `contacts`.
- **Indexes:** Index on `business_id`, index on `starts_at` (availability queries).
- **RLS/authz policy:** Standard tenant RLS.
- **Migration requirement:** New.
- **Existing table reuse:** None.
- **Data-retention:** Retain per business retention policy; consider legal/scheduling-record requirements per industry later.

### `availability_rules`
- **Purpose:** Defines when a business is bookable (internally modeled availability for MVP — no external calendar integration yet, see [01-CURRENT-CODEBASE-AUDIT.md](01-CURRENT-CODEBASE-AUDIT.md)).
- **Tenant key:** `business_id`.
- **Important fields:** `id`, `business_id`, `day_of_week`, `start_time`, `end_time`, `timezone`, `slot_duration_minutes`.
- **Relationships:** Referenced by the Appointment AI availability lookup (Step 11); not a foreign key relationship to `appointments` (used to compute open slots by subtracting existing bookings).
- **Indexes:** Index on `business_id`.
- **RLS/authz policy:** Standard tenant RLS; writable by `owner`/`admin` only.
- **Migration requirement:** New.
- **Existing table reuse:** None.
- **Data-retention:** No special requirement — configuration data, not personal data.

## Knowledge

### `knowledge_sources`
- **Purpose:** Origin of a piece of knowledge (manually entered, imported document, URL — MVP supports manual entry only).
- **Tenant key:** `business_id`.
- **Important fields:** `id`, `business_id`, `type` (`manual` for MVP), `label`.
- **Relationships:** One-to-many with `knowledge_entries`.
- **Indexes:** Index on `business_id`.
- **RLS/authz policy:** Standard tenant RLS.
- **Migration requirement:** New.
- **Existing table reuse:** None.
- **Data-retention:** Retain per business retention policy.

### `knowledge_entries`
- **Purpose:** Approved (or draft) knowledge content the Knowledge Engine retrieves from.
- **Tenant key:** `business_id`.
- **Important fields:** `id`, `business_id`, `knowledge_source_id`, `content`, `embedding` (`vector` type, pgvector), `approved_at` (nullable — null means not retrievable), `approved_by_user_id`.
- **Relationships:** Many-to-one with `knowledge_sources`.
- **Indexes:** Index on `business_id`; vector index (e.g., HNSW/IVFFlat) on `embedding`, filtered by `business_id` and `approved_at IS NOT NULL`.
- **RLS/authz policy:** Standard tenant RLS; the Knowledge Engine's retrieval query must additionally filter `approved_at IS NOT NULL` at the query layer, not rely on RLS alone, since draft content is still tenant-visible in the dashboard.
- **Migration requirement:** New; requires the `pgvector` extension enabled on the database.
- **Existing table reuse:** None.
- **Data-retention:** Retain per business retention policy.

## Workforce & channels

### `employee_definitions`
- **Purpose:** Platform-owned catalogue of employee templates (Blueprint layer 3) — **not tenant-owned**.
- **Tenant key:** None.
- **Important fields:** `id`, `name` (e.g., "Lead Generation AI"), `category` (Sales/Operations/Customer Experience/Marketing/Knowledge, per `docs/05-AI-Employees.md`), `version`, `responsibility_summary`.
- **Relationships:** One-to-many with `employee_assignments`.
- **Indexes:** None beyond primary key at this scale.
- **RLS/authz policy:** Publicly readable (it's the catalogue, not tenant data); writable only by platform admins, not tenant users.
- **Migration requirement:** New; seed with exactly Lead Generation AI and Appointment AI for MVP (the other five exist as rows too, marked unavailable/deferred, so the catalogue UI has real data to filter rather than hard-coding availability in the frontend).
- **Existing table reuse:** None.
- **Data-retention:** N/A (platform configuration data).

### `employee_assignments`
- **Purpose:** A business's activated, configured instance of an employee template (Blueprint layer 4, AI Workforce).
- **Tenant key:** `business_id`.
- **Important fields:** `id`, `business_id`, `employee_definition_id`, `employee_definition_version`, `config` (jsonb — escalation contact, tone, etc.), `status` (`active`, `paused`).
- **Relationships:** Many-to-one with `employee_definitions`, `businesses`; one-to-many with `channel_connections`, `conversations`.
- **Indexes:** Index on `business_id`.
- **RLS/authz policy:** Standard tenant RLS.
- **Migration requirement:** New.
- **Existing table reuse:** None.
- **Data-retention:** Retain for audit purposes even after deactivation (soft-delete via `status`).

### `channel_connections`
- **Purpose:** A business's connected channel instance (a website widget config, an email inbox), bound to an employee assignment.
- **Tenant key:** `business_id`.
- **Important fields:** `id`, `business_id`, `employee_assignment_id`, `channel` (same enum as `conversations.channel`), `config` (jsonb — allowed domains for website, inbound address for email), `status`, `credentials_ref` (nullable, points to `integration_credentials`).
- **Relationships:** Many-to-one with `employee_assignments`.
- **Indexes:** Index on `business_id`; index on (`channel`, `config->>'domain'`) for website widget lookup by origin.
- **RLS/authz policy:** Standard tenant RLS; the widget's public message endpoint (Step 6) does **not** use the authenticated-user RLS path at all — it validates the request against `channel_connections.config` (domain allow-list) directly, since the caller is an anonymous visitor, not a logged-in tenant user. This distinction must be explicit in code, not implied.
- **Migration requirement:** New.
- **Existing table reuse:** None.
- **Data-retention:** Retain for audit purposes even after disconnection.

## Engine execution & audit

### `workflows` (proposed as a lightweight reference table, not a full definition store for MVP)
- **Purpose:** Names the Workflow Engine's known decision flows (e.g., "lead_generation_conversation," "appointment_booking") for reporting/joins — actual step logic lives in code (Inngest functions), not as data.
- **Tenant key:** None (platform-level).
- **Recommendation for MVP:** A static enum in code may be sufficient instead of a table; only create this table if `workflow_events` needs a foreign key beyond a string identifier. Default to **no table**, revisit if reporting needs prove otherwise.

### `workflow_events`
- **Purpose:** Audit trail of every Workflow Engine decision/state transition.
- **Tenant key:** `business_id`.
- **Important fields:** `id`, `business_id`, `conversation_id`, `employee_assignment_id`, `event_type` (e.g., `decision_made`, `escalation_triggered`, `handoff`), `from_state`, `to_state`, `reason`, `created_at`.
- **Relationships:** Many-to-one with `conversations`, `employee_assignments`.
- **Indexes:** Index on `conversation_id`; index on `business_id`.
- **RLS/authz policy:** Standard tenant RLS; write-only from server-side Workflow Engine code, never client-writable.
- **Migration requirement:** New.
- **Existing table reuse:** None.
- **Data-retention:** Retain at least as long as the related `conversations` row, for audit/debugging.

### `automation_runs`
- **Purpose:** Audit trail of every action the Automation Engine executes (Blueprint's `automation_logs`, renamed here to pair naturally with `workflow_events`).
- **Tenant key:** `business_id`.
- **Important fields:** `id`, `business_id`, `actor_employee_assignment_id`, `action_type` (`send_email`, `create_appointment`, etc.), `payload` (jsonb), `result` (`success`, `failed`, `retrying`), `attempt_count`, `created_at`.
- **Relationships:** Many-to-one with `employee_assignments`.
- **Indexes:** Index on `business_id`; index on `action_type` for operational dashboards.
- **RLS/authz policy:** Standard tenant RLS; write-only from server-side Automation Engine code.
- **Migration requirement:** New.
- **Existing table reuse:** None.
- **Data-retention:** Retain at least as long as related records; may contain third-party request/response payloads — redact secrets before storing (see [08-SECURITY-AND-TENANCY.md](08-SECURITY-AND-TENANCY.md)).

### `audit_logs`
- **Purpose:** General-purpose audit trail for actions not already covered by `workflow_events`/`automation_runs` — human actions (business created, member invited, knowledge approved) and any employee action that isn't itself an Automation Engine execution (e.g., `lead.qualified`, which is a Workflow Engine decision recorded as a business event, not an external action).
- **Tenant key:** `business_id`.
- **Important fields:** `id`, `business_id`, `actor_type` (`user`, `employee_assignment`, `system`), `actor_id`, `event_type`, `payload` (jsonb), `created_at`.
- **Relationships:** Loosely polymorphic on `actor_id`; no hard foreign key (actor could be a user or an employee assignment).
- **Indexes:** Index on `business_id`; index on `event_type`.
- **RLS/authz policy:** Standard tenant RLS; readable by all business members, writable only by server-side code.
- **Migration requirement:** New — build this table in Sprint 1, before there's anything meaningful to log (see [01-CURRENT-CODEBASE-AUDIT.md](01-CURRENT-CODEBASE-AUDIT.md)).
- **Existing table reuse:** None.
- **Data-retention:** Retain indefinitely for audit integrity unless a specific legal/data-deletion request requires redaction of PII within a log payload.

## Platform services

### `notifications`
- **Purpose:** Records a business-facing notification (e.g., "appointment booked," "escalation needs attention") and its delivery state.
- **Tenant key:** `business_id`.
- **Important fields:** `id`, `business_id`, `recipient_user_id`, `type`, `payload` (jsonb), `channel` (`email`, `in_app`), `status` (`sent`, `delivered`, `failed`), `read_at`.
- **Relationships:** Many-to-one with `users` (recipient).
- **Indexes:** Index on (`business_id`, `recipient_user_id`).
- **RLS/authz policy:** Readable only by the recipient user within their business.
- **Migration requirement:** New.
- **Existing table reuse:** None.
- **Data-retention:** Retain per business retention policy; not typically sensitive beyond normal tenant data rules.

### `usage_events`
- **Purpose:** Raw event stream feeding the Analytics Engine.
- **Tenant key:** `business_id`.
- **Important fields:** `id`, `business_id`, `event_name` (matches the "Analytics event" column in [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md)), `properties` (jsonb), `created_at`.
- **Relationships:** None (append-only event log; joins are by `business_id`/timestamp for aggregation, not foreign keys).
- **Indexes:** Index on (`business_id`, `event_name`, `created_at`).
- **RLS/authz policy:** Standard tenant RLS for read; write-only from server-side code.
- **Migration requirement:** New.
- **Existing table reuse:** None.
- **Data-retention:** Consider a rollup/archive strategy once volume grows; no MVP requirement beyond storing raw events.

### `integration_credentials`
- **Purpose:** Secure *reference* to a third-party credential (email provider API key, future WhatsApp/telephony credentials) — never the secret value itself.
- **Tenant key:** `business_id` (nullable — some credentials may be platform-level, e.g., a shared sending domain, rather than per-business).
- **Important fields:** `id`, `business_id` (nullable), `provider` (`resend`, future: `whatsapp_bsp`, `telephony`), `secret_ref` (a key/path into the secrets manager or Vercel env — **not** the value), `mode` (`test`, `production`), `status`.
- **Relationships:** Referenced by `channel_connections.credentials_ref`.
- **Indexes:** Index on `business_id`.
- **RLS/authz policy:** Standard tenant RLS; `secret_ref` column must never be selected by any client-facing query — enforce via a view or explicit column allow-list in the data-access layer, not just trust that nobody queries `SELECT *`.
- **Migration requirement:** New.
- **Existing table reuse:** None.
- **Data-retention:** Retain reference rows for audit; actual secret rotation/deletion happens in the secrets manager, independent of this table's lifecycle.

## What is explicitly deferred from this plan

- Dedicated tables for the five deferred employees and WhatsApp/Phone channel specifics — the `channel` and employee catalogue enums are built wide enough now to avoid a breaking schema change later, but no WhatsApp/Phone-specific fields are added until [10-MVP-SPRINT-PLAN.md](10-MVP-SPRINT-PLAN.md)'s "After MVP" phase.
- `roles`/`permissions` as dedicated tables (see rationale above).
- `workflows` as a full definition-store table (see rationale above).
- Industry Operating System / Marketplace-related tables — out of scope until those layers are built per `docs/16-Roadmap.md`.
