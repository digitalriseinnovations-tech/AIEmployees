# MVP Channel Contracts

> **Purpose:** Define exactly what the Website and Email channel adapters must do, in enough detail to build and test them independently of any employee's logic.
> **Scope:** Website and Email only, per the first production release. WhatsApp and Phone are documented at the end as forward-looking requirements, **not implemented** in this slice.
> **Status:** Design-complete, not implemented.

## Website channel

- **Embeddable widget:** A small JS snippet a business pastes into their site; renders a chat bubble/panel. Must load asynchronously and never block the host page's render.
- **Visitor identity:** No login required. A visitor is identified by an anonymous session ID (signed, stored client-side, e.g., in `localStorage` + a short-lived cookie) until/unless they provide contact info, at which point the session is linked to a `contacts` row.
- **Anonymous session:** Session ID is generated client-side on first widget load, sent with every message so the same browser tab/return visit continues the same `conversations` row within a configurable expiry window (proposed: 24 hours of inactivity closes the session; a new visit after that starts a new conversation).
- **Conversation creation:** First message from a session triggers `Conversation Engine.createConversation` (see [05-ENGINE-CONTRACTS.md](05-ENGINE-CONTRACTS.md)).
- **Message delivery:** Widget polls or holds a connection (MVP: short-polling is acceptable; a WebSocket/SSE upgrade is a later optimization, not an MVP requirement) to receive the employee's reply.
- **Lead capture:** Handled by Lead Generation AI, not the channel adapter — the widget only transports the contact-info message like any other message; it doesn't have its own separate "lead form."
- **Secure business configuration:** The widget snippet embeds a public `channel_connections` ID, not a secret. All business-specific config (allowed domains, active employee) is resolved server-side from that ID.
- **Domain restrictions:** Every inbound widget request is validated against `channel_connections.config.allowed_domains` (via the request's `Origin`/`Referer` header). Requests from an unlisted domain are rejected before any database write — this is a hard security boundary, not a soft warning.
- **Rate limiting:** Per-session and per-IP rate limits on the public message endpoint (proposed: token bucket, e.g., 20 messages/minute/session) to prevent abuse of an unauthenticated public endpoint that triggers paid AI model calls.
- **Escalation:** When Lead Generation AI escalates, the widget shows a clear "a team member will follow up" message and stops presenting itself as continuing to answer live.
- **Widget theming:** MVP supports basic color/logo configuration (matching the business's brand); full custom CSS theming is a post-MVP enhancement.

## Email channel

- **Inbound email:** A dedicated inbound address per business (or a shared address with a business-specific alias/plus-addressing scheme, e.g., `biz-{businessId}@inbound.digitalrise.app`) receives email via the provider's inbound webhook.
- **Outbound email:** Sent via Resend (ratified) from a verified sending domain.
- **Sender verification:** Outbound domain must pass SPF/DKIM/DMARC setup before production sending is enabled for a business — this is a prerequisite, not optional polish, since email deliverability without it makes the entire channel useless.
- **Threading:** Inbound replies are matched to an existing `conversations` row via `Message-ID`/`In-Reply-To` headers where present, falling back to sender-email + subject-line heuristics; a new thread is created only when neither matches.
- **Contact matching:** Inbound sender email is matched against `contacts.email` (see [04-DATABASE-IMPLEMENTATION-PLAN.md](04-DATABASE-IMPLEMENTATION-PLAN.md)); no match creates a new contact, same as the website widget's contact-capture step.
- **Retries:** Outbound send failures retried via the Automation Engine's retry policy (see [05-ENGINE-CONTRACTS.md](05-ENGINE-CONTRACTS.md) `sendEmail`); inbound webhook processing is idempotent (keyed on the provider's message ID) so a provider's webhook retry never creates a duplicate message.
- **Bounce handling:** Hard bounce → mark the contact's email as invalid, stop future sends to it, surface to the business user rather than silently failing forever. Soft bounce → retry per policy, then treat as hard bounce if exhausted.
- **Delivery events:** Provider webhook (delivered/opened/bounced/complained) updates the corresponding `notifications`/`automation_runs` row's status.
- **Unsubscribe and consent rules:** Every outbound email includes an unsubscribe mechanism where required by law (marketing-adjacent sends); transactional sends (appointment confirmations) are exempt from unsubscribe but must still honor a prior hard "do not contact" flag on the contact if one exists.
- **Human approval where configured:** MVP default is no human-in-the-loop approval for Lead Generation AI/Appointment AI email replies (matches the auto-approval stance in [06-MVP-EMPLOYEE-CONTRACTS.md](06-MVP-EMPLOYEE-CONTRACTS.md)); the schema (`employee_assignments.config`) leaves room for a future "require approval before sending" toggle without a schema change, but building that toggle's UI/logic is out of MVP scope.

## What remains required later for WhatsApp

Not built in this slice. When it is:

- WhatsApp Business API account via a Business Solution Provider (BSP) — no such account or integration exists today (confirmed absent in [01-CURRENT-CODEBASE-AUDIT.md](01-CURRENT-CODEBASE-AUDIT.md)).
- Template message approval workflow (WhatsApp requires pre-approved templates for business-initiated messages outside a 24-hour customer-service window).
- Opt-in capture and management, distinct from email consent rules.
- Media message handling (images, documents) if the business's use case needs it.
- A dedicated `channel_connections.config` shape for WhatsApp (phone number ID, BSP credentials reference).
- Same Conversation Engine/employee contracts as Website/Email — no employee-side changes needed, only a new channel adapter, per the extensibility rule in `docs/04-Channels.md`.

## What remains required later for Phone

Not built in this slice. When it is:

- A telephony/voice provider integration (no such integration exists today).
- A decision on architecture: real-time voice-to-text-to-voice (higher complexity, lower latency tolerance) vs. an IVR-plus-callback model (simpler, higher latency) — this is a real open design question, not yet resolved anywhere in Blueprint v1.1 or this plan, and should be raised as a decision before Phone work begins.
- Call recording/transcription storage and consent (jurisdiction-dependent legal requirements for call recording).
- A dedicated `channel_connections.config` shape for Phone (provider number, routing config).
- Same Conversation Engine/employee contracts as Website/Email, once the voice-to-text boundary produces text messages the existing engines can consume.

## Confirmation: reusable integration check

Per this task's instruction, WhatsApp and Phone should only be implemented before Website/Email stabilizes **if the current repository already contains a production-ready reusable integration** for either. [01-CURRENT-CODEBASE-AUDIT.md](01-CURRENT-CODEBASE-AUDIT.md) found zero third-party integrations of any kind in this repository. **No such reusable integration exists**, so WhatsApp and Phone are correctly sequenced after the Website/Email release stabilizes.
