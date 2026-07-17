# UI / UX

> **Purpose:** Establish the guiding UX idea and key interaction patterns for the dashboard.
> **Scope:** Experience and interaction patterns, not visual tokens/components ([13-Design-System.md](13-Design-System.md)) or motion ([14-Animations.md](14-Animations.md)).
> **Status:** Guidance defined ahead of implementation; no dashboard UI exists yet beyond the default Next.js scaffold.

## Guiding idea

The dashboard should feel like **managing a team**, not configuring software. Every screen answers one of: "What is my AI Workforce doing right now?", "Does anything need me?", or "How do I hire/adjust an employee?" See [01-Vision.md](01-Vision.md) for why the "employee" framing matters.

## Primary user

A busy, non-technical business owner or front-desk manager — not a developer. Copy, empty states, and configuration flows should assume no familiarity with terms like "webhook," "prompt," or "API key."

## Navigation

The modules in [09-Platform-Modules.md](09-Platform-Modules.md) (Overview, AI Employees, Knowledge, Channels, Conversations, Leads, Appointments, Reviews, Automations, Analytics, Team, Settings) are the fixed top-level navigation for every business, regardless of industry. Don't add industry-specific nav items — surface industry differences as content/config within these same modules.

## Key UX patterns

- **Overview as a daily check-in**: surfaces what needs attention first (escalations, stalled leads) above passive stats.
- **Employee cards**: each employee (template in the catalogue, or instance in a business's workforce) is represented as a card showing its responsibility, active channels, and status at a glance — reinforcing the "hire/manage staff" mental model. See [06-AI-Workforce.md](06-AI-Workforce.md).
- **Conversation view**: a single thread view that works the same regardless of originating channel — the customer's experience differed by channel, but the business's review experience shouldn't.
- **Escalation surfacing**: anything an AI Employee has handed to a human must be visually distinct and easy to find from Overview and Conversations, not buried.
- **Knowledge approval flow**: content isn't usable by an employee until a human has explicitly approved it — the UI should make "approved" vs. "draft" unambiguous.

## Empty states

Every module should have a meaningful empty state for a brand-new business (e.g., "You haven't hired any AI Employees yet" with a direct path to the catalogue), since v1 users start from zero.

## Accessibility and responsiveness

Standard web accessibility (semantic HTML, keyboard navigation, sufficient contrast) applies throughout; the dashboard should be usable on tablet-sized screens since owner-operators often check it on the go, though mobile-first design is not required for v1.

## Related docs

Visual language and components live in [13-Design-System.md](13-Design-System.md); motion/state-transition guidance lives in [14-Animations.md](14-Animations.md).
