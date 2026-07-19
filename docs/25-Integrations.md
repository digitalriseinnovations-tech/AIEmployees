# Integrations

> **Purpose:** Define the required pattern (secrets, test/production mode, logging) every third-party integration must follow.
> **Scope:** Integration setup conventions. Provider selection/rationale is recorded in [20-Decisions.md](20-Decisions.md) as it happens.
> **Status:** No integrations are configured yet. This document sets the required pattern for every integration added, per [02-Core-Principles.md](02-Core-Principles.md) rules 6 and 8.

## Anticipated integrations by employee/channel

### V1

| Integration | Used by | Notes |
|---|---|---|
| Transactional email provider | Customer Support AI, Lead Generation AI, Appointment AI (confirmations/notifications; Email channel) | First integration needed, per [16-Roadmap.md](16-Roadmap.md) sprint 9 |
| WhatsApp Business API (via a BSP) | Any employee bound to the WhatsApp channel | V1-scope channel — see [04-Channels.md](04-Channels.md) |
| Telephony/voice provider | Any employee bound to the Phone channel | V1-scope channel — see [04-Channels.md](04-Channels.md) |
| n8n | Any external action benefiting from workflow orchestration/retries, invoked only by the Automation Engine | See [03-Architecture.md](03-Architecture.md) |

### Deferred

| Integration | Used by | Notes |
|---|---|---|
| SMS provider | Any employee bound to the SMS channel | Deferred until after v1 journey |
| Instagram Messaging API | Any employee bound to the Instagram channel | Deferred until after v1 journey |
| Facebook Messenger API | Any employee bound to the Facebook Messenger channel | Deferred until after v1 journey |
| Google Business Profile API | Any employee bound to the Google Business channel; Review Management AI | Deferred until after v1 journey |

## Required pattern for every integration

1. **Credentials live server-side only** — environment variables or a secrets manager, read exclusively inside backend routes or n8n. Never in a client bundle. See [11-API.md](11-API.md).
2. **Test mode is the default for new setup.** A business connecting an integration should be able to send test messages/emails/calls that don't reach real customers before flipping to production.
3. **Production mode is an explicit, visible switch** — not something that happens implicitly the first time a real customer interaction occurs. The dashboard (Settings/Channels module, see [09-Platform-Modules.md](09-Platform-Modules.md)) should make current mode unambiguous.
4. **Every send/action is logged** by the Automation Engine the same way any other automated action is (see [10-Database.md](10-Database.md), `automation_logs`), including which mode (test/production) it ran in.
5. **Provider choice is recorded** in [20-Decisions.md](20-Decisions.md) once made, along with why.

## Per-business vs. platform-level credentials

Some integrations may use a platform-level credential (e.g., a shared transactional email sending domain) while others require business-specific credentials (e.g., a business's own WhatsApp Business number). Either way, which credential a given `channel` row uses must stay scoped correctly to `business_id` — see [10-Database.md](10-Database.md).

## Open questions

- Which email provider, WhatsApp BSP, and telephony vendor to standardize on — resolve as sprint 6 (Customer Support AI, which needs all four v1 channels) and sprint 9 (email notifications) approach, and log in [20-Decisions.md](20-Decisions.md).
