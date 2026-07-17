# Deployment

> **Purpose:** Capture the intended deployment target, environment separation, and secret-handling rules for releases.
> **Scope:** Hosting/environment/release-process conventions. Does not cover release sign-off criteria ([24-Release-Checklist.md](24-Release-Checklist.md)) or integration-level secrets ([25-Integrations.md](25-Integrations.md)).
> **Status:** Not yet deployed anywhere beyond local development. This document captures the intended target, per the Next.js/Vercel-oriented scaffold already in the repo.

## Target platform

The app is a Next.js application (`create-next-app` scaffold, see [03-Architecture.md](03-Architecture.md)); the natural deployment target is **Vercel**, as reflected in the project's own `README.md`. Confirm and record this as a formal decision in [20-Decisions.md](20-Decisions.md) once infrastructure work actually begins — don't assume it silently.

## Environments

At minimum, plan for:

- **Local development** — `npm run dev`, using test-mode integrations only (see [25-Integrations.md](25-Integrations.md)).
- **Preview/staging** — deployed previews (e.g., Vercel preview deployments per branch/PR) for review before merge, still using test-mode integrations and a non-production database.
- **Production** — the live environment businesses' real customers interact with.

## Environment variables and secrets

- Each environment has its own set of secrets; production secrets are never copied into preview/local `.env` files.
- No secret is ever committed to the repo. Confirm `.gitignore` excludes any local env files (already the case per the existing `.gitignore`).
- Secrets are managed via the deployment platform's environment variable configuration, scoped per environment, per [02-Core-Principles.md](02-Core-Principles.md) rule 6.

## Database migrations

Once a database is chosen ([10-Database.md](10-Database.md)), migrations must be applied through a controlled, reviewable process (a migration tool with up/down scripts) — never hand-applied directly against production.

## Release process

Follow [24-Release-Checklist.md](24-Release-Checklist.md) before promoting any change to production. Commit stable milestones before major changes, per [18-Development-Rules.md](18-Development-Rules.md), so a bad deploy has a clear rollback point.

## Isolation from Daycare OS infrastructure

Per [`CLAUDE.md`](../CLAUDE.md), this application's deployment must use its own infrastructure, credentials, and environment variables entirely separate from the existing Daycare OS — no shared hosting project, database instance, or secret store.
