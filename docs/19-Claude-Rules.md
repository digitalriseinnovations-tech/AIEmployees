# Claude / AI Agent Rules

> **Purpose:** Explain, for a human reader, how AI coding agents are expected to behave in this repository.
> **Scope:** Human-readable rationale only. The binding, machine-read instructions live in [`CLAUDE.md`](../CLAUDE.md)/[`AGENTS.md`](../AGENTS.md) and always win in a conflict.
> **Status:** Active — kept in sync with `CLAUDE.md` whenever its rules change.

This file explains, for a human reader, how AI coding agents (Claude Code and similar) are expected to behave in this repository. The actual binding instructions live in [`CLAUDE.md`](../CLAUDE.md) and [`AGENTS.md`](../AGENTS.md) at the repo root — those files are loaded automatically by the agent and **override anything here** if there's ever a conflict.

## Why this file exists separately from CLAUDE.md

`CLAUDE.md` is the machine-read instruction set. This file is the human-read explanation of the same rules, kept in `docs/` so the reasoning is discoverable alongside the rest of the product documentation rather than only inside a dotfile-style config.

## What an AI agent must never do here

- Access, read, modify, or reason about the existing Daycare OS codebase, credentials, or environment — even to "check how it did something." Rebuild from scratch instead.
- Read or change files outside this repository.
- Create per-industry apps, dashboards, or hard-code industry-specific logic into shared/core modules.
- Put API keys, service-role keys, or integration secrets anywhere reachable by frontend code.
- Take destructive, hard-to-reverse actions (force-push, hard reset, deleting branches, discarding uncommitted work) without explicit confirmation.

## What an AI agent must always do here

- Inspect current project state before proposing changes.
- Present an architecture/implementation plan before building anything non-trivial, and wait for alignment.
- Preserve working functionality at every stage; commit stable milestones before major changes.
- Build strictly in the sequence defined in [16-Roadmap.md](16-Roadmap.md) — not skip ahead to later-stage employees, channels, or billing.
- Keep `business_id` scoping, RBAC, logging, and secret-handling rules ([02-Core-Principles.md](02-Core-Principles.md)) intact in every change, including quick fixes.

## Relationship between docs/ and CLAUDE.md

`docs/` is the extended rationale and detail; `CLAUDE.md`/`AGENTS.md` are the enforced contract. If a docs file is ever out of date relative to `CLAUDE.md`, treat `CLAUDE.md` as correct and fix the docs file — not the other way around.

## Updating this file

If the rules in `CLAUDE.md`/`AGENTS.md` change, update this file in the same change so the human-readable explanation doesn't drift from what's actually enforced.
