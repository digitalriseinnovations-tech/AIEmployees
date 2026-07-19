# Channels

> **Purpose:** Define what a channel is, which channels ship in v1 vs. later, and the strict boundary between a channel and an employee.
> **Scope:** Channel adapters and their relationship to employees. Does not cover employee responsibilities themselves — see [05-AI-Employees.md](05-AI-Employees.md).
> **Status:** Ratified model, frozen as part of Blueprint v1.1 — see [20-Decisions.md](20-Decisions.md). No channel adapter is implemented in code yet.

## Definition

A **channel** is where an AI Employee works — the medium a customer uses to reach the business. A channel is not an employee, and it never carries business logic beyond translating that medium's message format into the platform's common conversation event, and back.

## V1 channel adapters

- **Website** (chat widget / embeddable form)
- **Email**
- **WhatsApp**
- **Phone** (voice)

## Deferred channel adapters

Built after the v1 journey is stable, per [16-Roadmap.md](16-Roadmap.md):

- **SMS**
- **Instagram**
- **Facebook Messenger**
- **Google Business**
- **Mobile application surfaces**

Each of these is a **specific platform adapter** — there is no generic "social media" adapter. Instagram and Facebook Messenger are built and tested as distinct adapters because their message formats, rate limits, and provider APIs differ; a future platform (e.g., TikTok, a new messaging app) gets its own adapter the same way, added to this list without changing the employee model. See [03-Architecture.md](03-Architecture.md) ("Channels as a separate concern").

## Channel ↔ Employee relationship

Channels and employees are **many-to-many**:

- One employee can operate across several channels. Example: Appointment AI can work through Website, WhatsApp, Phone, and Email — same responsibility, different medium.
- One channel can carry traffic for several employees. Example: WhatsApp might route to Customer Support AI for general questions and to Appointment AI once booking intent is detected.

```
                     Website   Email   WhatsApp   Phone
Customer Support AI     ✓        ✓        ✓
Appointment AI          ✓        ✓        ✓         ✓
Review Management AI             ✓        ✓
```

## What a channel adapter owns

- Authentication with the channel's provider (e.g., WhatsApp Business API, a telephony provider, an email inbox).
- Translating inbound payloads into a normalized conversation event (sender, business_id, channel, message content/metadata).
- Translating an employee's outbound response back into the channel's required format (e.g., WhatsApp template messages, IVR prompts, email MIME).
- Delivery status (sent, delivered, failed) reported back to the conversation log.

## What a channel adapter never owns

- Deciding *what* to say — that's the employee's responsibility, driven by the business's knowledge base.
- Business logic like "is this a lead" or "should we book an appointment" — channels only carry messages, they don't interpret intent.
- Never named after or confused with an employee — Website, Email, WhatsApp, and Phone are never AI Employee roles. See [05-AI-Employees.md](05-AI-Employees.md).

## Activation

A business activates a channel per employee in the **Channels** module of the dashboard (see [09-Platform-Modules.md](09-Platform-Modules.md)). Activating a channel for an employee that isn't yet configured for it should prompt the missing setup (e.g., connecting a WhatsApp Business number) rather than silently failing.

## Build order

All four v1 channels — Website, Email, WhatsApp, and Phone — are in scope for the v1 journey, not just Website. Website is the illustrative example channel used in the v1 journey walkthrough (see [16-Roadmap.md](16-Roadmap.md)), but Email, WhatsApp, and Phone adapters ship alongside it, not after it. SMS, Instagram, Facebook Messenger, Google Business, and mobile application surfaces are explicitly deferred until the v1 journey works end to end.

## Extensibility

The channel model must remain extensible: adding a new adapter (deferred or future) is additive — it must never require changing an employee template, the Workflow Engine, or the Automation Engine. A channel adapter only needs to speak the common conversation-event format defined by the AI Employee Runtime. See [03-Architecture.md](03-Architecture.md).
