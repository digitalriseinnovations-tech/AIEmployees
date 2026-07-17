# Development Rules

> **Purpose:** Turn [02-Core-Principles.md](02-Core-Principles.md) into day-to-day habits for anyone committing code.
> **Scope:** Process and coding practice. The authoritative rule source is always [`CLAUDE.md`](../CLAUDE.md)/[`AGENTS.md`](../AGENTS.md) — this file restates them as actionable checklists.
> **Status:** Active — applies to all development from the first commit onward.

These are process and coding rules for anyone (human or AI) contributing to this repo. They implement the principles in [02-Core-Principles.md](02-Core-Principles.md) as day-to-day practice. The authoritative source is always [`CLAUDE.md`](../CLAUDE.md) and [`AGENTS.md`](../AGENTS.md) — this file restates them as actionable habits.

## Before starting any non-trivial change

1. Inspect the existing project state first — don't assume, read the actual code/schema/config.
2. Present a short architecture/implementation plan and get alignment before writing code.
3. Confirm the current git state is clean / committed so there's a safe rollback point.

## While building

- Never touch, import, or reference anything belonging to the existing Daycare OS — no shared credentials, env vars, database, or code.
- Never add industry-conditional logic (`if (industry === 'daycare')` or equivalent) to shared/core code. Industry differences are data and configuration — see [08-Operating-Systems.md](08-Operating-Systems.md).
- Never create a separate app, dashboard, subdomain-per-tenant-type, or database per industry.
- Every new tenant-owned table/model must carry `business_id` from the moment it's created — retrofitting this later is expensive and risky.
- Every route or server action that reads/writes tenant data must verify the caller's membership in that business — never trust a client-supplied `business_id` alone.
- Secrets (API keys, service-role keys, integration credentials) are read only in backend routes or n8n — never shipped to, logged by, or embedded in frontend code.
- Any action with a real-world side effect (send email, book something, message a customer) writes an audit log entry (see [10-Database.md](10-Database.md), `automation_logs`).
- Build in the sequence defined in [16-Roadmap.md](16-Roadmap.md) — don't build later-stage employees or billing ahead of the v1 journey.

## Committing

- Commit stable milestones before starting a major change, so there is always a known-good point to return to.
- Keep the working tree functional at each commit — don't commit a broken intermediate state as a milestone.
- Follow the existing commit style in `git log` (present-tense summary, no fluff).

## Testing expectations

- The v1 journey ([16-Roadmap.md](16-Roadmap.md)) must be manually verified end to end before it's considered done, not just unit-tested in isolation.
- Integrations must be tested in test mode before any production credential is ever configured — see [25-Integrations.md](25-Integrations.md).

## When AI coding agents are involved

See [19-Claude-Rules.md](19-Claude-Rules.md) for rules specific to how AI agents (Claude Code and similar) should operate in this repository.
