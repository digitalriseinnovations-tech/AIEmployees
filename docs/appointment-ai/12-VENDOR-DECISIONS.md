# Vendor and Platform Review

> **Purpose:** Evaluate every vendor this task named against the already-ratified stack (`docs/20-Decisions.md`, 2026-07-20) and state plainly what's needed now, later, or not at all.
> **Scope:** The nine vendors this task explicitly named, plus one new addition surfaced by this blueprint's own design (a Postgres extension, not a vendor). Any vendor not evaluated here was not proposed in this task's scope.
> **Status:** Blueprint v1. Adopting anything marked "later" still requires its own future entry in `docs/20-Decisions.md`, per that log's existing convention — nothing here pre-approves a future purchase.

## Standing default

Per `docs/20-Decisions.md`, the ratified stack is Supabase (Postgres/Auth/RLS/Storage), Vercel, and Resend. This blueprint's default posture toward every new vendor is **reject unless this blueprint proves necessity** — matching the task's own instruction. Nothing below is added to the approved stack casually.

## Evaluated

| Vendor | Verdict | Reasoning |
|---|---|---|
| **Cal.com** | **Not recommended, at any point.** | Cal.com is itself a scheduling product. Adopting it would mean outsourcing the exact domain model this blueprint exists to own as reusable core IP ([02-CORE-ARCHITECTURE.md](02-CORE-ARCHITECTURE.md), [03-DATA-MODEL.md](03-DATA-MODEL.md)) — it competes with this blueprint's purpose rather than supporting it. Rejecting it isn't a sequencing decision ("not yet"); it's a category mismatch. |
| **Nylas** | **Not needed now. Plausible later**, gated behind its own decision. | Relevant only for external calendar sync, which `docs/20-Decisions.md` (2026-07-20) already deferred until the internal appointment workflow is stable in production. Nothing in this blueprint changes that — internal modeling ([05-AVAILABILITY-ENGINE.md](05-AVAILABILITY-ENGINE.md)) remains the source of truth through at least Sprint D. |
| **Google Calendar API** | **Not needed now. Plausible later**, same gate as Nylas. | Same reasoning — external sync is a deferred feature, not an MVP dependency. If/when built, the internal model stays authoritative and the external calendar becomes a mirror, not a dependency Appointment AI Core relies on to function. |
| **Microsoft Graph** | **Not needed now. Plausible later**, same gate as Nylas. | Same reasoning as Google Calendar API (Outlook-equivalent). |
| **Inngest** | **Not needed now.** | MVP's booking flow is synchronous — hold and confirm happen within one request/transaction protected by the exclusion constraint, and hold expiry is handled lazily ([05-AVAILABILITY-ENGINE.md](05-AVAILABILITY-ENGINE.md)), not via a scheduled job. A durable job runner becomes relevant once reminders (explicitly deferred, [10-MVP-BACKLOG.md](10-MVP-BACKLOG.md)) are built — revisit at that point, not now. |
| **Trigger.dev** | **Not needed now.** | Same reasoning as Inngest — this blueprint has no job that requires a durable background runner. |
| **Twilio** | **Not needed now.** | No SMS or Phone channel in this blueprint's scope ([01-PRODUCT-CONTRACT.md](01-PRODUCT-CONTRACT.md) §8 — Website only). Phone remains architecturally v1-scope per `docs/04-Channels.md` but its own open design question (realtime voice vs. IVR-plus-callback, per `docs/implementation/07-MVP-CHANNEL-CONTRACTS.md`) is unresolved and out of this blueprint entirely. |
| **Stripe** | **Not needed now.** | No payments or deposits in MVP scope ([10-MVP-BACKLOG.md](10-MVP-BACKLOG.md) deferrals) — nothing in this blueprint takes or holds money. |
| **OpenRouter / any new AI model provider** | **Not recommended.** | Appointment AI's model usage (intent recognition, slot-offering language generation per [09-AI-SAFETY-BOUNDARIES.md](09-AI-SAFETY-BOUNDARIES.md)) is not a new capability class — it's the same kind of conversational task Lead Generation AI already does on the existing working-assumption provider (`docs/implementation/01-CURRENT-CODEBASE-AUDIT.md`). No multi-provider need was identified during this design pass. |

## New addition this blueprint surfaces

**`btree_gist` Postgres extension** — not a vendor, a standard Postgres contrib extension already available on Supabase, required for the exclusion constraint in [05-AVAILABILITY-ENGINE.md](05-AVAILABILITY-ENGINE.md). Flagged explicitly here because it is a real, if low-risk, addition to what's enabled on the database, and per this project's discipline (`docs/implementation/09-IMPLEMENTATION-BACKLOG.md` T-007's precedent for `pgvector`) any new Postgres extension is called out rather than silently assumed enabled.

## Needed now (only)

Supabase Postgres + `btree_gist`, Supabase Auth/RLS (reused, unchanged), Resend (reused, `notification_jobs` sends through it), Vercel (reused). Nothing else.

## Needed later (not now — each gated behind its own future `docs/20-Decisions.md` entry when actually proposed)

Nylas or a direct Google Calendar/Microsoft Graph integration (external calendar sync), a durable job runner (reminders), Twilio (Phone/SMS channels, and only once Phone's own open architecture question is resolved), Stripe (deposits/payments).

## Not recommended at all

Cal.com (category mismatch with this blueprint's core IP), OpenRouter (no identified need for a second model provider).
