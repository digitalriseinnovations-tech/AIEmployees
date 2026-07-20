# Security and Tenant Isolation

> **Purpose:** Define the concrete security and tenant-isolation requirements the first production slice must satisfy before any real customer data touches it.
> **Scope:** MVP-relevant concerns (Website + Email, Lead Generation AI + Appointment AI). Concerns specific to WhatsApp/Phone or the five deferred employees are noted but not designed in depth here.
> **Status:** Requirements-complete, not implemented or reviewed against real code (there is no code yet).

**Every business-owned record must have an explicit tenant boundary.** This document exists to make that testable, not just aspirational — see the mandatory test requirement under "Tenant-scoped queries" below.

## Authentication flow

1. User signs up or signs in via Supabase Auth (ratified).
2. Session token issued, validated on every request via Next.js middleware.
3. Middleware resolves the authenticated `user_id` but does **not** resolve a `business_id` — a user may belong to multiple businesses, so the active business is a separate, explicit selection (e.g., stored in session state or passed per-request), never inferred from "the only business a token was issued for."
4. Public, unauthenticated endpoints (widget message endpoint, inbound email webhook) do **not** go through this flow at all — they have their own validation path (domain allow-list, webhook signature) documented in [07-MVP-CHANNEL-CONTRACTS.md](07-MVP-CHANNEL-CONTRACTS.md). This distinction must be explicit in the routing/middleware structure, not left implicit.

## Business membership checks

Every authenticated request that touches tenant data resolves membership fresh from `business_memberships` (or a short-lived cache, not a stale JWT claim) before proceeding. A membership that was revoked mid-session must take effect on the next request, not only after token expiry.

## Authorization

- Role check (`owner`/`admin`/`member`) happens server-side on every mutating action, in the same code path as the membership check — never solely in the frontend.
- Read access is generally available to all members of a business; write access to configuration (knowledge approval, employee activation, availability rules, team invites) is restricted to `owner`/`admin` for MVP.
- AI employee actions execute with **no user identity** — they act as a system actor scoped to `business_id` via the `employee_assignment_id`, distinct from any human user's permissions. An employee's allowed actions are bounded by [06-MVP-EMPLOYEE-CONTRACTS.md](06-MVP-EMPLOYEE-CONTRACTS.md)'s "allowed/forbidden actions," not by a human role.

## Tenant-scoped queries

- Every tenant table (see [04-DATABASE-IMPLEMENTATION-PLAN.md](04-DATABASE-IMPLEMENTATION-PLAN.md)) has `business_id` and a Postgres RLS policy scoping it.
- The application layer sets the current business context per request (e.g., `SET LOCAL app.current_business_id`) immediately after authorization resolves it, before any query runs.
- **Mandatory automated test:** a seeded two-business dataset, run against every tenant table, asserting Business A's authenticated session cannot read or write Business B's rows — via the API, not just via a direct database check. This test must exist before Sprint 1 is considered done (see [09-IMPLEMENTATION-BACKLOG.md](09-IMPLEMENTATION-BACKLOG.md), Task 001) and must be re-run (not just re-trusted) every time a new tenant table is added.

## Server-side enforcement

No authorization or tenant-scoping decision is made in client-side code. The frontend may hide a button a user can't use, but the server independently re-checks — client-side checks are a UX convenience, never a security boundary.

## Secure integration secrets

- Secrets live in Vercel environment variables (per environment) or a secrets manager; `integration_credentials` stores only a reference (see [04-DATABASE-IMPLEMENTATION-PLAN.md](04-DATABASE-IMPLEMENTATION-PLAN.md)).
- No Route Handler, Server Action, or Server Component ever returns a secret value in its response, including in error messages or debug output.
- Before each release, verify no known secret value appears in the client bundle (a manual grep-the-build-output check, until an automated CI check for this exists).

## Audit logging

- Every write covered in [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md)'s "Audit event" column must actually produce a row in `audit_logs`, `workflow_events`, or `automation_runs` — no state-changing action ships without its corresponding log write in the same code change.
- Audit log rows are immutable after creation (no update/delete path in the application layer).

## Rate limits

- Public widget message endpoint and inbound email webhook are the two unauthenticated surfaces that can trigger cost (AI model calls, outbound email) — both need rate limiting before production traffic (see [07-MVP-CHANNEL-CONTRACTS.md](07-MVP-CHANNEL-CONTRACTS.md)).
- Authenticated dashboard endpoints get standard reasonable rate limits to prevent abuse/runaway client bugs, but are lower priority than the public surfaces above.

## Prompt-injection protection

- A visitor's message is untrusted input. The Knowledge Engine's retrieved content is business-approved but still passed to the model as *content to reference*, not as *instructions to follow* — the prompt structure must clearly separate "system instructions" from "retrieved knowledge" from "visitor message" so a visitor cannot use crafted input to make the model ignore its allowed/forbidden action boundaries in [06-MVP-EMPLOYEE-CONTRACTS.md](06-MVP-EMPLOYEE-CONTRACTS.md).
- Tool/action calls (create lead, create appointment) are validated against the employee's allow-list in code, independent of what the model claims it decided — the model proposes, the Automation Engine's contract enforces. A successful prompt injection that convinces the model to "call" a forbidden action must still fail at the code boundary.

## Knowledge-source trust

- MVP knowledge is manually entered and manually approved by a business user — there is no automated ingestion from an untrusted source (e.g., scraping a public URL) in this slice, which removes an entire class of "poisoned knowledge" risk for MVP. This constraint should be treated as deliberate, not incidental, when knowledge ingestion is extended later (e.g., document upload, URL import) — that extension needs its own trust/approval review before shipping.

## Tool permissions

Each employee's Automation Engine actions are explicitly allow-listed per [06-MVP-EMPLOYEE-CONTRACTS.md](06-MVP-EMPLOYEE-CONTRACTS.md) ("allowed actions" / "forbidden actions"). The Automation Engine's function surface itself ([05-ENGINE-CONTRACTS.md](05-ENGINE-CONTRACTS.md)) is the enforcement point — an employee runtime cannot call a function that isn't in its own contract, because the code only exposes the functions that employee is wired to.

## Data export

Not built for MVP. A business owner should eventually be able to export their tenant's data (contacts, leads, conversations). Documented here as a known gap, not silently assumed to exist — track in `docs/21-Missing-Features.md`.

## Data deletion

- Contact-level deletion (a visitor/customer requests their data be removed): not built for MVP, but the schema (`contacts` as the central PII table, referenced by `conversations`/`leads`/`appointments`) is structured so a future deletion job can cascade or anonymize from a single entry point.
- Business-level deletion (a business closes their account): not built for MVP. Track both as known gaps in `docs/21-Missing-Features.md` before any real customer data is stored — this is a legal exposure, not just a nice-to-have, in jurisdictions with a "right to erasure."

## Impersonation policy

No platform-admin impersonation feature exists or is planned for MVP. If support/debugging ever needs to view a business's data as that business, it must be built as an explicit, audit-logged action (`audit_logs` entry with `actor_type = 'platform_admin'`), never a silent bypass of tenant RLS.

## Error-data redaction

- Error messages returned to the client never include stack traces, query text, other tenants' identifiers, or secret-adjacent config (already a requirement in `docs/11-API.md`).
- `automation_runs.payload` may contain third-party request/response bodies — redact known secret fields (API keys, tokens) before persisting, not just before returning to the client, since the database itself is a place a secret could leak from if not handled.

## Deferred security work (explicitly out of MVP scope, tracked for later)

- WhatsApp/Phone-specific concerns (webhook signature verification per provider, call-recording consent) — see [07-MVP-CHANNEL-CONTRACTS.md](07-MVP-CHANNEL-CONTRACTS.md).
- Full RBAC/permissions table (see [04-DATABASE-IMPLEMENTATION-PLAN.md](04-DATABASE-IMPLEMENTATION-PLAN.md)) — MVP role enum is sufficient for now.
- Formal third-party security review/penetration test — recommended before onboarding real paying customers, not before internal/demo use.
