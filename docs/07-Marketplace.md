# Marketplace

> **Purpose:** Define the future marketplace concept and the guardrails it must satisfy when built.
> **Scope:** Discovery/distribution mechanism for third-party employees and packages (layer 5 in [03-Architecture.md](03-Architecture.md)). Does not cover Industry Operating Systems specifically ([08-Operating-Systems.md](08-Operating-Systems.md)), which are a package type distributed through this layer.
> **Status:** Future vision, not part of the v1 build. See [16-Roadmap.md](16-Roadmap.md) for what's actually being built now — the Marketplace is sequenced before Industry Operating Systems but after the full v1 journey. Nothing in this file should be implemented ahead of that sequence.

## Concept

Once the core platform and its first-party employee catalogue ([05-AI-Employees.md](05-AI-Employees.md)) are proven, a marketplace extends the AI Workforce model to:

- **Specialized third-party AI Employees** built on the platform's employee framework for niches the first-party catalogue doesn't cover.
- **Industry packages** (see [08-Operating-Systems.md](08-Operating-Systems.md)) — pre-configured bundles of employees, knowledge templates, and channel defaults for a specific business type.
- **Integrations** — connectors to external tools (CRMs, booking systems, payment providers) a business can attach to its workforce.

## Taxonomy: browsing categories, not architecture layers

The Marketplace organizes employees for browsing and filtering by business-function category:

- **Sales**
- **Marketing**
- **Customer Experience**
- **Operations**
- **Knowledge**
- Future: **HR**, **Finance**, **Compliance**

These categories are the same ones used in the core catalogue ([05-AI-Employees.md](05-AI-Employees.md)) — they are a browsing/filtering collection, not an architecture layer. Every employee remains independently installable regardless of which category (or categories) it's listed under; a category is metadata on an employee template, not a structural boundary like the six layers in [03-Architecture.md](03-Architecture.md).

## Why this must wait

A marketplace assumes a stable **employee template contract** (how a template declares its required config, channels, and outputs) and a stable **instance model** (how a business's configuration and history are preserved independent of the template). Building a marketplace before that contract is proven with real first-party employees would lock in the wrong abstraction. See [02-Core-Principles.md](02-Core-Principles.md) rule 5.

## Guardrails for when it's built

- Third-party employees must be sandboxed the same way channels are: they can request actions, but only through the same secure backend/n8n boundary as first-party employees — never with direct secret access. See [02-Core-Principles.md](02-Core-Principles.md) rule 6.
- Industry packages remain **configuration**, not code forks — no industry gets its own deployment or database. See [02-Core-Principles.md](02-Core-Principles.md) rule 2.
- Every marketplace action must be logged and escalatable, identically to first-party employee actions. See [02-Core-Principles.md](02-Core-Principles.md) rule 7.

## Open questions (track in 20-Decisions.md / 23-Ideas.md as they firm up)

- Revenue model for third-party listings (see [29-Pricing.md](29-Pricing.md) for early thinking).
- Review/vetting process before a third-party employee is listed.
- Versioning story when a marketplace template updates after businesses have already hired instances of it.
