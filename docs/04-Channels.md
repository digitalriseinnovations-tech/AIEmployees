# Channels

> **Purpose:** Define what a channel is, which channels exist, and the strict boundary between a channel and an employee.
> **Scope:** Channel adapters and their relationship to employees. Does not cover employee responsibilities themselves — see [05-AI-Employees.md](05-AI-Employees.md).
> **Status:** Ratified model; no channel adapter is implemented in code yet. Website is first in build order — see [16-Roadmap.md](16-Roadmap.md).

## Definition

A **channel** is where an AI Employee works — the medium a customer uses to reach the business. A channel is not an employee, and it never carries business logic beyond translating that medium's message format into the platform's common conversation event, and back.

## Initial channels

- Website (chat widget / embeddable form)
- Mobile application
- Email
- WhatsApp
- Phone (voice)
- Social media

## Channel ↔ Employee relationship

Channels and employees are **many-to-many**:

- One employee can operate across several channels. Example: Appointment AI can work through Website, WhatsApp, Phone, and Email — same responsibility, different medium.
- One channel can carry traffic for several employees. Example: WhatsApp might route to Customer Support AI for general questions and to Appointment AI once booking intent is detected.

```
            Website   WhatsApp   Phone   Email   Social
Enquiry AI     ✓          ✓                ✓        ✓
Appointment AI ✓          ✓        ✓       ✓
Review AI                 ✓                ✓        ✓
```

## What a channel adapter owns

- Authentication with the channel's provider (e.g., WhatsApp Business API, a telephony provider, an email inbox).
- Translating inbound payloads into a normalized conversation event (sender, business_id, channel, message content/metadata).
- Translating an employee's outbound response back into the channel's required format (e.g., WhatsApp template messages, IVR prompts, email MIME).
- Delivery status (sent, delivered, failed) reported back to the conversation log.

## What a channel adapter never owns

- Deciding *what* to say — that's the employee's responsibility, driven by the business's knowledge base.
- Business logic like "is this a lead" or "should we book an appointment" — channels only carry messages, they don't interpret intent.

## Activation

A business activates a channel per employee in the **Channels** module of the dashboard (see [09-Platform-Modules.md](09-Platform-Modules.md)). Activating a channel for an employee that isn't yet configured for it should prompt the missing setup (e.g., connecting a WhatsApp Business number) rather than silently failing.

## Build order

Per [`CLAUDE.md`](../CLAUDE.md), Website is the first channel built (Customer Support AI's default channel for the v1 journey). Phone and WhatsApp are explicitly deferred until the first end-to-end journey (Website → Customer Support AI → Lead Generation AI → Appointment AI → Confirmation) works. See [16-Roadmap.md](16-Roadmap.md).
