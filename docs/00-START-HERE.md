# Start Here

> **Purpose:** Orient any new contributor (human or AI) to this documentation set, the current phase, and what must be read before writing code.
> **Scope:** Navigation and current-state summary only — it does not restate rules that live elsewhere; it points to them.
> **Status:** Active — this is the entry point for every session. Current architecture: **Blueprint v1.1** (see [20-Decisions.md](20-Decisions.md)). Keep "Current phase" and "Current priority" below accurate; update them whenever a sprint in [17-Sprints.md](17-Sprints.md) changes status.

Welcome to the **Digital Rise AI Employees** documentation set. This `docs/` folder is the single source of truth for product vision, architecture, and process. Read this file first.

## What this project is

Digital Rise is an **AI Workforce Platform**. Businesses activate reusable AI Employees — each defined by a job responsibility, never by the channel it works through — to run customer-facing operations (enquiries, lead capture, appointments, reviews, marketing) across whatever channels their customers use.

## Binding rules (read before touching code)

The root-level [`CLAUDE.md`](../CLAUDE.md) and [`AGENTS.md`](../AGENTS.md) files contain rules that **override everything else**, including anything written in this `docs/` folder. If anything in `docs/` ever conflicts with `CLAUDE.md` or `AGENTS.md`, the root files win — but treat the conflict as a documentation bug to fix, not something to silently work around.

## Documents Claude (or any AI agent) must read before coding

Per `CLAUDE.md`'s "Required reading before coding" section, every session must read these five documents, in this order, before writing or modifying any application code:

1. [00-START-HERE.md](00-START-HERE.md) — this file
2. [03-Architecture.md](03-Architecture.md) — the six-layer model and technical/security boundaries
3. [16-Roadmap.md](16-Roadmap.md) — the v1 milestone and build sequence
4. [17-Sprints.md](17-Sprints.md) — which sprint is active and its exit criteria
5. [20-Decisions.md](20-Decisions.md) — ratified decisions that override earlier assumptions

## Current phase

**Pre-build.** The repository contains only the default `create-next-app` scaffold and this documentation set. No database, auth, dashboard, employee, or channel adapter exists in code yet. See [16-Roadmap.md](16-Roadmap.md) for the full phased sequence.

## Current priority

**Sprint 1 — Architecture & Database Design** (see [17-Sprints.md](17-Sprints.md)): choose and provision a database, and ratify the multi-tenant schema defined in [10-Database.md](10-Database.md). No sprint has started yet — Sprint 1 is next up. Do not begin work on later sprints, additional channels, additional employees, the Marketplace, or billing ahead of this.

## How the docs are organized

| Range | Theme |
|---|---|
| 01–03 | Vision, principles, architecture |
| 04–09 | Product model: channels, employees, workforce, marketplace, industry operating systems, platform modules |
| 10–14 | Technical design: database, API, UI/UX, design system, animation |
| 15–19 | Brand, roadmap, sprints, dev rules, AI-agent rules |
| 20–24 | Living trackers: decisions, missing features, bugs, ideas, release checklist |
| 25–30 | Go-to-market: integrations, deployment, SEO, marketing, pricing, future vision |

## Reading order for a new contributor

1. [01-Vision.md](01-Vision.md) — why this exists
2. [02-Core-Principles.md](02-Core-Principles.md) — what can never be violated
3. [03-Architecture.md](03-Architecture.md) — the six-layer model: AI Core Platform → Channels → AI Employees → AI Workforce → Marketplace → Industry Operating Systems
4. [04-Channels.md](04-Channels.md) and [05-AI-Employees.md](05-AI-Employees.md) — the channel/employee distinction and the current seven-employee catalogue
5. [16-Roadmap.md](16-Roadmap.md) and [17-Sprints.md](17-Sprints.md) — what's being built now
6. [20-Decisions.md](20-Decisions.md) — the accumulated decisions that refine everything above

## Every file follows the same header pattern

Every document in `docs/` opens with a **Purpose**, **Scope**, and **Status** line directly under its title, so you can tell in three lines whether a file is relevant and how current it is, before reading further.

## Keeping these docs alive

These files are living documents. Update them as decisions are made — especially [20-Decisions.md](20-Decisions.md), [21-Missing-Features.md](21-Missing-Features.md), [22-Bugs.md](22-Bugs.md), and [23-Ideas.md](23-Ideas.md), which are meant to be edited continuously throughout development. Update "Current phase" and "Current priority" above whenever [17-Sprints.md](17-Sprints.md) changes.
