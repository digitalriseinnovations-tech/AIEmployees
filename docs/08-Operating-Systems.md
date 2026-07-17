# Operating Systems (Industry Packages)

> **Purpose:** Define what an industry "Operating System" package is and the hard boundary that keeps it from becoming a separate app.
> **Scope:** Industry packaging/configuration (layer 6 in [03-Architecture.md](03-Architecture.md)). Depends on the Marketplace mechanism (layer 5, [07-Marketplace.md](07-Marketplace.md)) existing first — see [16-Roadmap.md](16-Roadmap.md).
> **Status:** Future — explicitly deferred until after the v1 journey and the Marketplace are built. Not part of current sprints ([17-Sprints.md](17-Sprints.md)).

## What "Operating System" means here

An industry "Operating System" (e.g., a Daycare OS, a Salon OS, a Clinic OS) is a **named, packaged configuration** of the shared platform for a specific industry — not a separate application. It bundles:

- A recommended starter AI Workforce (which employees to activate first, see [06-AI-Workforce.md](06-AI-Workforce.md)).
- Industry-appropriate knowledge base templates and prompts.
- Default channel recommendations (e.g., a clinic might prioritize Phone earlier than a retail business would).
- Terminology and dashboard labels appropriate to the industry, where the shared platform allows configuration of labels.

## Hard boundary with the existing Daycare OS

Per [`CLAUDE.md`](../CLAUDE.md), this project must never access, import, refactor, or depend on the existing (separate) Daycare OS product, and must never reuse its database credentials, authentication, or environment variables. If a daycare industry package is built here, it is built **from scratch** on this platform's shared architecture — it may take inspiration from what the older product does for daycare businesses, but shares no code, data, or infrastructure with it.

## What must never happen

- No industry gets its own dashboard, its own app, or its own database/tables. One shared platform, one schema, one deployment. See [02-Core-Principles.md](02-Core-Principles.md) rule 2.
- No daycare-specific (or any industry-specific) logic hard-coded into core platform modules ([09-Platform-Modules.md](09-Platform-Modules.md)). Industry differences must be expressible as data/configuration a non-engineer could adjust, not as `if (industry === ...)` branches in shared code.

## How a package attaches to a business

A business selects an industry package (optionally) at onboarding. That selection:

1. Pre-fills recommended employee activations (business can still decline/change any of them).
2. Pre-fills knowledge base structure/prompts as a starting point (business edits and approves before anything goes live — see [`CLAUDE.md`](../CLAUDE.md) journey: "approved business knowledge").
3. Does **not** change the underlying database schema, API routes, or platform code path used.

## Build order

Industry packages are explicitly **optional and later-stage** — the v1 journey ([01-Vision.md](01-Vision.md)) must work for a generic business with no industry package selected at all. Do not build an industry package before the core platform and first-party employee catalogue are stable.
