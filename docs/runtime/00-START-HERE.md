# AI Employee Runtime — Blueprint v1

> **Purpose:** Entry point for the shared runtime and execution model every AI Employee inherits — task T-004.5, the last design sprint before implementation begins.
> **Scope:** This entire `docs/runtime/` folder. Not itself design content — see the linked files.
> **Status:** Blueprint v1, documentation only. No application code, migration, package, route, table, or commit exists for anything described here.

## What this is, and what it is not

This is **the runtime and execution model shared by every AI Employee** — not another employee, not a new architecture layer, not a reopening of the frozen six-layer model or seven-employee catalogue (`docs/20-Decisions.md`, 2026-07-18). It lives as implementation detail inside Blueprint layer 3 (AI Employees), the same place `docs/03-Architecture.md` already reserves for "reusable internal capabilities... never a public architecture layer." Appointment AI ([docs/appointment-ai/](../appointment-ai/)) is the first, and so far only, implementation built on it.

## A correction carried through every file in this folder

This task's own brief used "Phone AI," "Email AI," "WhatsApp AI," and "Sales AI" as example employees, and "Knowledge AI" as shorthand. None of these are real employees — Website/Email/WhatsApp/Phone are channels (`docs/04-Channels.md`), Sales is a Marketplace category (`docs/07-Marketplace.md`), and the real name is Knowledge Governance AI (`docs/05-AI-Employees.md`). This was flagged, not silently corrected — the catalogue itself already resolved this exact question on 2026-07-18 ("Removed WhatsApp AI and Phone AI as employees... folded Email Enquiry AI into Customer Support AI"), and every document in this folder uses the real names, walking through **Customer Support AI operating over the Phone channel** in place of "Phone AI" — see [01-AI-EMPLOYEE-RUNTIME.md](01-AI-EMPLOYEE-RUNTIME.md) §2.

## Reading order

1. [01-AI-EMPLOYEE-RUNTIME.md](01-AI-EMPLOYEE-RUNTIME.md) — the lifecycle, the execution pipeline, which shared components are worth building now, the channel/skill/configuration models, and observability.
2. [02-AI-EMPLOYEE-CONTRACT.md](02-AI-EMPLOYEE-CONTRACT.md) — the 13-field shape every employee exposes, worked through with Appointment AI as the example.
3. [03-RUNTIME-BOUNDARIES.md](03-RUNTIME-BOUNDARIES.md) — the most important document in this sprint: exactly what belongs in the Runtime vs. the Employee vs. the Industry Package vs. Business Configuration vs. the Channel Adapter.

## Key decisions, for quick reference

- **No new AI Core Platform engine.** "Intent," "Decision," and "Action" in the shared pipeline map onto the Conversation/Workflow/Automation Engines already frozen in `docs/03-Architecture.md` — none of the example component names (Decision Engine, Action Executor, Intent Engine) is built as a new engine.
- **Exactly two new shared components recommended now:** Prompt Manager and Human Escalation Manager — everything else in the task's example component list is either already built or correctly deferred, per [01-AI-EMPLOYEE-RUNTIME.md](01-AI-EMPLOYEE-RUNTIME.md) §3.
- **The employee lifecycle (Installed → Archived) is a different state machine from any employee's own domain state machine** — e.g., distinct from Appointment AI's 10-state booking machine. Conflating the two is the single most likely modeling mistake this runtime is designed to prevent.
- **Business Rules Engine, Notification Adapter, and Knowledge Adapter are explicitly rejected for now** — not oversights, evaluated and deferred with reasoning in [01-AI-EMPLOYEE-RUNTIME.md](01-AI-EMPLOYEE-RUNTIME.md) §3.
