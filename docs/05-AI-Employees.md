# AI Employees

> **Purpose:** Define the canonical catalogue of AI Employees and the rule that makes an employee an employee.
> **Scope:** Employee templates and their responsibilities. Does not cover channels ([04-Channels.md](04-Channels.md)), workforce management ([06-AI-Workforce.md](06-AI-Workforce.md)), or the underlying platform services employees run on ([03-Architecture.md](03-Architecture.md) — Infrastructure Engines).
> **Status:** Catalogue ratified — see [20-Decisions.md](20-Decisions.md). No employee is implemented in code yet.

## Definition

An AI Employee is defined by **the job it does** (its responsibility), never by where it works. Businesses "hire" (activate) employees from a shared catalogue and configure each one with the business's own knowledge and channel bindings. See [06-AI-Workforce.md](06-AI-Workforce.md) for how activation works and [04-Channels.md](04-Channels.md) for the channel relationship.

**Rule:** Website, WhatsApp, Phone, Email, Mobile application, and Social media are channels. None of them is ever an employee name, an employee responsibility, or a standalone catalogue entry. If a channel needs special handling (e.g., WhatsApp template messages, IVR prompts), that logic lives in the channel adapter, not in a channel-named employee. See [02-Core-Principles.md](02-Core-Principles.md) rule 3.

## The catalogue

| # | Employee | Responsibility |
|---|---|---|
| 1 | **Customer Support AI** | Answers incoming customer questions using approved business knowledge, across whichever channels are bound to it; stores the interaction as a conversation. |
| 2 | **Lead Generation AI** | Recognizes buying intent inside a conversation and captures it as a lead — the responsibility that turns a conversation into a pipeline entry. |
| 3 | **Appointment AI** | Identifies booking intent, collects the details needed to schedule, and creates an appointment request. |
| 4 | **Review AI** | Requests, monitors, and helps respond to customer reviews. |
| 5 | **Lead Recovery AI** | Follows up on leads that have gone cold or stalled before converting. |
| 6 | **Marketing Campaign AI** | Plans and runs outbound marketing campaigns to the business's contacts. |

Each employee can be bound to any channel that supports its responsibility (see [04-Channels.md](04-Channels.md)) — e.g., Customer Support AI can work on Website, WhatsApp, Email, and Social simultaneously; the employee doesn't change, only its channel bindings do.

## Build order

Only **Customer Support AI**, **Lead Generation AI**, and **Appointment AI** are required for the v1 journey (see [01-Vision.md](01-Vision.md) and [16-Roadmap.md](16-Roadmap.md)). **Review AI**, **Lead Recovery AI**, and **Marketing Campaign AI** are explicitly deferred until that journey works end to end, per [`CLAUDE.md`](../CLAUDE.md).

## Anatomy of an employee (template)

- **Responsibility statement** — the one job this employee does.
- **Required inputs** — what a business must configure before activation (e.g., knowledge sources, escalation contact).
- **Supported channels** — which channel adapters this employee can be bound to.
- **Outputs** — what records it creates (conversation, lead, appointment, review request, campaign send) and what it logs.
- **Escalation rule** — when it hands off to a human.

## Anatomy of an instance (per business)

- Which template it was created from, and its version.
- The business's specific configuration (knowledge sources, tone, escalation contact, active channels).
- Activation status (active/paused).
- Its own log of actions taken, scoped to `business_id`.
