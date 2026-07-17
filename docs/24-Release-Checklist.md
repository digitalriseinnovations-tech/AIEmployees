# Release Checklist

> **Purpose:** Provide a concrete, checkable gate before the v1 journey (and every release after it) ships to production.
> **Scope:** Pre-release verification. Deployment mechanics live in [26-Deployment.md](26-Deployment.md).
> **Status:** Active checklist for the current v1 milestone — see [16-Roadmap.md](16-Roadmap.md). No item is checked yet.

Use this checklist before shipping the v1 journey (see [16-Roadmap.md](16-Roadmap.md)) to production, and adapt/extend it for every release after. Check items off in the actual repo copy as they're verified — don't treat this as a one-time read.

## Functional — the v1 journey end to end

- [ ] A real website visitor conversation is answered correctly by Customer Support AI using only approved knowledge ([09-Platform-Modules.md](09-Platform-Modules.md))
- [ ] The conversation is stored and visible in Conversations, scoped to the correct business
- [ ] A qualifying conversation produces a Lead
- [ ] Appointment intent correctly hands off to Appointment AI
- [ ] Appointment AI collects the necessary details and creates an appointment request
- [ ] Confirmation email sends to the customer
- [ ] Notification reaches the business
- [ ] Conversation, lead, and appointment are all visible together in the dashboard for that business

## Multi-tenancy & security ([02-Core-Principles.md](02-Core-Principles.md))

- [ ] Every tenant table has `business_id` and every query is scoped by it
- [ ] A second test business cannot see the first business's conversations/leads/appointments/knowledge under any role
- [ ] No API route trusts a client-supplied `business_id` without verifying membership
- [ ] No secret (API key, service-role key, integration credential) is present in any frontend bundle, browser network request, or client-visible log
- [ ] Role-based access is enforced server-side for every module

## Logging & escalation

- [ ] Every automated action (message sent, email sent, appointment created) has a corresponding audit log entry
- [ ] A conversation can be escalated to a human and shows up distinctly in Conversations/Overview

## Integrations ([25-Integrations.md](25-Integrations.md))

- [ ] Email sending has been verified in test mode before any production credential is configured
- [ ] Switching an integration to production mode is an explicit, visible action — not a silent default

## Process ([18-Development-Rules.md](18-Development-Rules.md))

- [ ] Working tree is committed at a stable milestone before this release
- [ ] No Daycare OS code, credentials, or environment variables were introduced anywhere in the change set
- [ ] No industry-specific logic was hard-coded into shared/core modules

## Sign-off

- [ ] Manually walked through the full v1 journey in a browser, not just via automated tests
- [ ] [17-Sprints.md](17-Sprints.md) sprints 1–10 all marked Done
