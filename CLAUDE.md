@AGENTS.md
# Digital Rise AI Employees — Project Rules

This is a new and completely independent SaaS application.

## Critical protection rules

- Do not access, modify, import, refactor or depend on the existing Daycare OS.
- Do not read or change files outside this repository.
- Do not reuse Daycare OS database credentials, authentication or environment variables.
- Do not create separate applications or dashboards for each industry.
- Do not hard-code daycare-specific logic into the core platform.
- Do not expose API keys, service-role keys or integration secrets in frontend code.
- Inspect the existing project before making major changes.
- Present an architecture and implementation plan before building.
- Preserve working functionality during every development stage.
- Commit stable milestones before major changes.

## Product positioning

Digital Rise is an AI Workforce Platform.

Businesses activate reusable AI Employees based on the job they need performed.

Initial AI Employees, grouped by business function:

Sales
1. Lead Generation AI
2. Lead Recovery AI

Operations
3. Appointment AI

Customer Experience
4. Customer Support AI
5. Review Management AI

Marketing
6. Marketing Campaign AI

Knowledge
7. Knowledge Governance AI

Each employee is defined solely by the business responsibility it performs — never by a channel. Website, WhatsApp, Phone, and Email are channels (see below), not employee roles. Reusable internal capabilities/tools/workflows an employee uses to do its job are implementation detail — never a public architecture layer, never independently installable.

## Important product distinction

An AI Employee is defined by its responsibility.

A channel is where the employee works.

V1 channels:

- Website
- Email
- WhatsApp
- Phone

Deferred channels (built after the first customer journey works):

- SMS
- Instagram
- Facebook Messenger
- Google Business
- Mobile application surfaces

Use specific platform adapters, not a single generic social-media adapter. The channel model must stay extensible so future adapters can be added without changing the employee model.

One AI Employee may operate through multiple channels.

Example:

Appointment AI may work through:
- Website
- WhatsApp
- Phone
- Email

## Platform navigation

- Overview
- AI Employees
- Knowledge
- Channels
- Conversations
- Leads
- Appointments
- Reviews
- Automations
- Analytics
- Team
- Settings

## Architecture requirements

- Multi-tenant SaaS architecture
- Every tenant-owned record must include business_id
- Strict business data separation
- Role-based access
- Reusable employee templates
- Business-specific employee instances
- Industries must be optional packages and configurations
- One shared platform for every industry
- External actions must use secure backend routes or n8n
- Workflow Engine decides what happens next (sequencing, conditions, approvals, human handoff); Automation Engine executes the already-approved external action — never merge the two
- Every automated action, employee action, and workflow transition must be logged
- Human escalation must be supported
- Integrations must support test and production modes
- API secrets must never be returned to the browser

## First working customer journey

Website visitor
→ Customer Support AI
→ approved business knowledge
→ conversation stored
→ Lead Generation AI captures the lead
→ appointment intent identified
→ Appointment AI collects details
→ appointment request created
→ confirmation email sent
→ business notified
→ conversation, lead and appointment visible in the dashboard

## Development sequence

Build in controlled stages:

1. Architecture and database design
2. Authentication and business onboarding
3. Shared dashboard shell
4. AI Employee catalogue
5. Knowledge system
6. Customer Support AI
7. Lead Generation AI
8. Appointment AI
9. Email notifications
10. Analytics and testing

Website, Email, WhatsApp, and Phone are all v1-scope channels — build them alongside Customer Support AI, not after it.

Do not build Review Management AI, Lead Recovery AI, Marketing Campaign AI, Knowledge Governance AI, deferred channel adapters (SMS, Instagram, Facebook Messenger, Google Business, mobile application surfaces), the Marketplace, Industry Operating Systems, or billing until the first customer journey works.

## Required reading before coding

Every session must read these documents, in this order, before writing or modifying any application code:

1. [docs/00-START-HERE.md](docs/00-START-HERE.md)
2. [docs/03-Architecture.md](docs/03-Architecture.md)
3. [docs/16-Roadmap.md](docs/16-Roadmap.md)
4. [docs/17-Sprints.md](docs/17-Sprints.md)
5. [docs/20-Decisions.md](docs/20-Decisions.md)

If anything in `docs/` conflicts with this file, this file wins — but treat a conflict as a sign the docs need correcting, and fix it there rather than re-deriving the rule ad hoc.