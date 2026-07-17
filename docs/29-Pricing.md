# Pricing

> **Purpose:** Capture early thinking on pricing axes so billing work starts from an informed baseline rather than a blank page.
> **Scope:** Pricing model options only — not billing implementation, which is out of scope until after the v1 journey ([16-Roadmap.md](16-Roadmap.md)).
> **Status:** No pricing model is finalized. Billing is explicitly deferred until after the v1 journey works, per [`CLAUDE.md`](../CLAUDE.md) and [16-Roadmap.md](16-Roadmap.md). This document captures early thinking only — nothing here should be implemented ahead of that sequence.

## Natural pricing axes, given the product model

Because the product is structured around **employees** and **channels** ([05-AI-Employees.md](05-AI-Employees.md), [04-Channels.md](04-Channels.md)), pricing options worth evaluating when the time comes include:

- **Per active employee** — a business pays per AI Employee instance it has hired/activated, echoing the "workforce" metaphor (like paying per staff member).
- **Per channel** — additional cost for higher-touch channels (e.g., Phone, WhatsApp) that carry real per-use provider costs (telephony minutes, WhatsApp conversation fees).
- **Usage-based add-ons** — for channels with underlying per-message/per-minute provider costs, a base plan plus metered usage may be more sustainable than flat pricing.
- **Tiered bundles** — a starter tier (e.g., Customer Support AI + Lead Generation AI + Appointment AI on Website/Email) vs. a growth tier unlocking the full catalogue and marketplace ([07-Marketplace.md](07-Marketplace.md)).

## Constraints from the architecture

- Any plan/tier logic must remain **platform-level configuration**, never industry-specific pricing forks baked into code — see [02-Core-Principles.md](02-Core-Principles.md) rule 2.
- Usage-based components depend on the integration cost structure in [25-Integrations.md](25-Integrations.md) (e.g., WhatsApp conversation-based billing, telephony per-minute costs) — pricing can't be finalized independently of vendor selection.

## Sequencing

Per the roadmap, no billing system is built until after the v1 journey is proven. When pricing work starts, record the chosen model and rationale in [20-Decisions.md](20-Decisions.md), and reflect concrete plan/tier structures in [10-Database.md](10-Database.md) (e.g., a `plans`/`subscriptions` entity) rather than here.
