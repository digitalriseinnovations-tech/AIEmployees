# AI Employees

> **Purpose:** Define the canonical catalogue of AI Employees, grouped by business function, and the rule that makes an employee an employee.
> **Scope:** Employee templates and their responsibilities. Does not cover channels ([04-Channels.md](04-Channels.md)), workforce management ([06-AI-Workforce.md](06-AI-Workforce.md)), or the underlying platform services employees run on ([03-Architecture.md](03-Architecture.md) — AI Core Platform).
> **Status:** Catalogue frozen as Blueprint v1.1 — see [20-Decisions.md](20-Decisions.md). No employee is implemented in code yet.

## Definition

An AI Employee is defined by **the job it does** (its responsibility), never by where it works, and it is the smallest unit a business can install, configure, or remove. Businesses "hire" (activate) employees from a shared catalogue and configure each one with the business's own knowledge and channel bindings. See [06-AI-Workforce.md](06-AI-Workforce.md) for how activation works and [04-Channels.md](04-Channels.md) for the channel relationship.

**Rule:** Website, Email, WhatsApp, Phone, and every other channel are channels. None of them is ever an employee name, an employee responsibility, or a standalone catalogue entry. If a channel needs special handling (e.g., WhatsApp template messages, IVR prompts), that logic lives in the channel adapter, not in a channel-named employee. See [02-Core-Principles.md](02-Core-Principles.md) rule 3.

## The catalogue

Seven employees, each independently installable, grouped into business-function categories. These categories are the same taxonomy the Marketplace uses for browsing and filtering (see [07-Marketplace.md](07-Marketplace.md)) — they are not architecture layers, and every employee remains independently installable regardless of category.

### Sales

| Employee | Responsibility |
|---|---|
| **Lead Generation AI** | Recognizes buying intent inside a conversation and captures it as a lead — the responsibility that turns a conversation into a pipeline entry. |
| **Lead Recovery AI** | Follows up on leads that have gone cold or stalled before converting. |

### Operations

| Employee | Responsibility |
|---|---|
| **Appointment AI** | Identifies booking intent, collects the details needed to schedule, and creates an appointment request. |

### Customer Experience

| Employee | Responsibility |
|---|---|
| **Customer Support AI** | Answers incoming customer questions using approved business knowledge, across whichever channels are bound to it; stores the interaction as a conversation. |
| **Review Management AI** | Requests, monitors, and helps respond to customer reviews. |

### Marketing

| Employee | Responsibility |
|---|---|
| **Marketing Campaign AI** | Plans and runs outbound marketing campaigns to the business's contacts. |

### Knowledge

| Employee | Responsibility |
|---|---|
| **Knowledge Governance AI** | Identifies missing knowledge, detects stale or conflicting information, suggests FAQ and content updates, monitors source freshness, submits suggested changes for human approval, and reports knowledge coverage and usage. |

Each employee can be bound to any channel that supports its responsibility (see [04-Channels.md](04-Channels.md)) — e.g., Customer Support AI can work on Website, Email, and WhatsApp simultaneously; the employee doesn't change, only its channel bindings do.

## Knowledge Governance AI vs. the Knowledge Engine

These are not the same thing, and the distinction matters:

- The **Knowledge Engine** (an AI Core Platform engine, [03-Architecture.md](03-Architecture.md)) performs retrieval — it answers "what does the approved knowledge say about X?" for every employee that needs to look something up. It has no opinion about whether the knowledge is any good.
- **Knowledge Governance AI** (an employee, this file) manages and improves the approved business knowledge itself — it decides "is our knowledge complete, current, and consistent?" and surfaces suggested changes for a human to approve. It is a customer-facing hire with its own responsibility, not a wrapper around the engine.

Every other employee *uses* the Knowledge Engine for lookups. Only Knowledge Governance AI is *responsible for* the quality of what's in it.

## Reusable capabilities are implementation detail, not a public layer

Internally, an employee may be built from reusable capabilities, tools, or workflow steps (e.g., Appointment AI's internal steps might include "check availability" and "collect contact details"). These are implementation detail scoped inside each employee's technical model — they are never exposed as a separate "AI Skills" architecture layer, never independently installable, and never a standalone Marketplace listing. See [03-Architecture.md](03-Architecture.md) ("What is deliberately not a layer") and [20-Decisions.md](20-Decisions.md).

## Build order

Only **Customer Support AI**, **Lead Generation AI**, and **Appointment AI** are required for the v1 journey (see [01-Vision.md](01-Vision.md) and [16-Roadmap.md](16-Roadmap.md)), operating across the v1 channel set (Website, Email, WhatsApp, Phone). **Review Management AI**, **Lead Recovery AI**, **Marketing Campaign AI**, and **Knowledge Governance AI** are explicitly deferred until that journey works end to end, per [`CLAUDE.md`](../CLAUDE.md).

## Anatomy of an employee (template)

- **Responsibility statement** — the one job this employee does.
- **Business-function category** — which Marketplace category it's browsed under (Sales, Operations, Customer Experience, Marketing, Knowledge, and future categories — see [07-Marketplace.md](07-Marketplace.md)).
- **Required inputs** — what a business must configure before activation (e.g., knowledge sources, escalation contact).
- **Supported channels** — which channel adapters this employee can be bound to.
- **Internal capabilities** — the reusable tools/workflow steps it uses internally (implementation detail, not customer-facing).
- **Outputs** — what records it creates (conversation, lead, appointment, review request, campaign send, knowledge suggestion) and what it logs.
- **Escalation rule** — when it hands off to a human.

## Anatomy of an instance (per business)

- Which template it was created from, and its version.
- The business's specific configuration (knowledge sources, tone, escalation contact, active channels).
- Activation status (active/paused).
- Its own log of actions taken, scoped to `business_id`.
