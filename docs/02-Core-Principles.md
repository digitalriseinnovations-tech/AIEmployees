# Core Principles

> **Purpose:** State the non-negotiable rules that every feature, migration, and integration must satisfy.
> **Scope:** Platform-wide constraints derived from [`CLAUDE.md`](../CLAUDE.md). Does not cover implementation detail — see [03-Architecture.md](03-Architecture.md) for how these are realized technically.
> **Status:** Binding — treat any violation as a bug, not a style preference.

These principles are derived from the binding rules in [`CLAUDE.md`](../CLAUDE.md) and apply to every feature, migration, and integration built in this repo. When in doubt, these principles take precedence over convenience or speed.

## 1. Isolation from Daycare OS

This is a new, independent application. Never read, import, refactor, or share credentials, environment variables, or authentication with the existing Daycare OS. If something Daycare OS does looks reusable, **rebuild it here** rather than reference it there.

## 2. One platform, every industry

There is exactly one codebase and one dashboard. Industry differences (daycare, salon, clinic, gym, etc.) are expressed as **optional packages and configuration**, never as separate apps, separate tables-per-industry, or hard-coded conditionals like `if (industry === 'daycare')` in core platform logic.

## 3. An AI Employee is a responsibility, not a channel — and not a skill

Employees (Customer Support AI, Appointment AI, etc.) are defined by the job they do. Channels (Website, Email, WhatsApp, Phone, and future adapters) are where that job gets performed. One employee can work across many channels; a channel is never owned by a single employee. See [04-Channels.md](04-Channels.md) and [05-AI-Employees.md](05-AI-Employees.md).

An employee is also the *smallest* independently installable unit — reusable internal capabilities, tools, or workflow steps an employee uses to do its job are implementation detail, documented (if at all) inside that employee's own technical model. They must never be exposed as a separate public architecture layer, never independently installable, and never a standalone Marketplace listing. See [03-Architecture.md](03-Architecture.md) and [20-Decisions.md](20-Decisions.md).

## 4. Strict multi-tenancy

Every tenant-owned record carries a `business_id`. No query, background job, or API route may return or mutate data across businesses. Tenant isolation is enforced at the data layer, not just in application logic. See [10-Database.md](10-Database.md).

## 5. Templates vs. instances

Employees exist as **reusable templates** (the catalogue) and **business-specific instances** (a business's configured, activated copy). Changing a template must never silently change how an already-configured instance behaves for a business without an explicit upgrade path.

## 6. Secrets never reach the browser

API keys, service-role keys, and integration secrets are read only in secure backend routes or the n8n layer. Frontend code never receives, stores, or logs a secret. See [11-API.md](11-API.md) and [25-Integrations.md](25-Integrations.md).

## 7. Every automated action is logged, every action can be escalated

If an AI Employee sends a message, books something, or takes any external action, that action is recorded with enough detail to audit later. Every employee must support handing off to a human when it's uncertain or asked to.

## 8. Test and production modes for integrations

Any integration that can send a real email, message, or call must be safely testable without affecting real customers, and switching to production must be an explicit, visible step.

## 9. Preserve working functionality

Every development stage must leave the app in a working state. Commit stable milestones before starting major changes so there's always a safe point to return to.

## 10. Plan before building

For any major change, present an architecture/implementation plan and get alignment before writing code. See [17-Sprints.md](17-Sprints.md) for how work is currently staged.
